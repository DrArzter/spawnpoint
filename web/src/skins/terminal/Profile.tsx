import type { LinkedLoginAccount } from "../../api/contract";
import { GoogleLoginButton } from "../../components/GoogleLogin";
import { TelegramLoginButton } from "../../components/TelegramLogin";
import type { LoginAccountsModel, ProfileModel } from "../../core/models";
import { Icon, type IconName } from "../../icons";
import { PASSWORD_MAXIMUM_LENGTH, PASSWORD_MINIMUM_LENGTH } from "../../lib/signin";
import { Empty, Field, Indicator, LoadError, Overflow, Page, Panel, SkeletonRows, TextInput, Verb, Verbs } from "./ui";
import { t } from "../../i18n";

export function Profile({ model }: Readonly<{ model: ProfileModel }>) {
  const { member, role, viewer } = model;
  return (
    <Page>
      <header className="t-page-head" data-tip-side="bottom">
        <div className="t-page-title t-page-title-person">
          <Overflow avatar={{ name: member.name, photoUrl: viewer.photoUrl, size: "large" }} groups={[[model.avatar.change], model.avatar.remove ? [model.avatar.remove] : []]} label={t("profile.changePicture")} />
          <div className="t-stack">
            <h1>{member.name}</h1>
            <small>{viewer.username ? `@${viewer.username}` : viewer.email ?? t("profile.spawnpointIdentity")}</small>
          </div>
          <span className="t-tag t-tag-primary">{role?.name ?? t("profile.noRole")}</span>
        </div>
        <Verbs className="t-page-verbs">
          {model.openInBrowser && <Verb action={model.openInBrowser} />}
          <Verb action={model.signOut} />
        </Verbs>
      </header>
      <LoginAccounts model={model.loginAccounts} />
    </Page>
  );
}

const providerPresentation: Readonly<Record<string, { label: string; icon: IconName }>> = {
  password: { label: t("profile.emailPassword"), icon: "mail" },
  telegram: { label: "Telegram", icon: "send" },
  google: { label: "Google", icon: "account_circle" },
  discord: { label: "Discord", icon: "group" },
};

function presentProvider(provider: string): { label: string; icon: IconName } {
  return providerPresentation[provider] ?? { label: provider.replaceAll(/[-_]/g, " ").replace(/^./, (letter) => letter.toUpperCase()), icon: "link" };
}

function accountLine(account: LinkedLoginAccount): string {
  return account.email ?? (account.username ? `@${account.username}` : account.displayName ?? account.subject);
}

function LoginAccounts({ model }: Readonly<{ model: LoginAccountsModel }>) {
  const accounts = model.accounts;
  const offers = model.connectTelegram !== null || model.connectGoogle !== null || model.addPassword !== null;
  return (
    <Panel name={t("profile.signInMethods")}>
      {accounts.status === "loading" && <SkeletonRows label={t("profile.loadingSignInMethods")} rows={2} />}
      {accounts.status === "error" && <LoadError state={accounts} title={t("profile.signInMethodsCouldNot")} verb={t("profile.readSignInMethods")} />}
      {accounts.status === "ready" && accounts.value.length === 0 && <Empty title={t("profile.noSignInMethods")} />}
      {accounts.status === "ready" && accounts.value.length > 0 && (
        <ul className="t-list">
          {accounts.value.map((account) => {
            const presentation = presentProvider(account.provider);
            const rowActions = model.rowActions(account);
            return (
              <li className="t-list-row t-login-row" key={`${account.provider}:${account.subject}`}>
                <span aria-hidden="true" className="t-list-icon"><Icon name={presentation.icon} size={18} /></span>
                <span className="t-stack">
                  <span className="t-account-provider">
                    <strong>{presentation.label}</strong>
                    <Indicator kind={account.verified ? "ok" : "pending"} label={account.verified ? t("common.verified") : t("common.pendingVerification")} />
                  </span>
                  <span>{accountLine(account)}</span>
                </span>
                {rowActions.length > 0 && <Overflow groups={[rowActions]} label={t("profile.managePresentationLabel", { presentationLabel: presentation.label })} size="small" />}
              </li>
            );
          })}
        </ul>
      )}
      {offers && (
        <Verbs>
          {/* The two provider widgets are the providers' own flows; they keep
              their own look, as a sign-in button from elsewhere should. */}
          {model.connectTelegram && <TelegramLoginButton className="t-provider" label={t("profile.addTelegram")} onToken={model.connectTelegram} variant="outlined" />}
          {model.connectGoogle && <GoogleLoginButton className="t-provider" onToken={model.connectGoogle} />}
          {model.addPassword && <Verb action={model.addPassword} />}
        </Verbs>
      )}
      {model.form && (
        <form className="t-form" onSubmit={(event) => { event.preventDefault(); model.form?.submit.run(); }}>
          <h3 className="t-group-name">{model.form.kind === "add" ? t("profile.addEmailPassword") : t("common.changePassword")}</h3>
          <Field label={t("common.email")}><TextInput autoComplete="email" disabled={model.form.kind === "change" || model.form.busy} inputMode="email" onChange={(event) => model.form?.setEmail(event.target.value)} required type="email" value={model.form.email} /></Field>
          {model.form.kind === "change" && <Field label={t("profile.currentPassword")}><TextInput autoComplete="current-password" disabled={model.form.busy} maxLength={PASSWORD_MAXIMUM_LENGTH} onChange={(event) => model.form?.setCurrentPassword(event.target.value)} required type="password" value={model.form.currentPassword} /></Field>}
          <Field hint={t("common.leastPASSWORDMINIMUMLENGTH", { PASSWORD_MINIMUM_LENGTH })} label={model.form.kind === "add" ? t("common.password") : t("common.newPassword")}><TextInput autoComplete="new-password" disabled={model.form.busy} maxLength={PASSWORD_MAXIMUM_LENGTH} minLength={PASSWORD_MINIMUM_LENGTH} onChange={(event) => model.form?.setPassword(event.target.value)} required type="password" value={model.form.password} /></Field>
          <Field label={t("profile.confirmPassword")}><TextInput autoComplete="new-password" disabled={model.form.busy} maxLength={PASSWORD_MAXIMUM_LENGTH} minLength={PASSWORD_MINIMUM_LENGTH} onChange={(event) => model.form?.setConfirmation(event.target.value)} required type="password" value={model.form.confirmation} /></Field>
          {model.form.error && <p className="t-error" role="alert">{model.form.error}</p>}
          <Verbs>
            <Verb action={model.form.submit} tone="primary" type="submit" />
            <Verb action={model.form.cancel} />
          </Verbs>
        </form>
      )}
    </Panel>
  );
}
