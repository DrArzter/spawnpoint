import type { ReactNode } from "react";

import type { LinkedLoginAccount } from "../../api/contract";
import { GoogleLoginButton } from "../../components/GoogleLogin";
import { TelegramLoginButton } from "../../components/TelegramLogin";
import { action, type Action } from "../../core/actions";
import type { AppearanceModel, AvatarModel, LoginAccountsModel, LookModel, ProfileModel } from "../../core/models";
import { PASSWORD_MAXIMUM_LENGTH, PASSWORD_MINIMUM_LENGTH } from "../../lib/signin";
import { DEFAULT_ACCENT, parseHex } from "../../styles/accent";
import { PALETTES, type Palette } from "../../styles/palette";
import type { ThemePreference } from "../../telegram";
import type { IconName } from "../../icons";
import { PALETTE_ACCENT } from "./ui/accent";
import { Choice, type ChoiceOption } from "./ui/Choice";
import { Setting, Settings } from "./ui/Setting";
import { ActionButton } from "./ui/ActionButton";
import { Card } from "./ui/Card";
import { Chip } from "./ui/Chip";
import { Copy } from "./ui/Copy";
import { LoadError } from "./ui/Empty";
import { ColourInput, Field, FieldAction, TextInput } from "./ui/Fields";
import { Grid } from "./ui/Grid";
import { Indicator } from "./ui/Indicator";
import { MarkedText } from "./ui/MarkedText";
import { Notice } from "./ui/Notice";
import { Overflow } from "./ui/Overflow";
import { PageHeader } from "./ui/PageHeader";
import { Grow, Page } from "./ui/Page";
import { SidePanel } from "./ui/SidePanel";
import { useToast } from "./ui/Toast";
import { TrackList, TrackTitle, type Track } from "./ui/TrackList";
import { t } from "../../i18n";

// Profile: the name, its role and its id at the start, the verbs at the end edge; the skin's only theme control.
export function Profile({ model }: Readonly<{ model: ProfileModel }>) {
  const { member, role, viewer } = model;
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
      {/* Nothing here can grow: a still Grow ends the page, its settings at the top (R14). */}
      <Grow still>
        <Grid kind="profile">
          <SignInMethods model={model.loginAccounts} />
          <Appearance language={model.language} look={model.look} model={model.appearance} />
        </Grid>
      </Grow>
    </Page>
    {model.loginAccounts.form && <PasswordPanel form={model.loginAccounts.form} />}
    </>
  );
}

function avatarActions(model: AvatarModel): readonly Action[] {
  return model.remove ? [model.change, model.remove] : [model.change];
}

const THEMES: readonly ChoiceOption<ThemePreference>[] = [
  { value: "light", label: t("profile.light"), icon: "light_mode" },
  { value: "dark", label: t("profile.dark"), icon: "dark_mode" },
  { value: "system", label: t("profile.system"), icon: "contrast" },
];

const AMBIENT: readonly ChoiceOption<"on" | "off">[] = [
  { value: "on", label: t("profile.ambientOn") },
  { value: "off", label: t("profile.ambientOff") },
];

const PALETTE_LABEL: Readonly<Record<Palette, string>> = {
  iris: t("profile.paletteIris"),
  autumn: t("profile.paletteAutumn"),
  winter: t("profile.paletteWinter"),
  spring: t("profile.paletteSpring"),
  summer: t("profile.paletteSummer"),
};

// The palettes come from the registry, each shown by its ground, surface and accent (tokens.css).
const PALETTE_OPTIONS: readonly ChoiceOption<Palette>[] = PALETTES.map((palette) => ({ value: palette, label: PALETTE_LABEL[palette], palette }));

/** One setting: its name at the start, its control at the end, on the rows' shared tracks (a phone stacks them). */
function Appearance({ model, look, language }: Readonly<{ model: AppearanceModel; look: LookModel | null; language: LookModel }>) {
  const toast = useToast();
  const choosePalette = (next: Palette) => {
    model.setPalette(next).catch((error: unknown) => toast(error instanceof Error ? error.message : t("profile.paletteCouldNotSaved"), "err"));
  };
  const chooseAmbient = (next: "on" | "off") => {
    model.setAmbient(next === "on").catch((error: unknown) => toast(error instanceof Error ? error.message : t("profile.ambientCouldNotSaved"), "err"));
  };
  const choose = (next: ThemePreference) => {
    model.setPreference(next).catch((error: unknown) => toast(error instanceof Error ? error.message : t("profile.themeCouldNotSaved"), "err"));
  };
  // The iris is the face's own accent; a colour picked here overrides it until Reset.
  const pick = (next: string) => {
    if (parseHex(next) === null) return;
    model.setAccent(next.trim().toLowerCase()).catch((error: unknown) => toast(error instanceof Error ? error.message : t("profile.accentCouldNotSaved"), "err"));
  };
  const chosen = model.accent.toLowerCase() !== DEFAULT_ACCENT;
  // Without a pick the well shows what the console draws: the palette's own accent.
  const shown = chosen && parseHex(model.accent) ? model.accent : PALETTE_ACCENT[model.palette];
  const reset = action("appearance.accent.reset", t("profile.reset"), () => pick(DEFAULT_ACCENT));
  const chooseFrom = (options: readonly Readonly<{ id: string; choose: Action }>[]) => (id: string) => {
    const choice = options.find((option) => option.id === id)?.choose;
    if (choice && !choice.disabled) choice.run();
  };
  const optionsOf = (options: readonly Readonly<{ id: string; name: string; choose: Action }>[]) => options.map((option) => ({ value: option.id, label: option.name, action: option.choose.id }));
  return (
    <Card body="flush" title={t("profile.appearance")}>
      <Settings>
        <Setting label={t("profile.theme")}>
          <Choice label={t("profile.theme")} name="theme" onChange={choose} options={THEMES} value={model.preference} />
        </Setting>
        {look && (
          <Setting label={t("profile.look")}>
            <Choice grows label={t("profile.look")} name="look" onChange={chooseFrom(look.options)} options={optionsOf(look.options)} value={look.current} />
          </Setting>
        )}
        <Setting label={t("profile.language")}>
          <Choice grows label={t("profile.language")} name="language" onChange={chooseFrom(language.options)} options={optionsOf(language.options)} value={language.current} />
        </Setting>
        <Setting label={t("profile.palette")}>
          <Choice grows label={t("profile.palette")} name="palette" onChange={choosePalette} options={PALETTE_OPTIONS} value={model.palette} />
        </Setting>
        <Setting label={t("profile.ambient")}>
          <Choice label={t("profile.ambient")} name="ambient" onChange={chooseAmbient} options={AMBIENT} value={model.ambient ? "on" : "off"} />
        </Setting>
        <Setting label={t("profile.accent")}>
          {/* The well, its hex and Reset are one FieldAction row: Reset at the well's height and line. */}
          <FieldAction className="c-profile-accent">
            <ColourInput aria-label={t("profile.accent")} onChange={(event) => pick(event.target.value)} value={shown} />
            <span className="c-mono">{shown.toUpperCase()}</span>
            {/* Reset shows only while a picked colour overrides the palette's own accent. */}
            {chosen && <ActionButton action={reset} variant="ghost" />}
          </FieldAction>
        </Setting>
      </Settings>
    </Card>
  );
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
  { id: "action", header: t("common.action"), width: "auto", kind: "end", quietHeader: true, render: (row) => <RowActions row={row} /> },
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
