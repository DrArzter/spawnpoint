import { useState } from "react";

import { useSnackbar } from "../../components/ui/Snackbar";
import type { AppearanceModel, FeaturesModel, LookModel, SettingsModel } from "../../core/models";
import { DEFAULT_ACCENT, parseHex } from "../../styles/accent";
import type { ThemePreference } from "../../telegram";
import { Choice, Choices, Field, Key, LoadError, Page, Panel, SkeletonRows, TextInput, Toggle } from "./ui";
import { capabilityName } from "../../core/capabilities";
import { t } from "../../i18n";

// Settings (ADR-0127): the panel's look for this person, and the owner's feature switches.
export function Settings({ model }: Readonly<{ model: SettingsModel }>) {
  return (
    <Page>
      <header className="t-page-head"><div className="t-page-title"><h1>{t("common.settings")}</h1></div></header>
      <Appearance language={model.language} look={model.look} model={model.appearance} />
      {model.features && <Features model={model.features} />}
    </Page>
  );
}

function Features({ model }: Readonly<{ model: FeaturesModel }>) {
  return (
    <Panel name={t("settings.features")}>
      {model.retry && model.kind && <LoadError state={{ error: model.error, kind: model.kind, retry: model.retry }} title={t("settings.featuresCouldNotLoad")} verb={t("settings.featuresVerb")} />}
      {model.state === "loading" ? <SkeletonRows label={t("settings.features")} rows={6} /> : model.capabilities.map((item) => (
        <Toggle action={model.toggle(item.id, capabilityName(item.id))} checked={!item.off} key={item.id} />
      ))}
    </Panel>
  );
}

const THEMES: readonly { id: ThemePreference; label: string }[] = [
  { id: "system", label: t("profile.system") },
  { id: "light", label: t("profile.light") },
  { id: "dark", label: t("profile.dark") },
];

function Appearance({ model, look, language }: Readonly<{ model: AppearanceModel; look: LookModel | null; language: LookModel }>) {
  const notify = useSnackbar();
  const [draft, setDraft] = useState(model.accent);

  function save(next: { theme?: ThemePreference; accent?: string }) {
    const writes: Promise<void>[] = [];
    if (next.theme) writes.push(model.setPreference(next.theme));
    if (next.accent) writes.push(model.setAccent(next.accent));
    Promise.all(writes).catch((error: unknown) => {
      notify({ tone: "error", message: error instanceof Error ? error.message : t("profile.appearanceCouldNotSaved") });
    });
  }

  function commitAccent(value: string) {
    setDraft(value);
    if (parseHex(value) !== null) save({ accent: value.trim().toLowerCase() });
  }

  const valid = parseHex(draft) !== null;
  return (
    <Panel name={t("profile.appearance")}>
      <div className="t-settings">
        <div className="t-setting">
          <span className="t-setting-label" id="t-appearance-theme">{t("profile.theme")}</span>
          <Choices label={t("profile.theme")}>
            {THEMES.map((option) => <Choice key={option.id} onClick={() => save({ theme: option.id })} pressed={model.preference === option.id}>{option.label}</Choice>)}
          </Choices>
        </div>
        {look && (
          <div className="t-setting">
            <span className="t-setting-label">{t("profile.look")}</span>
            <Choices label={t("profile.look")}>
              {look.options.map((option) => <Choice data-action={option.choose.id} key={option.id} onClick={option.choose.run} pressed={option.id === look.current} title={option.choose.hint}>{option.name}</Choice>)}
            </Choices>
          </div>
        )}
        <div className="t-setting">
          <span className="t-setting-label">{t("profile.language")}</span>
          <Choices label={t("profile.language")}>
            {language.options.map((option) => <Choice data-action={option.choose.id} key={option.id} lang={option.id} onClick={option.choose.run} pressed={option.id === language.current} title={option.choose.hint}>{option.name}</Choice>)}
          </Choices>
        </div>
        <div className="t-setting">
          <span className="t-setting-label">{t("profile.accent")}</span>
          <div className="t-accent-row">
            <label className="t-accent-well">
              <input aria-label={t("profile.pickAccentColour")} onChange={(event) => commitAccent(event.target.value)} type="color" value={parseHex(draft) ? draft : model.accent} />
            </label>
            <Field hideLabel hint={valid ? undefined : t("profile.sixHexDigitsExample")} label={t("profile.accentColourHex")}>
              <TextInput mono onChange={(event) => commitAccent(event.target.value)} spellCheck={false} value={draft} />
            </Field>
            <Key disabled={model.accent === DEFAULT_ACCENT} label={t("profile.reset")} onClick={() => { setDraft(DEFAULT_ACCENT); save({ accent: DEFAULT_ACCENT }); }} />
          </div>
        </div>
      </div>
    </Panel>
  );
}
