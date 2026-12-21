import { connectionOptions } from "../src/core/forms.ts";
import "./support/browser.ts";

import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { ConfirmationModel, ConnectionFieldsModel, CreatePresetModel, PresetFieldModel, CreateWorldModel, GameSettingsModel, InvitationModel, FeaturesModel, ProfileModel, SettingsModel, WorldSettingsModel } from "../src/core/models.ts";
import { ConfirmationDialog, CreatePresetSheet, CreateWorldSheet, GameSettingsSheet, InvitationSheet, WorldSettingsSheet } from "../src/skins/console/Dialogs.tsx";
import { Profile } from "../src/skins/console/Profile.tsx";
import { Settings } from "../src/skins/console/Settings.tsx";
import { aGame, aMember, aPreset, aRole, aWorld, noop, spy } from "./support/fixtures.ts";

const world = aWorld();
const game = aGame({ presets: [aPreset()], worlds: [world] });

const profile: ProfileModel = {
  member: aMember({ id: "m1", name: "Kai Ashby", roleId: "role-a" }),
  role: aRole({ id: "role-a", name: "Role A" }),
  viewer: { displayName: "Kai Ashby", inTelegram: false },
  avatar: { change: spy("profile.avatar.change", "Change picture"), remove: null },
  signOut: spy("profile.signout", "Sign out"),
  openInBrowser: null,
  loginAccounts: {
    accounts: { status: "ready", value: [{ provider: "password", subject: "p", displayName: null, username: null, email: "kai@example.test", photoUrl: null, verified: true }] },
    linkable: ["telegram"],
    connectTelegram: null,
    connectGoogle: null,
    addPassword: null,
    form: null,
    rowActions: () => [spy("accounts.password.change", "Change password"), spy("accounts.password.reset", "Send reset link")],
  },
} as ProfileModel;

// Appearance moved from Profile to Settings (ADR-0127).
const settings: SettingsModel = {
  section: "appearance",
  appearance: { preference: "dark", theme: "dark", accent: "#5747e0", setPreference: async () => undefined, setAccent: async () => undefined, palette: "iris", setPalette: async () => undefined, ambient: true, setAmbient: async () => undefined },
  look: { current: "console", options: [{ id: "terminal", name: "Terminal", choose: spy("look.terminal", "Terminal") }] },
  language: { current: "en", options: [{ id: "en", name: "English", choose: spy("language.en", "English", { disabled: true }) }, { id: "ru", name: "Русский", choose: spy("language.ru", "Русский") }] },
  features: null,
};

const fleet: ConnectionFieldsModel = { placement: "fleet", setPlacement: noop, fleetAvailable: true, connectivity: "raw", setConnectivity: noop, dnsAvailable: true, connections: connectionOptions("fleet", true) };
const persistent: ConnectionFieldsModel = { ...fleet, placement: "configured", connectivity: "zerotier", connections: connectionOptions("configured", true) };

test("profile: the name is the title, the role chip follows it at the start, and the verbs keep the end edge", () => {
  const markup = renderToStaticMarkup(createElement(Profile, { model: profile }));
  assert.match(markup, /<h1[^>]*>Kai Ashby/);
  assert.match(markup, /<\/nav><span class="c-chip"[^>]*>.*?Role A/, "the role sits after the title");
  assert.doesNotMatch(markup.slice(markup.indexOf('class="c-page-actions"')), /c-chip/, "no chip among the verbs");
  assert.match(markup, /aria-label="Copy identity ID"/);
  const roleless = renderToStaticMarkup(createElement(Profile, { model: { ...profile, role: undefined } }));
  assert.doesNotMatch(roleless, /c-chip/, "no role, no chip");
});

test("profile: what the person may do is one row an area in the catalogue's words, each meaning a tooltip; without the catalogue the sign-in methods end the page alone", () => {
  const permission = (id: string, group: string, label: string) => ({ id, group, label, description: `${label}, explained.`, reserved: false });
  const may = [{ group: "Worlds", permissions: [permission("status.read", "Worlds", "See status"), permission("console.use", "Worlds", "Use the console")] }, { group: "Sessions", permissions: [permission("session.start", "Sessions", "Start")] }];
  const markup = renderToStaticMarkup(createElement(Profile, { model: { ...profile, may } }));
  assert.match(markup, /<h2[^>]*>Permissions<span class="c-count">.*?3.*?<\/span><\/h2>/);
  assert.match(markup, /<span class="c-may-word" data-tip="Use the console, explained\." tabindex="0">Use the console<\/span>/);
  assert.ok(markup.indexOf("Sign-in methods") < markup.indexOf(">Permissions<"), "the methods a person acts on come first");
  assert.equal(markup.match(/data-layout="grow"/g)?.length, 1, "one Grow ends the page");
  for (const none of [undefined, null, []]) {
    const bare = renderToStaticMarkup(createElement(Profile, { model: { ...profile, may: none } }));
    assert.doesNotMatch(bare, /c-may|>Permissions</);
    assert.match(bare, /Sign-in methods/);
  }
});

test("heldByArea: only what is held, in catalogue order, by area; null until the catalogue is read", async () => {
  const { heldByArea } = await import("../src/core/roles.ts");
  const entry = (id: string, group: string) => ({ id, group, label: id, description: "", reserved: false });
  const catalogue = [entry("a", "One"), entry("b", "Two"), entry("c", "One"), entry("d", "Three")];
  assert.equal(heldByArea([], new Set(["a"])), null);
  assert.deepEqual(heldByArea(catalogue, new Set(["c", "b", "a", "unknown"]))?.map((row) => [row.group, row.permissions.map((item) => item.id)]), [["One", ["a", "c"]], ["Two", ["b"]]]);
});

test("settings: Appearance is two bands; what paints the console stands open as tiles, the rest is one row a setting", () => {
  const markup = renderToStaticMarkup(createElement(Settings, { model: settings }));
  assert.equal(markup.match(/data-layout="grow"/g)?.length, 1, "one Grow");
  assert.match(markup, /data-layout="grow" data-whole="true"><section[^>]*><div class="c-card-body[^"]*"><div class="c-settings c-settings-fill"><div class="c-setting c-setting-wide"><span class="c-setting-label">Theme<\/span>/, "the tiles take the page's free height and are never cut");
  assert.equal(markup.match(/class="c-setting c-setting-wide"/g)?.length, 2, "theme and palette");
  assert.equal(markup.match(/class="c-setting"/g)?.length, 4, "accent, ambient motion, language and look");
  const theme = markup.match(/data-choice="theme".*?<\/div><\/span><\/div>/s)?.[0] ?? "";
  assert.match(theme, /^data-choice="theme" role="radiogroup"/);
  assert.equal(theme.match(/role="radio"/g)?.length, 3);
  assert.match(theme, /aria-checked="true"[^>]*data-value="dark"/, "the current theme is checked");
  assert.equal(theme.match(/class="c-choice-mini c-choice-preview" data-palette="iris" data-theme="light"/g)?.length, 2, "Light, and half of System");
  assert.equal(theme.match(/class="c-choice-mini c-choice-preview" data-palette="iris" data-theme="dark"/g)?.length, 2, "Dark, and half of System");
  assert.doesNotMatch(theme, /<svg(?![^>]*c-choice-tile-check)/, "the drawing is the option's picture: a tile carries no icon but its check");
  assert.match(markup, /data-choice="look"/);
  assert.match(markup, /data-action="look\.terminal"[^>]*role="option"/, "a look option carries its Action");
  assert.match(markup, /data-action="language\.ru"[^>]*role="option"/);
  const single = renderToStaticMarkup(createElement(Settings, { model: { ...settings, look: null } }));
  assert.doesNotMatch(single, /data-choice="look"/, "with one face switched on there is no look to choose");
  assert.equal(single.match(/class="c-setting"/g)?.length, 3);
});

test("settings: the accent well, its hex in mono, and a worded ghost Reset only while a picked colour overrides the palette", () => {
  const picked = renderToStaticMarkup(createElement(Settings, { model: settings }));
  assert.match(picked, /aria-label="Accent"[^>]*type="color"[^>]*value="#5747e0"|type="color"[^>]*value="#5747e0"/);
  assert.match(picked, /<span class="c-mono">#5747E0<\/span>/);
  const reset = picked.match(/<button[^>]*data-action="appearance\.accent\.reset"[^>]*>.*?<\/button>/s)?.[0] ?? "";
  assert.match(reset, /class="c-btn c-btn-ghost"/, "Reset takes the well's height in its FieldAction row");
  assert.match(picked, /<div class="c-field-action c-profile-accent" data-layout="field-action"><button[^>]*appearance\.accent\.reset.*?<\/button><span class="c-mono">#5747E0<\/span><input[^>]*type="color"/s, "Reset, the hex and the well are one FieldAction row, the well at the end edge where every control stands");
  assert.doesNotMatch(reset, /<svg|aria-disabled/, "no icon on a worded button, and never shown refused");
  const plain = renderToStaticMarkup(createElement(Settings, { model: { ...settings, appearance: { ...settings.appearance, accent: "#1a73e8" } } }));
  assert.doesNotMatch(plain, /appearance\.accent\.reset/, "nothing to reset, no Reset");
  assert.match(plain, /type="color"[^>]*value="#5747e0"|value="#5747e0"[^>]*type="color"/, "without a pick the well shows the iris");
  const winter = renderToStaticMarkup(createElement(Settings, { model: { ...settings, appearance: { ...settings.appearance, accent: "#1a73e8", palette: "winter" } } }));
  assert.match(winter, /type="color"[^>]*value="#0a6f86"|value="#0a6f86"[^>]*type="color"/, "without a pick the well shows the palette's own accent");
});

test("settings: the palettes stand open as tiles from the registry, each drawn in its own paint, the current one checked", () => {
  const markup = renderToStaticMarkup(createElement(Settings, { model: { ...settings, appearance: { ...settings.appearance, palette: "autumn" } } }));
  const tiles = markup.match(/data-choice="palette".*?<\/div><\/span><\/div>/s)?.[0] ?? "";
  const labels = [...tiles.matchAll(/class="c-choice-text">([^<]+)/g)].map((match) => match[1]);
  assert.deepEqual(labels, ["Iris", "Autumn", "Winter", "Spring", "Summer"]);
  assert.deepEqual([...tiles.matchAll(/class="c-choice-mini c-choice-preview" data-palette="(\w+)"/g)].map((match) => match[1]), ["iris", "autumn", "winter", "spring", "summer"], "each palette is drawn in its own ground, surface and accent, in the theme in use");
  assert.match(tiles, /aria-checked="true"[^>]*data-value="autumn"[^>]*tabindex="0"/, "the chosen tile is the group's one tab stop");
  assert.equal(tiles.match(/aria-checked="true"/g)?.length, 1);
  assert.equal(tiles.match(/tabindex="-1"/g)?.length, 4);
  assert.doesNotMatch(markup, /data-choice="palette"[^>]*>\s*<button[^>]*aria-haspopup/, "no list hides the palettes");
});

test("profile: sign-in methods share one track list with one action column", () => {
  const markup = renderToStaticMarkup(createElement(Profile, { model: profile }));
  assert.equal(markup.match(/class="c-tracklist"/g)?.length, 1);
  assert.match(markup, /aria-label="More for Email"/, "a row with two verbs or more holds them in one menu");
  assert.doesNotMatch(markup, /class="c-btn[^"]*"[^>]*data-action="accounts\.password\.change"|data-action="accounts\.password\.change"[^>]*class="c-btn/, "no verb of that row stands beside its menu as a button");
  assert.match(markup, /Telegram.*Not linked/, "a linkable method that is not linked has its own row");
});

test("profile: the password form is a side panel with its fields and Actions", () => {
  const form = { kind: "change" as const, email: "kai@example.test", setEmail: noop, currentPassword: "", setCurrentPassword: noop, password: "", setPassword: noop, confirmation: "", setConfirmation: noop, error: "The passwords differ.", busy: false, submit: spy("accounts.password.submit", "Change password"), cancel: spy("accounts.password.cancel", "Cancel") };
  const markup = renderToStaticMarkup(createElement(Profile, { model: { ...profile, loginAccounts: { ...profile.loginAccounts, form } } }));
  assert.match(markup, /<dialog[^>]*class="c-panel"/);
  assert.match(markup, /Current password/);
  assert.doesNotMatch(markup, /type="email"/, "a password change does not ask for the email");
  assert.match(markup, /role="alert"[^>]*>.*The passwords differ\./);
});

test("confirmation: the typed field is named by the model and its placeholder is the expected value", () => {
  const model: ConfirmationModel = { title: "Delete Survival?", description: "Deletes every backup.", destructive: true, confirm: spy("confirm", "Delete", { disabled: true }), cancel: spy("cancel", "Cancel"), releaseChoice: null, typedConfirmation: { label: "World ID", expected: world.id, value: "", set: noop } };
  const markup = renderToStaticMarkup(createElement(ConfirmationDialog, { model }));
  assert.match(markup, /<label[^>]*>World ID<\/label>/);
  assert.match(markup, new RegExp(`placeholder="${world.id}"`));
  assert.doesNotMatch(markup, /to confirm/, "no second line restates the field");
  assert.match(markup, /class="c-btn c-btn-danger"/);
});

test("connection fields: a fleet world cannot pick ZeroTier; a persistent one may pick any connection (ADR-0085)", () => {
  const settings = (connection: ConnectionFieldsModel): WorldSettingsModel => ({ game, world, stopped: true, connection, market: null, valid: true, save: spy("world.settings.save", "Save settings"), cancel: spy("sheet.close", "Cancel") });
  const onFleet = renderToStaticMarkup(createElement(WorldSettingsSheet, { model: settings(fleet) }));
  assert.match(onFleet, /The game port is public\.<\/strong><span aria-label="Set the game[^"]*" class="c-notice-more"/, "the details live in a tooltip, not on the line");
  // A refused option says why, as its tooltip (open item 3).
  assert.match(onFleet, /data-choice="connection">(?:(?!data-choice).)*aria-disabled="true" class="c-segment" data-tip="[^"]+"/s);
  assert.doesNotMatch(onFleet, /data-action="world\.connection\.private"/, "no way out the fleet world cannot take");
  const onPersistent = renderToStaticMarkup(createElement(WorldSettingsSheet, { model: settings(persistent) }));
  assert.doesNotMatch(onPersistent, /The game port is public/);
  assert.doesNotMatch(onPersistent, /aria-disabled="true" class="c-segment"/, "the persistent host offers every connection");
  const persistentPublic = renderToStaticMarkup(createElement(WorldSettingsSheet, { model: settings({ ...persistent, connectivity: "route53" }) }));
  assert.match(persistentPublic, /The game port is public\./, "a public world on the persistent host warns as a fleet one does");
  assert.match(persistentPublic, /data-action="world\.connection\.private"/, "the one line carries its way out: the private network");
});

test("hosting & connection: one field a setting on Choice, pricing with the host before the connection, in a side panel (open item 3)", () => {
  const chosen: string[] = [];
  const model: WorldSettingsModel = { game, world, stopped: true, connection: fleet, market: { value: "spot", set: (market) => chosen.push(market) }, valid: true, dirty: false, save: spy("world.settings.save", "Save settings", { disabled: true, hint: "Nothing has changed." }), cancel: spy("sheet.close", "Cancel") };
  const markup = renderToStaticMarkup(createElement(WorldSettingsSheet, { model }));
  assert.match(markup, /^<dialog[^>]*class="c-panel c-tinted c-tinted-teal"/, "a form that changes a world is a side panel, in its game's tint");
  assert.equal(markup.match(/class="c-field"/g)?.length, 3, "hosting, pricing and connection, one field each");
  assert.doesNotMatch(markup, /<label class="c-field-label"/, "a Choice names itself; its caption is no label of one input");
  assert.match(markup, /data-choice="hosting".*data-choice="market".*data-choice="connection"/s, "pricing sits with the host, before the connection");
  assert.doesNotMatch(markup, /c-radios/, "the radio cards are gone");
  assert.doesNotMatch(markup, /data-cancel=""/, "nothing to discard: no Cancel; the close button is the way out");
  assert.match(markup, /data-action="sheet\.close"/, "the close button carries the cancel");
  model.market?.set("on-demand");
  assert.deepEqual(chosen, ["on-demand"]);
  const dirty = renderToStaticMarkup(createElement(WorldSettingsSheet, { model: { ...model, dirty: true } }));
  assert.match(dirty, /data-cancel=""/, "with something to discard, Cancel shows");
});

test("create world: with no ready preset the preset row points to Releases", () => {
  const unbuilt = { ...game, presets: [aPreset({ releases: [], buildStatus: "unbuilt" })] };
  const model: CreateWorldModel = { game: unbuilt, presets: unbuilt.presets, presetId: "industrial", setPresetId: noop, preset: null, name: "", setName: noop, release: "", setRelease: noop, connection: persistent, valid: false, submit: spy("world.create", "Create world", { disabled: true }), cancel: spy("sheet.close", "Cancel") };
  const markup = renderToStaticMarkup(createElement(CreateWorldSheet, { model }));
  assert.match(markup, /No ready preset/);
  assert.match(markup, /href="#\/releases\/minecraft"/);
});

test("game settings: Restore defaults leads the footer, the switch carries its Action", () => {
  const model: GameSettingsModel = { game, world, running: false, fields: [{ id: "pvp", label: "PvP", kind: "toggle", checked: false, toggle: spy("game-settings.pvp", "PvP") }], save: spy("game-settings.save", "Save settings"), restoreDefaults: spy("game-settings.defaults", "Restore defaults"), cancel: spy("sheet.close", "Cancel") };
  const markup = renderToStaticMarkup(createElement(GameSettingsSheet, { model }));
  assert.match(markup, /class="c-dialog-start"><button class="c-btn c-btn-ghost"[^>]*data-action="game-settings\.defaults"/);
  assert.match(markup, /data-action="game-settings\.pvp"[^>]*role="switch"/);
  assert.doesNotMatch(markup, /apply from its next start/, "the line shows only while the world runs");
});

test("game settings: a running world gets the one line about its next start", () => {
  const model: GameSettingsModel = { game, world, running: true, fields: [], save: spy("game-settings.save", "Save settings"), restoreDefaults: spy("game-settings.defaults", "Restore defaults"), cancel: spy("sheet.close", "Cancel") };
  assert.match(renderToStaticMarkup(createElement(GameSettingsSheet, { model })), /<p class="c-line">Saved settings apply from its next start\.<\/p>/);
});

test("confirmation: a release choice is a Select with the latest marked, and a blank value asks for one", () => {
  const base: ConfirmationModel = { title: "Start a new wipe?", description: "", destructive: false, confirm: spy("confirm", "Start new wipe"), cancel: spy("cancel", "Cancel"), releaseChoice: { label: "Release for the new wipe", value: "1.2", options: [{ version: "1.2", latest: true }, { version: "1.1", latest: false }], set: noop }, typedConfirmation: null };
  const chosen = renderToStaticMarkup(createElement(ConfirmationDialog, { model: base }));
  assert.match(chosen, /<option value="1\.2"[^>]*>1\.2 · latest<\/option>/);
  assert.match(chosen, /class="c-btn c-btn-primary"/);
  assert.doesNotMatch(chosen, /<p class="c-line">/, "no empty description line");
  const blank = renderToStaticMarkup(createElement(ConfirmationDialog, { model: { ...base, releaseChoice: { ...base.releaseChoice!, value: "" } } }));
  assert.match(blank, /<option disabled="" value=""[^>]*>Choose a release<\/option>/);
});

test("invitation: direct lists players with a checkbox, marks the unreachable, and keeps history with its refresh", () => {
  const model: InvitationModel = {
    game, world, audience: "direct", setAudience: noop, query: "", setQuery: noop,
    recipients: { status: "ready", value: [
      { id: "r1", displayName: "Riley", ready: true, delivery: "Telegram", selected: true, toggle: noop },
      { id: "r2", displayName: "Taylor", ready: false, delivery: "No Telegram chat", selected: false, toggle: noop },
    ] },
    reachable: 1, selectedCount: 1,
    clearSelection: spy("invitation.clear", "Clear selection"),
    history: { status: "ready", value: [{ id: "h1", status: { kind: "ok", label: "Delivered" }, audience: "Everyone", detail: "2/2 delivered", createdAt: "2026-11-20T10:00:00Z" }] },
    refreshHistory: spy("invitation.history.refresh", "Refresh"),
    send: spy("invitation.send", "Send invitation"),
    close: spy("sheet.close", "Cancel"),
  };
  const markup = renderToStaticMarkup(createElement(InvitationSheet, { model }));
  assert.match(markup, /aria-checked="true"[^>]*role="radio"[^>]*><span>Direct/);
  assert.equal(markup.match(/type="checkbox"/g)?.length, 2);
  assert.match(markup, /disabled=""[^>]*type="checkbox"|type="checkbox"[^>]*disabled=""/, "an unreachable player cannot be picked");
  assert.match(markup, /aria-label="No reachable channel · No Telegram chat"/);
  assert.match(markup, /1 of 1/);
  assert.match(markup, /2\/2 delivered/);
  for (const id of ["invitation.clear", "invitation.history.refresh", "invitation.send"]) assert.match(markup, new RegExp(`data-action="${id.replaceAll(".", "\\.")}"`));
  const broadcast = renderToStaticMarkup(createElement(InvitationSheet, { model: { ...model, audience: "broadcast" } }));
  assert.doesNotMatch(broadcast, /type="checkbox"/, "broadcast has no player list");
});

const listField = (options: Extract<PresetFieldModel, { kind: "select" }>["options"], value = "") => ({ kind: "select" as const, path: "version", label: "Minecraft version", options, value, set: noop });
const loaderField: PresetFieldModel = {
  kind: "select", path: "loader.type", label: "Loader", value: "", set: noop,
  options: { status: "ready", value: [{ value: "", label: "Vanilla" }, { value: "fabric", label: "Fabric" }, { value: "forge", label: "Forge" }] },
};

test("create preset: a side panel with the name, the id and each field of the schema, each labelled", () => {
  const model: CreatePresetModel = {
    game, name: "Vanilla", setName: noop, id: "vanilla", setId: noop, idInvalid: false, dirty: true,
    fields: [listField({ status: "ready", value: [{ value: "1.21.4", label: "1.21.4 · latest" }, { value: "1.21.3", label: "1.21.3" }] }, "1.21.4"), loaderField],
    submit: spy("preset.create", "Create preset"), cancel: spy("sheet.close", "Cancel"),
  };
  const markup = renderToStaticMarkup(createElement(CreatePresetSheet, { model }));
  assert.equal(markup.match(/class="c-field"/g)?.length, 4, "one field each for the name, the id, the version and the loader");
  assert.match(markup, /<label class="c-field-label" for="[^"]+">Minecraft version<\/label>/);
  assert.match(markup, /<option value="1\.21\.4"[^>]*>1\.21\.4 · latest<\/option>/);
  assert.match(markup, />Loader<\/label>[^]*<option value=""[^>]*>Vanilla<\/option>[^]*>Fabric<\/option>[^]*>Forge<\/option>/, "the choice offers its none first");
  assert.match(markup, /value="vanilla"/);
  assert.match(markup, /data-action="preset\.create"/);
  const taken = renderToStaticMarkup(createElement(CreatePresetSheet, { model: { ...model, idInvalid: true } }));
  assert.match(taken, /aria-invalid="true"/, "a taken or malformed id is marked on its field");
});

test("create preset: a list row waits, and offers Try again when its list fails", () => {
  const base = {
    game, name: "", setName: noop, id: "", setId: noop, idInvalid: false, dirty: false,
    submit: spy("preset.create", "Create preset", { disabled: true, hint: "Enter a name." }), cancel: spy("sheet.close", "Cancel"),
  };
  const loading = renderToStaticMarkup(createElement(CreatePresetSheet, { model: { ...base, fields: [listField({ status: "loading" })] } }));
  assert.match(loading, /<select[^>]*aria-busy="true"[^>]*disabled=""/);
  const failed = renderToStaticMarkup(createElement(CreatePresetSheet, { model: { ...base, fields: [listField({ status: "error", error: "The list of versions is not available.", kind: "unavailable", retry: spy("preset.versions.retry", "Try again") })] } }));
  assert.match(failed, /data-layout="field-action"[^]*>Unavailable<\/option>[^]*data-action="preset\.versions\.retry"/, "one word in the field, Try again beside it");
  assert.match(failed, /The list of versions is not available\./, "the reason is Try again's tooltip");
});

test("settings: Ambient motion is a switch, as every on-or-off of the console, and shows the account's choice", () => {
  const part = (ambient: boolean) => renderToStaticMarkup(createElement(Settings, { model: { ...settings, appearance: { ...settings.appearance, ambient } } })).match(/<input[^>]*data-action="appearance\.ambient"[^>]*>/)?.[0] ?? "";
  assert.match(part(true), /aria-label="Ambient motion"[^>]*role="switch"[^>]*checked=""/);
  assert.match(part(false), /role="switch"/);
  assert.doesNotMatch(part(false), /checked=""/);
});

const features: FeaturesModel = {
  state: "ready", error: "", kind: null, retry: null, saveStatus: "",
  capabilities: [{ id: "backups", off: false }, { id: "worldLog", off: true }],
  changes: [{ id: "c1", at: "2026-12-16T09:20:00.000Z", identityId: "i1", displayName: null, turnedOff: ["worldLog"], turnedOn: ["backups"] }],
  toggle: (id, label) => spy(`features.${id}`, label),
  reading: null,
  open: (id, label, hint) => spy(`features.open.${id}`, label, { hint }),
  close: spy("features.close", "Close"),
};

test("settings: the sections are a list column without a filter; Features shows only to its holder", () => {
  const plain = renderToStaticMarkup(createElement(Settings, { model: settings }));
  assert.match(plain, /href="#\/settings\/appearance"[^>]*>/);
  assert.doesNotMatch(plain, /#\/settings\/features/, "without flags.manage there is no Features section");
  assert.doesNotMatch(plain, /c-lcol-head|type="search"/, "two sections need no filter");
  const owner = renderToStaticMarkup(createElement(Settings, { model: { ...settings, features } }));
  assert.match(owner, /href="#\/settings\/features"/);
  assert.match(owner, /aria-current="true"[^>]*href="#\/settings\/appearance"|href="#\/settings\/appearance"[^>]*aria-current="true"/);
});

test("settings: Features is one switch a capability, on when the flags leave it on, and the changes name who made them", () => {
  const markup = renderToStaticMarkup(createElement(Settings, { model: { ...settings, section: "features", features } }));
  assert.match(markup, /<h1[^>]*>Features/);
  const on = markup.match(/<input[^>]*data-action="features\.backups"[^>]*>/)?.[0] ?? "";
  const off = markup.match(/<input[^>]*data-action="features\.worldLog"[^>]*>/)?.[0] ?? "";
  assert.match(on, /checked=""/, "a capability the flags leave on is checked");
  assert.doesNotMatch(off, /checked=""/);
  assert.match(on, /aria-label="Backups"/);
  assert.doesNotMatch(markup, /data-choice="theme"/, "one section at a time");
  assert.match(markup, /<h1[^>]*>Features<span class="c-count">2<\/span><\/h1>.*?data-status="off"[^>]*>.*?1 off/s, "the header counts the features and says how many are off");
  assert.equal(markup.match(/data-layout="grow"/g)?.length, 1);
  assert.match(markup, /data-layout="grow"><section aria-label="Features"/, "one list takes the page's height");
  assert.doesNotMatch(markup, /<h2/, "no card title repeats the page's");
  assert.match(markup, /class="c-feature-changed"><span data-cut="Deleted person">Deleted person<\/span><time/, "a row says who switched it last and when; a deleted person's change keeps its row without a name");
  assert.equal(markup.match(/class="c-feature-changed"/g)?.length, 2, "both capabilities were in the change");
  assert.match(markup, /data-action="features\.changes"[^>]*>.*?Recent changes/s, "the log opens from the header");
  assert.doesNotMatch(markup, /Off: World log/, "the log is closed until asked for");
});

test("settings: a Features load that failed offers Try again in place of the switches", () => {
  const failed = renderToStaticMarkup(createElement(Settings, { model: { ...settings, section: "features", features: { ...features, state: "error", error: "boom", kind: "failed", retry: spy("features.retry", "Try again"), capabilities: [] } } }));
  assert.match(failed, /data-action="features\.retry"/);
  assert.doesNotMatch(failed, /data-action="features\.backups"/);
});

test("settings: a feature's name opens its drawer, its tooltip says what it does, and the drawer says what Off takes away", () => {
  const list = renderToStaticMarkup(createElement(Settings, { model: { ...settings, section: "features", features } }));
  const opener = list.match(/<button[^>]*data-action="features\.open\.backups"[^>]*>/)?.[0] ?? "";
  assert.match(opener, /data-tip="A world&#x27;s Backups tab: its backups, and a restore from one\."/);
  const open = renderToStaticMarkup(createElement(Settings, { model: { ...settings, section: "features", features: { ...features, reading: "worldLog" } } }));
  assert.match(open, /data-action="features\.close"/);
  assert.match(open, /Worlds have no Log tab\./);
  assert.match(open, /data-action="features\.worldLog"[^>]*>.*?Switch on/s, "an Off feature's drawer offers Switch on");
});
