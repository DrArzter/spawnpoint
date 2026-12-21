import type { ReactNode } from "react";

import { noteTip } from "../../components/ui/Tooltip";
import type { LinkedLoginAccount } from "../../api/contract";
import { GoogleLoginButton } from "../../components/GoogleLogin";
import { TelegramLoginButton } from "../../components/TelegramLogin";
import { action, type Action } from "../../core/actions";
import type { AvatarModel, LoginAccountsModel, ProfileModel } from "../../core/models";
import { PASSWORD_MAXIMUM_LENGTH, PASSWORD_MINIMUM_LENGTH } from "../../lib/signin";
import type { IconName } from "../../icons";
import { ActionButton } from "./ui/ActionButton";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { Copy } from "./ui/Copy";
import { LoadError } from "./ui/Empty";
import { Field, TextInput } from "./ui/Fields";
import { Grid } from "./ui/Grid";
import { Tick } from "./ui/Tick";
import { Indicator } from "./ui/Indicator";
import { MarkedText } from "./ui/MarkedText";
import { Notice } from "./ui/Notice";
import { Overflow } from "./ui/Overflow";
import { PageHeader } from "./ui/PageHeader";
import { Grow, Page } from "./ui/Page";
import { SidePanel } from "./ui/SidePanel";
import { TrackList, TrackTitle, type Track } from "./ui/TrackList";
import { t } from "../../i18n";

// Profile: the name, its role and its id at the start, the verbs at the end edge; the person's sign-in methods below.
// How the panel looks is on the Settings page (ADR-0127).
export function Profile({ model }: Readonly<{ model: ProfileModel }>) {
  const { member, role, viewer } = model;
  const may = model.may && model.may.length > 0 ? model.may : null;
  return (
    <>
    <Page>
      <PageHeader
        actions={<>
          {model.openInBrowser && <ActionButton action={model.openInBrowser} />}
          <ActionButton action={model.signOut} />
        </>}
        after={(
          <>
          {role && <Chip>{role.name}</Chip>}
          {/* The name is the title; the identity id is no name, so it stays behind Copy. */}
          <Copy value={member.id} what={t("profile.identityID2")} />
          </>
        )}
        lead={<Overflow actions={avatarActions(model.avatar)} avatar={{ name: member.name, photoUrl: viewer.photoUrl, size: "lg" }} label={t("profile.changePicture")} />}
        title={member.name}
      />
      {/* Nothing here can grow: a still Grow ends the page, its card at the top (R14). What the person may do, once read, is that last card. */}
      {may && <Grid kind="band"><SignInMethods model={model.loginAccounts} /></Grid>}
      <Grow still>
        {may ? <MayDo groups={may} /> : <SignInMethods model={model.loginAccounts} />}
      </Grow>
    </Page>
    {model.loginAccounts.form && <PasswordPanel form={model.loginAccounts.form} />}
    </>
  );
}

type MayRow = NonNullable<ProfileModel["may"]>[number];

const mayTracks: readonly Track<MayRow>[] = [
  // One row an area; what is held there reads across the row, each permission's meaning behind its own word.
  { id: "area", header: t("profile.area"), width: "minmax(140px, auto)", compactWidth: "minmax(0, 1fr)", kind: "stack", lines: 1, compactLine: true, render: (row) => <TrackTitle compactLine={<MayWords row={row} />} title={row.group} /> },
  { id: "may", header: t("access.permissions"), width: "minmax(0, 1fr)", kind: "optional", render: (row) => <MayWords row={row} /> },
  { id: "count", header: t("profile.held"), width: "auto", kind: "num", quietHeader: true, render: (row) => <Tick value={row.permissions.length} /> },
];

function MayWords({ row }: Readonly<{ row: MayRow }>) {
  return (
    <span className="c-may">
      {row.permissions.map((permission) => <span className="c-may-word" key={permission.id} {...noteTip(permission.description)}>{permission.label}</span>)}
    </span>
  );
}

/** The person's own permissions by area: what the role chip in the header stands for. */
function MayDo({ groups }: Readonly<{ groups: NonNullable<ProfileModel["may"]> }>) {
  return (
    <Card body="flush" count={groups.reduce((sum, group) => sum + group.permissions.length, 0)} title={t("access.permissions")}>
      <TrackList label={t("access.permissions")} rowKey={(row) => row.group} rows={groups} tracks={mayTracks} />
    </Card>
  );
}

function avatarActions(model: AvatarModel): readonly Action[] {
  return model.remove ? [model.change, model.remove] : [model.change];
}

const providers: Readonly<Record<string, { label: string; icon: IconName }>> = {
  password: { label: t("common.email"), icon: "mail" },
  telegram: { label: "Telegram", icon: "send" },
  google: { label: "Google", icon: "account_circle" },
  discord: { label: "Discord", icon: "group" },
};

function provider(id: string): { label: string; icon: IconName } {
  return providers[id] ?? { label: id.replaceAll(/[-_]/g, " ").replace(/^./, (letter) => letter.toUpperCase()), icon: "link" };
}

type MethodRow = Readonly<{
  key: string;
  provider: string;
  account: LinkedLoginAccount | null;
  actions: readonly Action[];
  /** The provider's own sign-in widget, for a method not linked yet. */
  widget?: ReactNode;
}>;

/** The provider's own sign-in widget for a method not linked yet; none for a provider without one. */
function linkWidget(id: string, model: LoginAccountsModel): ReactNode {
  if (id === "telegram" && model.connectTelegram) return <TelegramLoginButton label={t("profile.link")} onToken={model.connectTelegram} variant="outlined" />;
  if (id === "google" && model.connectGoogle) return <GoogleLoginButton onToken={model.connectGoogle} />;
  return undefined;
}

// Linked methods first, then each method the person can still add.
function methodRows(model: LoginAccountsModel, accounts: readonly LinkedLoginAccount[]): MethodRow[] {
  const rows: MethodRow[] = accounts.map((account) => ({
    key: `${account.provider}:${account.subject}`,
    provider: account.provider,
    account,
    actions: [...model.rowActions(account), ...(account.provider === "password" && model.addPassword ? [model.addPassword] : [])],
  }));
  const linked = new Set(accounts.map((account) => account.provider));
  if (!linked.has("password") && model.addPassword) rows.push({ key: "password", provider: "password", account: null, actions: [model.addPassword] });
  for (const id of model.linkable) {
    if (linked.has(id)) continue;
    rows.push({ key: id, provider: id, account: null, actions: [], widget: linkWidget(id, model) });
  }
  return rows;
}

function accountText(account: LinkedLoginAccount | null): ReactNode {
  if (!account) return <span className="c-faint">{t("profile.notLinked")}</span>;
  const text = account.email ?? (account.username ? `@${account.username}` : account.displayName ?? "");
  return (
    <MarkedText mark={!account.verified && <Indicator status={{ kind: "pending", label: t("common.pendingVerification") }} />} text={text} />
  );
}

// One control in the action column (owner rule): a lone action is its button; two or more share one menu.
function RowActions({ row }: Readonly<{ row: MethodRow }>) {
  const [only] = row.actions;
  return (
    <>
      {row.widget}
      {row.actions.length === 1 && only && <ActionButton action={only} size="sm" />}
      {row.actions.length > 1 && <Overflow actions={row.actions} label={t("common.moreLabel", { label: provider(row.provider).label })} size="sm" />}
    </>
  );
}

const tracks: readonly Track<MethodRow>[] = [
  {
    id: "method",
    header: t("profile.method"),
    width: "minmax(140px, auto)",
    // Room for a method's name on a phone; the row's controls wrap first.
    compactWidth: "minmax(8em, 1fr)",
    kind: "stack",
    lines: 1,
    compactLine: true,
    render: (row) => {
      const look = provider(row.provider);
      return <TrackTitle compactLine={accountText(row.account)} icon={look.icon} title={look.label} />;
    },
  },
  { id: "account", header: t("common.account"), width: "minmax(0, 1fr)", kind: "optional", render: (row) => accountText(row.account) },
  { id: "action", header: t("common.action"), width: "auto", kind: "end", control: true, quietHeader: true, render: (row) => <RowActions row={row} /> },
];

function SignInMethods({ model }: Readonly<{ model: LoginAccountsModel }>) {
  const accounts = model.accounts;
  return (
    <Card body="flush" title={t("profile.signInMethods")}>
      {accounts.status === "error" && <LoadError error={accounts.error} kind={accounts.kind} retry={accounts.retry} title={t("profile.signInMethodsCouldNot")} verb={t("profile.readSignInMethods")} />}
      {accounts.status !== "error" && <TrackList label={t("profile.signInMethods")} loading={accounts.status === "loading"} rowKey={(row) => row.key} rows={accounts.status === "ready" ? methodRows(model, accounts.value) : []} tracks={tracks} />}
    </Card>
  );
}

function PasswordPanel({ form }: Readonly<{ form: NonNullable<LoginAccountsModel["form"]> }>) {
  const length = t("profile.pASSWORDMINIMUMLENGTHPASSWORD", { PASSWORD_MINIMUM_LENGTH, PASSWORD_MAXIMUM_LENGTH });
  return (
    <SidePanel actions={<ActionButton action={form.submit} variant="primary" />} cancel={form.cancel} dirty={form.dirty} title={form.kind === "add" ? t("profile.addEmailPassword") : t("common.changePassword")}>
      {form.kind === "add" && (
        <Field label={t("common.email")}>
          <TextInput autoComplete="email" disabled={form.busy} inputMode="email" onChange={(event) => form.setEmail(event.target.value)} required type="email" value={form.email} />
        </Field>
      )}
      {form.kind === "change" && (
        <Field label={t("profile.currentPassword")}>
          <TextInput autoComplete="current-password" disabled={form.busy} maxLength={PASSWORD_MAXIMUM_LENGTH} onChange={(event) => form.setCurrentPassword(event.target.value)} required type="password" value={form.currentPassword} />
        </Field>
      )}
      <Field label={t("common.newPassword")}>
        <TextInput autoComplete="new-password" data-tip={length} disabled={form.busy} maxLength={PASSWORD_MAXIMUM_LENGTH} minLength={PASSWORD_MINIMUM_LENGTH} onChange={(event) => form.setPassword(event.target.value)} required type="password" value={form.password} />
      </Field>
      <Field label={t("profile.confirmPassword")}>
        <TextInput autoComplete="new-password" disabled={form.busy} maxLength={PASSWORD_MAXIMUM_LENGTH} minLength={PASSWORD_MINIMUM_LENGTH} onChange={(event) => form.setConfirmation(event.target.value)} required type="password" value={form.confirmation} />
      </Field>
      {form.error && <Notice notice={{ id: "password-error", tone: "error", title: form.error }} />}
    </SidePanel>
  );
}
