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
import { Status } from "./ui/Status";
import { useToast } from "./ui/Toast";
import { TrackList, TrackTitle } from "./ui/TrackList";
import { runRepaint } from "./ui/transition";
import { t } from "../../i18n";
import { useState } from "react";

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
      <Appearance language={language} look={look} model={model} />
    </Page>
  );
}

function FeaturesPane({ model }: Readonly<{ model: FeaturesModel }>) {
  const [log, setLog] = useState(false);
  const off = model.capabilities.filter((capability) => capability.off).length;
  const failed = model.retry !== null && model.kind !== null;
  // The newest change that names a capability: who switched it last, and when.
  const last = (id: string) => model.changes.find((change) => change.turnedOff.includes(id) || change.turnedOn.includes(id));
  const openLog = action("features.changes", t("settings.recentChanges"), () => setLog(true));
  const closeLog = action("features.changes.close", t("common.close"), () => setLog(false));
  return (
    <Page>
      {/* The header says how many features there are and how many are off; the log of changes opens from it. */}
      <PageHeader
        actions={!failed && <ActionButton action={openLog} />}
        after={off > 0 ? <Status status={{ kind: "off", label: t("settings.offCount", { count: off }) }} /> : undefined}
        count={model.state === "loading" || failed ? undefined : model.capabilities.length}
        title={t("settings.features")}
        trail={[SETTINGS]}
      />
      {/* One list takes the page's height and scrolls in its card. A row says who switched it last, so the log is a
          second look, not a second list under twenty rows of switches. */}
      <Grow>
        <Card body="flush" label={t("settings.features")}>
          {model.retry && model.kind
            ? <LoadError error={model.error} kind={model.kind} retry={model.retry} title={t("settings.featuresCouldNotLoad")} verb={t("settings.featuresVerb")} />
            : (
              <>
                <TrackList
                  label={t("settings.features")}
                  loading={model.state === "loading"}
                  rowKey={(row) => row.id}
                  rows={model.capabilities}
                  tracks={[
                    { id: "feature", header: t("settings.feature"), width: "minmax(0, 1fr)", kind: "stack", lines: 1, render: (row) => <TrackTitle action={model.open(row.id, capabilityName(row.id), capabilityAbout(row.id) ?? undefined)} current={model.reading === row.id} title={capabilityName(row.id)} /> },
                    { id: "changed", header: t("settings.lastChanged"), width: "minmax(0, 1fr)", kind: "optional", blank: (row) => last(row.id) === undefined, render: (row) => <LastChange change={last(row.id)} /> },
                    { id: "on", header: t("settings.on"), width: "auto", kind: "end", control: true, render: (row) => <Toggle action={model.toggle(row.id, capabilityName(row.id))} checked={!row.off} /> },
                  ]}
                />
                <output aria-live="polite" className="c-sr">{model.saveStatus}</output>
              </>
            )}
        </Card>
      </Grow>
      {model.reading && <FeaturePanel id={model.reading} model={model} />}
      {log && <ChangesPanel changes={model.changes} close={closeLog} />}
    </Page>
  );
}

/** Who switched a feature last, and when; nothing for one nobody has switched. */
function LastChange({ change }: Readonly<{ change: FlagChange | undefined }>) {
  if (!change) return null;
  return <span className="c-feature-changed"><span data-cut={change.displayName ?? t("settings.deletedPerson")}>{change.displayName ?? t("settings.deletedPerson")}</span><Ago at={change.at} /></span>;
}

/** The last changes of the switches, newest first: what went off and on, who did it and when. */
function ChangesPanel({ changes, close }: Readonly<{ changes: readonly FlagChange[]; close: Action }>) {
  return (
    <SidePanel cancel={close} title={t("settings.recentChanges")}>
      <TrackList
        empty={<Empty icon="history" size="sm" title={t("settings.noChanges")} />}
        header={false}
        label={t("settings.recentChanges")}
        rowKey={(row) => row.id}
        rows={changes}
        tracks={[
          { id: "change", header: t("settings.change"), width: "minmax(0, 1fr)", kind: "stack", render: (row) => <TrackTitle line={row.displayName ?? t("settings.deletedPerson")} title={changeText(row)} /> },
          { id: "when", header: t("settings.lastChanged"), width: "auto", kind: "end", render: (row) => <Ago at={row.at} /> },
        ]}
      />
    </SidePanel>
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

// Each theme is shown in the palette in use: Light and Dark as they will look, System as both. The drawing is the
// option's picture, so a tile carries no icon.
const themes = (palette: Palette): readonly ChoiceOption<ThemePreference>[] => [
  { value: "light", label: t("profile.light"), palette, theme: "light" },
  { value: "dark", label: t("profile.dark"), palette, theme: "dark" },
  { value: "system", label: t("profile.system"), palette, theme: "system" },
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

/**
 * Appearance in two bands. What paints the console (Theme, Palette) stands open as tiles that draw the console in
 * each option's paint, and takes the page's free height. The rest is one row a setting, its control at the end.
 */
function Appearance({ model, look, language }: Readonly<{ model: AppearanceModel; look: LookModel | null; language: LookModel }>) {
  const toast = useToast();
  const choosePalette = (next: Palette) => {
    // A27: a choice that changes the paint cross-fades it; one that leaves it as it is only saves.
    const save = () => void model.setPalette(next).catch((error: unknown) => toast(error instanceof Error ? error.message : t("profile.paletteCouldNotSaved"), "err"));
    if (next === model.palette) save();
    else runRepaint(save);
  };
  // A switch, as every other on-or-off of the console (Features, a notification).
  const ambient = action("appearance.ambient", t("profile.ambient"), () => {
    model.setAmbient(!model.ambient).catch((error: unknown) => toast(error instanceof Error ? error.message : t("profile.ambientCouldNotSaved"), "err"));
  });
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
    <>
      <Grow whole>
        <Card body="flush" label={t("profile.appearance")}>
          <SettingRows fill>
            <Setting label={t("profile.theme")} wide>
              <Choice label={t("profile.theme")} name="theme" onChange={choose} options={themes(model.palette)} tiles value={model.preference} />
            </Setting>
            <Setting label={t("profile.palette")} wide>
              <Choice label={t("profile.palette")} name="palette" onChange={choosePalette} options={PALETTE_OPTIONS} tiles value={model.palette} />
            </Setting>
          </SettingRows>
        </Card>
      </Grow>
      <Card body="flush" label={t("common.settings")}>
        <SettingRows>
          <Setting label={t("profile.accent")}>
            {/* The well, its hex and Reset are one FieldAction row: Reset at the well's height and line. */}
            <FieldAction className="c-profile-accent">
              {/* Reset shows only while a picked colour overrides the palette's own accent. */}
              {chosen && <ActionButton action={reset} variant="ghost" />}
              <span className="c-mono">{shown.toUpperCase()}</span>
              <ColourInput aria-label={t("profile.accent")} onChange={(event) => pick(event.target.value)} value={shown} />
            </FieldAction>
          </Setting>
          <Setting label={t("profile.ambient")}>
            <Toggle action={ambient} checked={model.ambient} />
          </Setting>
          <Setting label={t("profile.language")}>
            <Choice grows label={t("profile.language")} name="language" onChange={chooseFrom(language.options)} options={optionsOf(language.options)} value={language.current} />
          </Setting>
          {look && (
            <Setting label={t("profile.look")}>
              <Choice grows label={t("profile.look")} name="look" onChange={chooseFrom(look.options)} options={optionsOf(look.options)} value={look.current} />
            </Setting>
          )}
        </SettingRows>
      </Card>
    </>
  );
}
