import { normalizeEmail, validatePassword, normalizeDisplayName, hashPassword, signInLocked, verifyPassword } from "../../access/password-credential.ts";
import { accessInvitationTokenHash, accessInvitationUsable } from "../../access/access-invitations.ts";
import { randomUUID } from "node:crypto";
import { issueEmailAction } from "../../access/email-actions.ts";
import { type Identity } from "../../access/domain.ts";
import { passwordProviderId } from "../../access/password-login-provider.ts";
import { type Event, type Response, parseJsonObject, response, errorResponse } from "./http.ts";
import { accessTable, tableName } from "./access-store.ts";
import { accessInvitationKey, accountItemKey } from "../../access/keys.ts";
import { loginProviderMarker } from "../../access/identity-creation.ts";
import { passwordCredentialItem, passwordAccountItem, passwordCredentials, credentialKey } from "./credentials.ts";
import { emailActionItem, deliverEmailAction, mailSlotCondition, replaceEmailAction, revokePasswordLoginSessions, sendQuietly } from "./email-actions.ts";
import { identityAccounts } from "./identity-store.ts";

type ValidPasswordInput = Readonly<{ email: string; displayName: string; password: string }>;

function validPasswordInput(event: Event): ValidPasswordInput | Response {
  const parsed = parseJsonObject(event);
  const email = normalizeEmail(parsed.email);
  if (email === null) return errorResponse(400, "invalid_email");
  const passwordProblem = validatePassword(parsed.password);
  if (passwordProblem !== null) return errorResponse(400, `password_${passwordProblem}`);
  const displayName = normalizeDisplayName(parsed.displayName);
  if (displayName === null) return errorResponse(400, "invalid_display_name");
  return { email, displayName, password: parsed.password as string };
}

async function invitationRefusal(invitationToken: unknown, email: string): Promise<Response | null> {
  if (invitationToken === undefined) return null;
  const tokenHash = accessInvitationTokenHash(invitationToken);
  if (tokenHash === null) return errorResponse(400, "invalid_or_expired_invitation");
  const invitation = await accessTable.get({ TableName: tableName, Key: accessInvitationKey(tokenHash), ConsistentRead: true });
  if (!accessInvitationUsable(invitation.Item)) return errorResponse(400, "invalid_or_expired_invitation");
  return invitation.Item?.delivery_email === email ? null : errorResponse(403, "invited_email_mismatch");
}

async function isLinked(subject: string): Promise<boolean> {
  const linked = await accessTable.get({ TableName: tableName, Key: accountItemKey(passwordProviderId, subject), ConsistentRead: true });
  return linked.Item !== undefined;
}

// Registration creates an unlinked credential. Mailbox proof starts its first
// login session; only then is the account observed and eligible for the normal
// access-request flow. The answer is the same whether the address is new or
// taken, so it does not say who has an account: a verified owner gets a reset
// link instead, and an unverified registration no one links is replaced.
export async function registerPassword(event: Event): Promise<Response> {
  const input = validPasswordInput(event);
  if ("statusCode" in input) return input;
  const invitationToken = parseJsonObject(event).invitationToken;
  const refused = await invitationRefusal(invitationToken, input.email);
  if (refused !== null) return refused;
  const { email, displayName, password } = input;
  const sent = response(202, { result: "verification_sent", email });
  const existing = await passwordCredentials.find(email);
  if (existing?.emailVerified) {
    await sendQuietly(async () => deliverEmailAction("reset_password", await replaceEmailAction("reset_password", existing), existing));
    return sent;
  }
  // A registration an identity already links is that identity's, not a draft to replace.
  if (existing !== null && await isLinked(existing.subject)) return sent;
  const subject = randomUUID();
  const action = issueEmailAction("verify_email");
  const credential = { subject, email, displayName };
  const slot = mailSlotCondition(Math.floor(Date.now() / 1000));
  try {
    await accessTable.transact({ TransactItems: [
      { Put: {
        TableName: tableName,
        Item: passwordCredentialItem(subject, email, displayName, await hashPassword(password), action),
        ConditionExpression: existing === null
          ? "attribute_not_exists(pk)"
          : `subject = :previous AND email_verified = :unverified AND ${slot.expression}`,
        ...(existing === null ? {} : { ExpressionAttributeValues: { ":previous": existing.subject, ":unverified": false, ...slot.values } }),
      } },
      { Put: {
        TableName: tableName,
        Item: emailActionItem("verify_email", action, credential),
        ConditionExpression: "attribute_not_exists(pk)",
      } },
    ] });
  } catch (error) {
    // Taken meanwhile, or mailed a moment ago: the same answer, nothing sent.
    if (error instanceof Error && error.name === "TransactionCanceledException") return sent;
    throw error;
  }
  await deliverEmailAction("verify_email", action, credential, typeof invitationToken === "string" ? invitationToken : undefined);
  return sent;
}

export async function linkPassword(identity: Identity, event: Event): Promise<Response> {
  const input = validPasswordInput(event);
  if ("statusCode" in input) return input;
  const existing = await identityAccounts(identity);
  if (existing.some((account) => account.platform === passwordProviderId)) {
    return errorResponse(409, "password_account_already_linked");
  }
  const { email, displayName, password } = input;
  const subject = randomUUID();
  const action = issueEmailAction("verify_email");
  const credential = { subject, email, displayName };
  try {
    await accessTable.transact({ TransactItems: [
      { Put: {
        TableName: tableName,
        Item: passwordCredentialItem(subject, email, displayName, await hashPassword(password), action),
        ConditionExpression: "attribute_not_exists(pk)",
      } },
      { Put: {
        TableName: tableName,
        Item: passwordAccountItem(subject, email, displayName, identity),
        ConditionExpression: "attribute_not_exists(pk)",
      } },
      { Put: {
        TableName: tableName,
        Item: loginProviderMarker(identity.id, passwordProviderId, subject, new Date().toISOString()),
        ConditionExpression: "attribute_not_exists(pk)",
      } },
      { Put: {
        TableName: tableName,
        Item: emailActionItem("verify_email", action, credential, identity.id),
        ConditionExpression: "attribute_not_exists(pk)",
      } },
    ] });
  } catch (error) {
    if (error instanceof Error && error.name === "TransactionCanceledException") {
      return errorResponse(409, "email_already_registered");
    }
    throw error;
  }
  await deliverEmailAction("verify_email", action, credential);
  return response(202, { result: "verification_sent", email });
}

export async function changePassword(identity: Identity, event: Event): Promise<Response> {
  const parsed = parseJsonObject(event);
  const email = normalizeEmail(parsed.email);
  if (email === null) return errorResponse(400, "invalid_email");
  if (typeof parsed.currentPassword !== "string") return errorResponse(400, "current_password_required");
  const passwordProblem = validatePassword(parsed.password);
  if (passwordProblem !== null) return errorResponse(400, `password_${passwordProblem}`);
  const credential = await passwordCredentials.find(email);
  if (!credential?.emailVerified) return errorResponse(401, "invalid_current_password");
  // Only the caller's own credential is judged, and a wrong guess counts as a
  // failed sign-in: this route is no way around the sign-in lock.
  const linked = await accessTable.get({
    TableName: tableName,
    Key: accountItemKey(passwordProviderId, credential.subject),
    ConsistentRead: true,
  });
  if (linked.Item?.identity_id !== identity.id) return errorResponse(403, "credential_not_linked");
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (signInLocked(credential.guard, nowSeconds)) return errorResponse(401, "invalid_current_password");
  if (!await verifyPassword(parsed.currentPassword, credential.passwordHash)) {
    await passwordCredentials.recordFailure(email, credential.guard, nowSeconds);
    return errorResponse(401, "invalid_current_password");
  }
  await accessTable.update({
    TableName: tableName,
    Key: credentialKey(email),
    UpdateExpression: "SET password_hash = :hash, failed_sign_ins = :zero, locked_until = :none, password_changed_at = :now",
    ConditionExpression: "subject = :subject AND email_verified = :verified",
    ExpressionAttributeValues: {
      ":hash": await hashPassword(parsed.password as string),
      ":zero": 0,
      ":none": null,
      ":now": new Date().toISOString(),
      ":subject": credential.subject,
      ":verified": true,
    },
  });
  await revokePasswordLoginSessions(credential.subject);
  return response(204, null);
}
