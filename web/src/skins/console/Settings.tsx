import { action, type Action } from "../../core/actions";
import type { AppearanceModel, FeaturesModel, LookModel, SettingsModel } from "../../core/models";
import { capabilityAbout, capabilityName, capabilityWhenOff } from "../../core/capabilities";
import type { FlagChange } from "../../api/contract";
import type { SettingsSection } from "../../model";
import { DEFAULT_ACCENT, parseHex } from "../../styles/accent";
import { PALETTES, type Palette } from "../../styles/palette";
import { resolveTheme, type ThemePreference } from "../../telegram";
import type { IconName } from "../../icons";
import { PALETTE_ACCENT } from "./ui/accent";
import { ActionButton } from "./ui/ActionButton";
import { Ago } from "./ui/Ago";
import { Card } from "./ui/Card";
import { DetailList } from "./ui/DetailList";
import { Choice, type ChoiceOption } from "./ui/Choice";
import { Empty, LoadError } from "./ui/Empty";
import { ColourInput, FieldAction, Toggle } from "./ui/Fields";
import { ListColumn, ListItemIcon } from "./ui/ListColumn";
import { Grow, Page } from "./ui/Page";
import { PageHeader, type Crumb } from "./ui/PageHeader";
import { SidePanel } from "./ui/SidePanel";
import { Setting, Settings as SettingRows } from "./ui/Setting";
import { SplitPage } from "./ui/SplitPage";
import { useToast } from "./ui/Toast";
import { TrackList, TrackTitle } from "./ui/TrackList";
import { runRepaint } from "./ui/transition";
import { t } from "../../i18n";

// Settings (ADR-0127): sections on the left, the chosen one on the right, as Access is laid out.
// Appearance is everyone's; Features is offered only to a holder of flags.manage.

const SECTIONS: readonly Readonly<{ id: SettingsSection; icon: IconName; name: () => string }>[] = [
  { id: "appearance", icon: "contrast", name: () => t("profile.appearance") },
  { id: "features", icon: "tune", name: () => t("settings.features") },
];

const SETTINGS: Crumb = { label: t("common.settings"), href: "#/settings/appearance" };

export function Settings({ model }: Readonly<{ model: SettingsModel }>) {
  const sections = SECTIONS.filter((section) => section.id !== "features" || model.features !== null);
  const list = (
    <ListColumn
      groups={[{ id: "sections", items: sections.map((section) => (
        <ListItemIcon current={model.section === section.id} href={`#/settings/${section.id}`} icon={section.icon} key={section.id} name={section.name()} />
      )) }]}
      label={t("common.settings")}
    />
  );
  const pane = model.section === "features" && model.features
    ? <FeaturesPane model={model.features} />
    : <AppearancePane language={model.language} look={model.look} model={model.appearance} />;
  return <SplitPage list={list} selected>{pane}</SplitPage>;
}

function AppearancePane({ model, look, language }: Readonly<{ model: AppearanceModel; look: LookModel | null; language: LookModel }>) {
  return (
    <Page>
      <PageHeader title={t("profile.appearance")} trail={[SETTINGS]} />
      {/* Nothing here can grow: a still Grow ends the page, its settings at the top (R14). */}
      <Grow still>
        <Appearance language={language} look={look} model={model} />
      </Grow>
    </Page>
  );
}

function FeaturesPane({ model }: Readonly<{ model: FeaturesModel }>) {
  return (
    <Page>
      <PageHeader title={t("settings.features")} trail={[SETTINGS]} />
      {model.retry && model.kind
        ? <Grow><Card body="flush" label={t("settings.features")}><LoadError error={model.error} kind={model.kind} retry={model.retry} title={t("settings.featuresCouldNotLoad")} verb={t("settings.featuresVerb")} /></Card></Grow>
        : (
          <>
            <Card body="flush" label={t("settings.features")}>
              <TrackList
                label={t("settings.features")}
                loading={model.state === "loading"}
                rowKey={(row) => row.id}
                rows={model.capabilities}
                tracks={[
                  { id: "feature", header: t("settings.feature"), width: "minmax(0, 1fr)", kind: "stack", lines: 1, render: (row) => <TrackTitle action={model.open(row.id, capabilityName(row.id), capabilityAbout(row.id) ?? undefined)} current={model.reading === row.id} title={capabilityName(row.id)} /> },
                  { id: "on", header: t("settings.on"), width: "auto", kind: "end", render: (row) => <Toggle action={model.toggle(row.id, capabilityName(row.id))} checked={!row.off} /> },
                ]}
              />
              <output aria-live="polite" className="c-sr">{model.saveStatus}</output>
            </Card>
            <Grow>
              <Card body="flush" title={t("settings.recentChanges")}>
                <TrackList
                  empty={<Empty icon="history" size="sm" title={t("settings.noChanges")} />}
                  label={t("settings.recentChanges")}
                  loading={model.state === "loading"}
                  rowKey={(row) => row.id}
                  rows={model.changes}
                  tracks={[
                    { id: "change", header: t("settings.change"), width: "minmax(0, 1fr)", kind: "stack", lines: 1, render: (row) => <TrackTitle title={changeText(row)} /> },
                    { id: "who", header: t("settings.who"), width: "minmax(0, 12rem)", kind: "stack", lines: 1, render: (row) => <TrackTitle title={row.displayName ?? t("settings.deletedPerson")} /> },
                    { id: "when", header: t("settings.when"), width: "auto", kind: "end", render: (row) => <Ago at={row.at} /> },
                  ]}
                />
              </Card>
            </Grow>
          </>
        )}
      {model.reading && <FeaturePanel id={model.reading} model={model} />}
    </Page>
  );
}

/** One feature opened: what it does, what switching it off takes away, and its switch. */
function FeaturePanel({ id, model }: Readonly<{ id: string; model: FeaturesModel }>) {
  const off = model.capabilities.find((item) => item.id === id)?.off ?? false;
  const about = capabilityAbout(id);
  const whenOff = capabilityWhenOff(id);
  const last = model.changes.find((change) => change.turnedOff.includes(id) || change.turnedOn.includes(id));
  const toggle = model.toggle(id, off ? t("settings.switchOn") : t("settings.switchOff"));
  return (
    <SidePanel actions={<ActionButton action={toggle} variant={off ? "primary" : "danger"} />} cancel={model.close} title={capabilityName(id)}>
      <DetailList
        columns="two"
        details={[
          { label: t("settings.state"), value: { type: "status", status: off ? { kind: "off", label: t("settings.stateOff") } : { kind: "ok", label: t("settings.stateOn") } } },
          ...(last ? [{ label: t("settings.lastChanged"), value: { type: "text" as const, text: last.displayName ?? t("settings.deletedPerson") }, hintTime: last.at }] : []),
          ...(about ? [{ key: "meaning" as const, label: t("settings.whatItDoes"), value: { type: "text" as const, text: about, wrap: true } }] : []),
          ...(whenOff ? [{ key: "steps" as const, label: t("settings.whenOff"), value: { type: "text" as const, text: whenOff, wrap: true } }] : []),
        ]}
        label={capabilityName(id)}
        spans={{ meaning: "full", steps: "full" }}
      />
    </SidePanel>
  );
}

function changeText(change: FlagChange): string {
  const names = (ids: readonly string[]) => ids.map(capabilityName).join(", ");
  return [
    change.turnedOff.length > 0 ? t("settings.changeOff", { names: names(change.turnedOff) }) : null,
    change.turnedOn.length > 0 ? t("settings.changeOn", { names: names(change.turnedOn) }) : null,
  ].filter((part): part is string => part !== null).join(" · ");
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
    // A27: a choice that changes the paint cross-fades it; one that leaves it as it is only saves.
    const save = () => void model.setPalette(next).catch((error: unknown) => toast(error instanceof Error ? error.message : t("profile.paletteCouldNotSaved"), "err"));
    if (next === model.palette) save();
    else runRepaint(save);
  };
  const chooseAmbient = (next: "on" | "off") => {
    model.setAmbient(next === "on").catch((error: unknown) => toast(error instanceof Error ? error.message : t("profile.ambientCouldNotSaved"), "err"));
  };
  const choose = (next: ThemePreference) => {
    const save = () => void model.setPreference(next).catch((error: unknown) => toast(error instanceof Error ? error.message : t("profile.themeCouldNotSaved"), "err"));
    if (resolveTheme(next) === model.theme) save();
    else runRepaint(save);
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
    <Card body="flush" label={t("profile.appearance")}>
      <SettingRows>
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
      </SettingRows>
    </Card>
  );
}
