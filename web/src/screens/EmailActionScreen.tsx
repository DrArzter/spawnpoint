import { useState, type FormEvent } from "react";

import { useApi } from "../api/context";
import type { AuthState } from "../api/contract";
import { Button } from "../components/ui/Button";
import { TextField } from "../components/ui/Fields";
import { PASSWORD_MAXIMUM_LENGTH, PASSWORD_MINIMUM_LENGTH } from "../lib/signin";
import { CONSOLE_HOME_HASH, type EmailActionRoute } from "../routing";
import { DoorPage } from "./DoorPage";
import { t } from "../i18n";

function screenTitle(kind: EmailActionRoute["kind"], status: "working" | "form" | "done" | "error"): string {
  if (kind === "verify-email") return t("email.confirmYourEmail");
  if (status === "done") return t("email.passwordChanged");
  return t("email.chooseNewPassword");
}

function incompleteLinkMessage(kind: EmailActionRoute["kind"]): string {
  return t(kind === "verify-email" ? "email.verificationLinkIncompleteRequest" : "email.resetLinkIncompleteRequest");
}

export function EmailActionScreen({ action, onAuth }: Readonly<{ action: EmailActionRoute; onAuth: (state: AuthState) => void }>) {
  const api = useApi();
  const [status, setStatus] = useState<"working" | "form" | "done" | "error">(action.token ? "form" : "error");
  const [message, setMessage] = useState(action.token ? "" : incompleteLinkMessage(action.kind));
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");

  // The link proves the mailbox; the password the person registered proves it is theirs.
  async function verify(token: string) {
    setStatus("working");
    try {
      const auth = await api.verifyEmail(token, password);
      onAuth(auth);
      const pendingInvite = action.invitationToken ?? window.sessionStorage.getItem("spawnpoint.pending-access-invitation");
      window.location.hash = pendingInvite ? `#/join?token=${encodeURIComponent(pendingInvite)}` : CONSOLE_HOME_HASH;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("email.verificationLinkCouldNot"));
      setStatus("form");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (!action.token) return;
    if (action.kind === "verify-email") {
      await verify(action.token);
      return;
    }
    if (password !== confirmation) {
      setMessage(t("common.passwordsDoNotMatch"));
      return;
    }
    setStatus("working");
    try {
      await api.resetPassword(action.token, password);
      setStatus("done");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("email.passwordCouldNotReset"));
      setStatus("form");
    }
  }

  const toSignIn = () => { window.location.hash = "#/signin"; };
  const working = status === "working";

  return (
    <DoorPage busy={working} title={screenTitle(action.kind, status)}>
      {status === "form" || working ? (
        <div className="signin">
          <form className="signin-form" onSubmit={(event) => void submit(event)}>
            {action.kind === "verify-email" ? (
              <TextField autoComplete="current-password" data-autofocus disabled={working} label={t("common.password")} maxLength={PASSWORD_MAXIMUM_LENGTH} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} />
            ) : (
              <>
                <TextField autoComplete="new-password" data-autofocus disabled={working} hint={t("common.leastPASSWORDMINIMUMLENGTH", { PASSWORD_MINIMUM_LENGTH })} label={t("common.newPassword")} maxLength={PASSWORD_MAXIMUM_LENGTH} minLength={PASSWORD_MINIMUM_LENGTH} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} />
                <TextField autoComplete="new-password" disabled={working} label={t("email.confirmNewPassword")} maxLength={PASSWORD_MAXIMUM_LENGTH} minLength={PASSWORD_MINIMUM_LENGTH} onChange={(event) => setConfirmation(event.target.value)} required type="password" value={confirmation} />
              </>
            )}
            {message && <p className="boot-error" role="alert">{message}</p>}
            <div className="signin-actions">
              <Button onClick={toSignIn} variant="text">{t("signin.backSign")}</Button>
              <Button loading={working} type="submit" variant="filled">{action.kind === "verify-email" ? t("email.confirmEmail") : t("common.changePassword")}</Button>
            </div>
          </form>
        </div>
      ) : (
        <output className="signin signin-sent">
          <div className="boot-copy">
            {status === "done" ? <p>{t("email.newPasswordReadyExisting")}</p> : <p className="boot-error" role="alert">{message}</p>}
          </div>
          <Button onClick={toSignIn} variant="filled">{t("email.returnSign")}</Button>
        </output>
      )}
    </DoorPage>
  );
}
