import { useEffect, useState } from "react";

import { useApi } from "../api/context";
import type { AuthState } from "../api/contract";
import { SignInPanel } from "../components/SignIn";
import { Button } from "../components/ui/Button";
import { SpawnpointMark } from "../shell/AppBar";
import { CONSOLE_HOME_HASH } from "../routing";
import { t } from "../i18n";

const pendingInvitationKey = "spawnpoint.pending-access-invitation";

export function JoinScreen({ auth, onAuth, token, proof }: Readonly<{ auth: AuthState; onAuth: (state: AuthState) => void; token: string; proof: string | null }>) {
  const api = useApi();
  const [validity, setValidity] = useState<"checking" | "valid" | "invalid" | "error">("checking");
  const [invitedEmail, setInvitedEmail] = useState<string | null>(null);
  const [invite, setInvite] = useState<Readonly<{ inviterName: string | null; roleName: string | null }>>({ inviterName: null, roleName: null });
  const [accepting, setAccepting] = useState(false);
  const [proofSent, setProofSent] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (token) window.sessionStorage.setItem(pendingInvitationKey, token);
    void api.checkAccessInvitation(token)
      .then((result) => { if (active) { setValidity(result.valid ? "valid" : "invalid"); setInvitedEmail(result.email); setInvite(result); } })
      .catch(() => { if (active) setValidity("error"); });
    return () => { active = false; };
  }, [token]);

  async function accept() {
    setError("");
    setAccepting(true);
    try {
      await api.redeemAccessInvitation(token, proof ?? undefined);
      window.sessionStorage.removeItem(pendingInvitationKey);
      onAuth(await api.restoreSession());
      window.location.hash = CONSOLE_HOME_HASH;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("join.invitationCouldNotAccepted"));
    } finally {
      setAccepting(false);
    }
  }

  async function sendProof() {
    setError("");
    setAccepting(true);
    try {
      await api.requestAccessInvitationProof(token);
      setProofSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("common.confirmationEmailCouldNot"));
    } finally {
      setAccepting(false);
    }
  }

  async function useDifferentAccount() {
    setAccepting(true);
    try {
      await api.revokeSession();
      onAuth({ status: "signed-out" });
    } finally {
      setAccepting(false);
    }
  }

  const visitorSession = auth.status === "authenticated" && auth.session.state === "visitor" ? auth.session : null;
  const visitor = visitorSession !== null;
  const member = auth.status === "authenticated" && auth.session.state === "active";
  const passwordVisitor = visitorSession?.candidate.provider === "password";
  const emailMismatch = Boolean(invitedEmail && passwordVisitor && visitorSession.candidate.email !== invitedEmail);

  return <main className="boot">
    <section aria-busy={validity === "checking" || accepting} className="boot-card">
      <div className="boot-brand"><SpawnpointMark size={48} /><strong>Spawnpoint</strong></div>
      <div className="boot-copy">
        <h1>{t("join.joinSpawnpoint")}</h1>
        {validity === "checking" && <p>{t("join.checkingInvitation")}</p>}
        {validity === "invalid" && <p className="boot-error" role="alert">{t("join.invitationHasExpiredHas")}</p>}
        {validity === "error" && <p className="boot-error" role="alert">{t("join.invitationCouldNotChecked")}</p>}
        {validity === "valid" && !member && joinLine(invite) && <p>{joinLine(invite)}</p>}
        {validity === "valid" && !member && invitedEmail && <p>{t("join.invitationInvitedEmailChooseHow", { invitedEmail })}</p>}
        {validity === "valid" && member && <p>{t("join.accountAlreadyHasAccess")}</p>}
        {emailMismatch && <p className="boot-error" role="alert">{t("join.emailMismatch", { email: invitedEmail ?? "" })}</p>}
        {proofSent && <p>{t("join.confirmationSent", { email: invitedEmail ?? "" })}</p>}
      </div>
      {(validity === "checking" || auth.status === "loading") && <div aria-hidden="true" className="boot-progress" />}
      {validity === "valid" && (auth.status === "signed-out" || auth.status === "error") && <SignInPanel invitationToken={token} onChange={onAuth} />}
      {validity === "valid" && visitor && !invitedEmail && <Button loading={accepting} onClick={() => void accept()} variant="filled">{t("join.acceptInvitation")}</Button>}
      {validity === "valid" && invitedEmail && passwordVisitor && !emailMismatch && <Button loading={accepting} onClick={() => void accept()} variant="filled">{t("join.acceptInvitation")}</Button>}
      {validity === "valid" && invitedEmail && visitor && !passwordVisitor && !proof && <Button loading={accepting} onClick={() => void sendProof()} variant="filled">{proofSent ? t("join.sendAnotherConfirmation") : t("join.confirmInvitedEmail")}</Button>}
      {validity === "valid" && invitedEmail && visitor && !passwordVisitor && proof && <Button loading={accepting} onClick={() => void accept()} variant="filled">{t("join.acceptInvitation")}</Button>}
      {validity === "valid" && member && <Button onClick={() => { window.location.hash = CONSOLE_HOME_HASH; }} variant="filled">{t("join.openDashboard")}</Button>}
      {validity === "valid" && (member || emailMismatch) && <Button loading={accepting} onClick={() => void useDifferentAccount()} variant="text">{t("join.useDifferentAccount")}</Button>}
      {error && <p className="boot-error" role="alert">{error}</p>}
      {validity === "error" && <Button onClick={() => { setValidity("checking"); void api.checkAccessInvitation(token).then((result) => { setValidity(result.valid ? "valid" : "invalid"); setInvitedEmail(result.email); setInvite(result); }).catch(() => setValidity("error")); }} variant="outlined">{t("common.tryAgain")}</Button>}
    </section>
  </main>;
}

/** Who sent the link and the role it gives, as one line; nothing when the link names neither. */
export function joinLine(invite: Readonly<{ inviterName: string | null; roleName: string | null }>): string | null {
  if (invite.inviterName && invite.roleName) return t("join.invitedYouAs", { inviter: invite.inviterName, role: invite.roleName });
  if (invite.roleName) return t("join.givesRole", { role: invite.roleName });
  if (invite.inviterName) return t("join.invitedYou", { inviter: invite.inviterName });
  return null;
}
