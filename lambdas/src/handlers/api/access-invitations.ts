import { accessInvitationTokenHash, accessInvitationUsable, issueAccessInvitation, accessInvitationUrl, renderAccessInvitationEmail, renderAccessInvitationProofEmail } from "../../access/access-invitations.ts";
import { type Identity, protectedRoleId } from "../../access/domain.ts";
import { readDefaultRoleId, readRole } from "./role-store.ts";
import { normalizeEmail } from "../../access/password-credential.ts";
import { passwordProviderId } from "../../access/password-login-provider.ts";
import { issueEmailAction, emailActionTokenHash } from "../../access/email-actions.ts";
import { randomUUID } from "node:crypto";
import { type Caller, type Event, type Response, parseJsonObject, response, parameter, errorResponse } from "./http.ts";
import { accessTable, tableName } from "./access-store.ts";
import { emailDeliveryProvider, emailSender } from "./aws-mail.ts";
import { panelUrl } from "./origins.ts";
import { identityById, observe, resolveIdentity } from "./identity-store.ts";
import { createIdentity } from "../../access/identity-creation.ts";
import { accessIndexName, accessInvitationKey, bootstrapKey, accessInvitationProofKey, createdAccessInvitationIndex } from "../../access/keys.ts";
import { type Item } from "./access-store.ts";
import { type EmailSender } from "../../email/email-sender.ts";
import { isConditionFailure } from "./conditions.ts";
import type { AccessInvitation, AccessInvitationCheck, ApprovedIdentity, IssuedAccessInvitation } from "../../../../contract/access.ts";

function invitationStatus(item: Item): AccessInvitation["status"] {
  if (accessInvitationUsable(item)) return "PENDING";
  // A pending invitation that is no longer usable has expired.
  return item.status === "USED" || item.status === "REVOKED" ? item.status : "EXPIRED";
}

export async function checkAccessInvitation(event: Event): Promise<Response> {
  const unusable: AccessInvitationCheck = { valid: false, email: null, inviterName: null, roleName: null };
  const tokenHash = accessInvitationTokenHash(parseJsonObject(event).token);
  if (tokenHash === null) return response(200, unusable);
  const result = await accessTable.get({ TableName: tableName, Key: accessInvitationKey(tokenHash), ConsistentRead: true });
  const item = result.Item;
  if (!accessInvitationUsable(item)) return response(200, unusable);
  // Who sent it and the role it gives, as Join says them; the role is read as redeeming would read it.
  const bootstrap = item!.bootstrap === true;
  const inviter = bootstrap || typeof item!.created_by !== "string" ? null : await identityById(item!.created_by);
  const role = await readRole(bootstrap ? protectedRoleId : await readDefaultRoleId());
  const check: AccessInvitationCheck = { valid: true, email: item!.delivery_email ?? null, inviterName: inviter?.displayName ?? null, roleName: role?.name ?? null };
  return response(200, check);
}

export async function accessInvitations(): Promise<Response> {
  const result = await accessTable.query({
    TableName: tableName,
    IndexName: accessIndexName,
    KeyConditionExpression: "gsi1pk = :invitations",
    ExpressionAttributeValues: { ":invitations": createdAccessInvitationIndex },
    ScanIndexForward: false,
    Limit: 50,
  });
  return response(200, { invitations: (result.Items ?? []).map((item): AccessInvitation => ({
    id: item.token_hash,
    status: invitationStatus(item),
    createdAt: item.created_at,
    expiresAt: new Date(Number(item.expires_at) * 1000).toISOString(),
    usedAt: item.used_at ?? null,
    delivery: item.delivery ?? "not_requested",
    deliveryEmail: item.delivery_email ?? null,
  })) });
}

export async function createAccessInvitation(identity: Identity, event: Event): Promise<Response> {
  const parsed = parseJsonObject(event);
  const email = parsed.email === undefined ? null : normalizeEmail(parsed.email);
  if (emailDeliveryProvider === "none" && parsed.email !== undefined) return errorResponse(409, "email_delivery_unavailable");
  if (emailDeliveryProvider !== "none" && email === null) return errorResponse(400, "invalid_email");
  if (!panelUrl) return errorResponse(503, "panel_url_unavailable");
  const sender = email === null ? null : await emailSender();
  if (email !== null && sender === null) return errorResponse(409, "email_delivery_unavailable");
  const invitation = issueAccessInvitation();
  const createdAt = new Date().toISOString();
  const url = accessInvitationUrl(panelUrl, invitation.token);
  await accessTable.put({
    TableName: tableName,
    Item: {
      ...accessInvitationKey(invitation.tokenHash), entity_type: "ACCESS_INVITATION", token_hash: invitation.tokenHash,
      status: "PENDING", created_by: identity.id, created_at: createdAt,
      expires_at: invitation.expiresAtEpochSeconds, ttl: invitation.expiresAtEpochSeconds,
      delivery: email === null ? "not_requested" : "pending",
      ...(email === null ? {} : { delivery_email: email }),
      gsi1pk: createdAccessInvitationIndex, gsi1sk: `${createdAt}#${invitation.tokenHash}`,
    },
    ConditionExpression: "attribute_not_exists(pk)",
  });
  const delivery = await deliverAccessInvitation(sender, email, identity.displayName, url, invitation.tokenHash);
  const issued: IssuedAccessInvitation = { id: invitation.tokenHash, url, createdAt, expiresAt: new Date(invitation.expiresAtEpochSeconds * 1000).toISOString(), delivery };
  return response(201, issued);
}

async function deliverAccessInvitation(sender: EmailSender | null, email: string | null, inviterName: string, url: string, tokenHash: string): Promise<"not_requested" | "sent" | "failed"> {
  if (email === null || sender === null) return "not_requested";
  let delivery: "sent" | "failed" = "sent";
  try {
    await sender.send(renderAccessInvitationEmail({ email, inviterName, url, tokenHash }));
  } catch (error) {
    delivery = "failed";
    console.error("access_invitation_email_failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
  }
  await accessTable.update({
    TableName: tableName, Key: accessInvitationKey(tokenHash),
    UpdateExpression: "SET delivery = :delivery",
    ExpressionAttributeValues: { ":delivery": delivery },
  });
  return delivery;
}

export async function revokeAccessInvitation(event: Event): Promise<Response> {
  const tokenHash = parameter(event, "invitationId");
  if (!/^[A-Za-z0-9_-]{43}$/.test(tokenHash)) return errorResponse(400, "invalid_invitation_id");
  try {
    await accessTable.update({
      TableName: tableName, Key: accessInvitationKey(tokenHash),
      UpdateExpression: "SET #status = :revoked, revoked_at = :now",
      ConditionExpression: "#status = :pending AND expires_at > :nowEpoch",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":revoked": "REVOKED", ":pending": "PENDING", ":now": new Date().toISOString(), ":nowEpoch": Math.floor(Date.now() / 1000) },
    });
  } catch (error) {
    if (isConditionFailure(error)) return errorResponse(409, "invitation_unavailable");
    throw error;
  }
  return response(204, null);
}

export async function requestAccessInvitationProof(account: Caller, event: Event): Promise<Response> {
  const token = parseJsonObject(event).token;
  const tokenHash = accessInvitationTokenHash(token);
  if (tokenHash === null) return errorResponse(400, "invalid_or_expired_invitation");
  if (account.provider === passwordProviderId) return errorResponse(409, "use_verified_account_email");
  const observed = await observe(account);
  if (await resolveIdentity(account, observed) !== null) return errorResponse(409, "already_member");
  const found = await accessTable.get({ TableName: tableName, Key: accessInvitationKey(tokenHash), ConsistentRead: true });
  if (!accessInvitationUsable(found.Item) || typeof found.Item?.delivery_email !== "string") return errorResponse(400, "invalid_or_expired_invitation");
  const sender = await emailSender();
  if (sender === null) return errorResponse(503, "email_delivery_unavailable");
  const proof = issueEmailAction("verify_email");
  const nowEpoch = Math.floor(Date.now() / 1000);
  try {
    await accessTable.put({
      TableName: tableName,
      Item: {
        ...accessInvitationProofKey(tokenHash, account.provider, account.subject), entity_type: "ACCESS_INVITATION_PROOF",
        proof_hash: proof.tokenHash, status: "PENDING", expires_at: proof.expiresAtEpochSeconds,
        sent_at_epoch: nowEpoch, ttl: proof.expiresAtEpochSeconds,
      },
      ConditionExpression: "attribute_not_exists(pk) OR sent_at_epoch < :cutoff",
      ExpressionAttributeValues: { ":cutoff": nowEpoch - 60 },
    });
  } catch (error) {
    if (isConditionFailure(error)) return errorResponse(429, "proof_recently_sent");
    throw error;
  }
  const url = `${panelUrl.replace(/\/$/, "")}/#/join?token=${encodeURIComponent(token as string)}&proof=${encodeURIComponent(proof.token)}`;
  await sender.send(renderAccessInvitationProofEmail({ email: found.Item.delivery_email, url, proofHash: proof.tokenHash }));
  return response(202, { result: "proof_sent" });
}

type InvitationProof = Readonly<{ proofHash: string | null; error: Response | null }>;

async function invitationProof(account: Caller, invitedEmail: unknown, suppliedProof: unknown, tokenHash: string): Promise<InvitationProof> {
  const rejected = (status: number, error: string): InvitationProof => ({ proofHash: null, error: response(status, { error }) });
  if (invitedEmail !== undefined && typeof invitedEmail !== "string") return rejected(400, "invalid_or_expired_invitation");
  const emailBound = typeof invitedEmail === "string";
  const passwordAccount = account.provider === passwordProviderId;
  if (emailBound && passwordAccount && account.email !== invitedEmail) return rejected(403, "invited_email_mismatch");
  if (!emailBound || passwordAccount) return { proofHash: null, error: null };
  const proofHash = emailActionTokenHash(typeof suppliedProof === "string" ? suppliedProof : "");
  if (proofHash === null) return rejected(403, "invited_email_verification_required");
  const proof = await accessTable.get({ TableName: tableName, Key: accessInvitationProofKey(tokenHash, account.provider, account.subject), ConsistentRead: true });
  if (proof.Item?.proof_hash !== proofHash || proof.Item?.status !== "PENDING" || Number(proof.Item?.expires_at) <= Math.floor(Date.now() / 1000)) {
    return rejected(403, "invalid_or_expired_invitation_proof");
  }
  return { proofHash, error: null };
}

export async function redeemAccessInvitation(account: Caller, event: Event): Promise<Response> {
  const parsed = parseJsonObject(event);
  const tokenHash = accessInvitationTokenHash(parsed.token);
  if (tokenHash === null) return errorResponse(400, "invalid_or_expired_invitation");
  const observed = await observe(account);
  if (await resolveIdentity(account, observed) !== null) return errorResponse(409, "already_member");
  const found = await accessTable.get({ TableName: tableName, Key: accessInvitationKey(tokenHash), ConsistentRead: true });
  if (!accessInvitationUsable(found.Item)) return errorResponse(400, "invalid_or_expired_invitation");
  const proof = await invitationProof(account, found.Item?.delivery_email, parsed.proof, tokenHash);
  if (proof.error !== null) return proof.error;
  const { proofHash } = proof;
  const identityId = randomUUID();
  const now = new Date().toISOString();
  const name = account.displayName;
  // An owner invitation (ADR-0112) makes the first Owner and closes the bootstrap with it.
  const bootstrap = found.Item!.bootstrap === true;
  // The default role is read as the invitation is used: the owner may have changed it since.
  const roleId = bootstrap ? protectedRoleId : await readDefaultRoleId();
  try {
    await accessTable.transact({ TransactItems: [
      { Update: {
        TableName: tableName, Key: accessInvitationKey(tokenHash),
        UpdateExpression: "SET #status = :used, used_at = :now, identity_id = :identityId",
        ConditionExpression: "#status = :pending AND expires_at > :nowEpoch",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":used": "USED", ":pending": "PENDING", ":now": now, ":identityId": identityId, ":nowEpoch": Math.floor(Date.now() / 1000) },
      } },
      ...(proofHash !== null ? [{ Update: {
        TableName: tableName, Key: accessInvitationProofKey(tokenHash, account.provider, account.subject),
        UpdateExpression: "SET #status = :used, used_at = :now",
        ConditionExpression: "#status = :pending AND proof_hash = :proofHash AND expires_at > :nowEpoch",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":used": "USED", ":pending": "PENDING", ":proofHash": proofHash, ":now": now, ":nowEpoch": Math.floor(Date.now() / 1000) },
      } }] : []),
      ...(bootstrap ? [{ Put: {
        TableName: tableName, Item: { ...bootstrapKey, status: "CLAIMED", identity_id: identityId, claimed_at: now },
        ConditionExpression: "attribute_not_exists(pk)",
      } }] : []),
      ...createIdentity({
        tableName, identityId, account: { provider: account.provider, subject: account.subject }, displayName: name,
        roleId, directGrants: [], createdBy: found.Item!.created_by, now,
      }),
    ] });
  } catch (error) {
    if (isConditionFailure(error)) return errorResponse(409, "invitation_unavailable");
    throw error;
  }
  const approved: ApprovedIdentity = { id: identityId, displayName: name, roleId, directGrants: [] };
  return response(201, { identity: approved });
}
