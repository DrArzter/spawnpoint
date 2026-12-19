// The states the gate opens: every dialog, side panel, drawer, tooltip and
// toast the console can show. A step is one of:
//   { action: id }        press the control for this Action: the visible one,
//                         else open the menu that holds it and press it there
//   { action: id, disabled: true }  the same, among the controls that are off
//   { click: selector }   press the first visible match
//   { focus: selector }   focus the first visible match (a tooltip shows)
//   { key: "?" }          press a key on the page
// A selector that names words is a function of `m`, the catalogue of the job's locale: `m(id, params)` is a message
// and `m.prefix(id)` its words before the first placeholder, so a state opens in every language the gate runs.
// `onTop: ["tip", "toast"]` names the floating layers that must show above the
// dialog the state opened: the gate hit-tests each layer's centre and fails
// when anything else is topmost (a layer in the page, under a modal).
// `phoneOnly` names the skins whose control shows only under 960px, so the
// gate does not expect it at 1440.
// Row and page menus need no entry: the gate opens every menu on every page.
// test/ui-audit-states.test.ts holds every surface in the skins to an entry here.

export const WORLD = "/?demo&latency=0#/worlds/minecraft/minecraft-survival-12345678";

// Saving a changed game setting queues a snackbar and closes the drawer.
const SNACK = [{ action: "world.game-settings" }, { click: "dialog[open] [data-action='game-settings.pvp']" }, { click: "dialog[open] [data-action='game-settings.save']" }];

export const STATES = [
  // The console top bar names every game at desktop widths; its scope dialog is the phone's.
  { name: "scope", route: "/?demo&latency=0#/worlds/minecraft", steps: [{ action: "scope.show" }], phoneOnly: ["console"] },
  { name: "create-world", route: "/?demo&latency=0#/worlds/minecraft", steps: [{ action: "world.create" }] },
  // A preset made in the console (ADR-0116): its name, the id taken from it and a version from the game's list.
  { name: "create-preset", route: "/?demo&latency=0#/releases/minecraft", steps: [{ action: "preset.form" }] },
  // A Zomboid preset follows a Workshop collection (ADR-0118 section 7): the panel lists every item the link names.
  { name: "create-preset-collection", route: "/?demo&latency=0#/releases/zomboid", steps: [{ action: "preset.form" }, { type: { into: "dialog[open] input[placeholder]", text: "3100000001", enter: true } }] },
  // What changed in that collection since the preset's revision took its snapshot.
  { name: "mod-changes", route: "/?demo&latency=0#/releases/zomboid", steps: [{ action: "preset.mods" }] },
  { name: "create-preset-unavailable", route: "/?demo&latency=0&failure=unavailable.versions#/releases/minecraft", steps: [{ action: "preset.form" }] },
  { name: "world-settings", route: WORLD, steps: [{ action: "world.settings" }] },
  { name: "game-settings", route: WORLD, steps: [{ action: "world.game-settings" }] },
  { name: "invite", route: WORLD, steps: [{ action: "world.invite" }] },
  { name: "stop", route: WORLD, steps: [{ action: "session.stop" }] },
  { name: "archive", route: "/?demo&latency=0#/worlds/minecraft", steps: [{ action: "world.archive" }] },
  // A persistent host no world is placed on: the notice offers its deletion, and the dialog asks for its name and the snapshot (ADR-0100).
  { name: "delete-host", route: "/?demo&latency=0&fixture=fleet#/worlds/minecraft", steps: [{ action: "host.delete" }] },
  // A world's config file opens in a panel (the console) or a drawer (the terminal), with its text, Reset, Save and the line under it.
  { name: "config-file", route: `${WORLD}/config`, steps: [{ action: "config.open.config/claims.toml" }] },
  // The Owner's assistant opens over any page: its conversations, the open one and the message box (ADR-0096).
  { name: "assistant", route: WORLD, steps: [{ action: "assistant.show" }] },
  // The notification inbox opens over any page: what was new, then the rest (ADR-0113).
  { name: "inbox", route: WORLD, steps: [{ action: "inbox.show" }] },
  // An alarm notification opens its drawer: what it means, what to do, where to look.
  { name: "alarm", route: WORLD, steps: [{ action: "inbox.show" }, { click: "dialog[open] [data-action^='inbox.open.'][data-action$='#e1']" }] },
  { name: "wipe", route: `${WORLD}/wipes`, steps: [{ action: "world.wipe" }] },
  { name: "restore", route: `${WORLD}/backups`, steps: [{ action: "backup.restore" }] },
  { name: "promote", route: "/?demo&latency=0#/worlds/minecraft/minecraft-creative-5e1c9a07", steps: [{ action: "world.promote" }] },
  // A start's toast wraps to two lines; its icon and buttons stay on the first line's centre.
  { name: "toast-wrapped-terminal", route: "/?demo&latency=0#/worlds/minecraft/minecraft-sandbox-8d41f0b6", steps: [{ action: "session.start" }, { click: "dialog[open] [data-action='confirm']" }], skins: ["terminal"] },
  { name: "promote-unstarted", route: "/?demo&latency=0#/worlds/minecraft/minecraft-sandbox-8d41f0b6", steps: [{ action: "world.promote" }] },
  { name: "linked-accounts", route: "/?demo&latency=0#/access/users", steps: [{ action: "access.linked" }] },
  { name: "delete-user", route: "/?demo&latency=0#/access/users", steps: [{ action: "access.delete" }] },
  { name: "role", route: "/?demo&latency=0#/access/roles", steps: [{ action: "access.role.read" }] },
  { name: "role-create", route: "/?demo&latency=0#/access/roles", steps: [{ action: "access.role.create" }] },
  { name: "role-edit", route: "/?demo&latency=0#/access/roles", steps: [{ action: "access.role.read" }, { action: "access.role.edit" }] },
  // Guest is the demo's one custom role nobody holds: the only one Delete reaches.
  { name: "delete-role", route: "/?demo&latency=0#/access/roles", steps: [{ click: (m) => `button[aria-label='${m("access.roleNamePermissions", { roleName: "Guest" })}']` }, { action: "access.role.delete" }], skins: ["console"] },
  { name: "delete-role-terminal", route: "/?demo&latency=0#/access/roles", steps: [{ click: (m) => `button[aria-label='${m("common.actionsMemberName", { memberName: "Guest" })}']` }, { click: "[role=menuitem][data-action='access.role.delete']" }], skins: ["terminal"] },
  // The terminal draws the password form in the page, not on a surface.
  { name: "password", route: "/?demo&latency=0#/profile", steps: [{ action: "accounts.password.change" }], skins: ["console"] },
  // A pick-one list open: the language list (Choice). The palettes and themes stand open as tiles on the page.
  { name: "choice-language", route: "/?demo&latency=0#/settings/appearance", steps: [{ click: "[data-choice='language'] [aria-haspopup=listbox]" }], skins: ["console"] },
  // A feature's drawer on Settings: what it does and what Off takes away (ADR-0127).
  { name: "feature", route: "/?demo&latency=0#/settings/features", steps: [{ action: "features.open.backups" }], skins: ["console"] },
  // The log of the feature switches, opened from the page header.
  { name: "feature-changes", route: "/?demo&latency=0#/settings/features", steps: [{ action: "features.changes" }], skins: ["console"] },
  { name: "shortcuts", route: "/?demo&latency=0#/worlds/minecraft", steps: [{ key: "?" }], skins: ["console"] },
  { name: "tooltip", route: WORLD, steps: [{ focus: "[data-tip]" }], skins: ["console"] },
  // A mod's source is a mark with its name in the tooltip. The mods sit below the fold: the second focus lands after the scroll that closed the first tip.
  { name: "mod-source", route: `${WORLD}/releases`, steps: [{ focus: (m) => `table[aria-label='${m("releases.mods")}'] [data-tip]` }, { focus: (m) => `table[aria-label='${m("releases.mods")}'] [data-tip]` }], skins: ["console"] },
  { name: "mod-source-terminal", route: `${WORLD}/releases`, steps: [{ focus: (m) => `table[aria-label^='${m.prefix("world.modsWorldNameReleaseRelease")}'] .t-indicator` }], skins: ["terminal"] },
  { name: "toast", route: "/?demo&latency=0#/releases/minecraft", steps: [{ action: "world.create", disabled: true }], skins: ["console"] },
  // Layers over a modal. The console raises its toast from the dialog's own
// disabled button, or from the page behind it. The terminal's snackbar comes
// from a saved setting, so the dialog opens after it: the host must come
// forward again. View distance sits below the fold on a phone: the second
// focus lands after the scroll that closed the first tip. The terminal draws no tip inside a modal, only in a drawer.
  { name: "layers-drawer", route: WORLD, steps: [{ action: "world.game-settings" }, { click: "dialog[open] [aria-disabled=true][data-action]" }, { focus: "dialog[open] .c-field-hint[data-tip^='In chunks']" }, { focus: "dialog[open] .c-field-hint[data-tip^='In chunks']" }], skins: ["console"], onTop: ["toast", "tip"] },
  { name: "layers-dialog", route: "/?demo&latency=0#/worlds/minecraft", steps: [{ action: "world.archive" }, { click: "[data-action='worlds.bulk'][aria-disabled=true]" }, { focus: "dialog[open] [data-tip]" }], skins: ["console"], onTop: ["toast", "tip"] },
  { name: "layers-drawer-terminal", route: WORLD, steps: [...SNACK, { action: "world.game-settings" }, { focus: "dialog[open] .tip-anchor" }], skins: ["terminal"], onTop: ["toast", "tip"] },
  { name: "layers-dialog-terminal", route: WORLD, steps: [...SNACK, { action: "session.stop" }], skins: ["terminal"], onTop: ["toast"] },
];

// Every surface the skins draw, by file and by the function that draws it,
// and the states that open it. web/test/ui-audit-states.test.ts reads the
// skins' sources: each Dialog, SidePanel, Modal and Drawer must sit in a
// function listed here, with at least as many states as it draws surfaces.
export const SURFACES = {
  console: {
    "Shell.tsx": { Shell: ["shortcuts"] },
    "ConfigSheet.tsx": { ConfigFileSheet: ["config-file"] },
    "AssistantPanel.tsx": { AssistantPanel: ["assistant"] },
    "InboxPanel.tsx": { InboxPanel: ["inbox"] },
    "AlarmPanel.tsx": { AlarmPanel: ["alarm"] },
    "Access.tsx": { LinkedAccountsPanel: ["linked-accounts"], RolesPane: ["role"], RoleEditorPanel: ["role-create", "role-edit"] },
    "Scope.tsx": { ScopeDialog: ["scope"] },
    "Profile.tsx": { PasswordPanel: ["password"] },
    "Settings.tsx": { FeaturePanel: ["feature"], ChangesPanel: ["feature-changes"] },
    "Dialogs.tsx": {
      ConfirmationDialog: ["stop", "archive", "wipe", "restore", "promote", "promote-unstarted", "delete-user", "delete-role"],
      CreateWorldSheet: ["create-world"],
      CreatePresetSheet: ["create-preset", "create-preset-collection", "create-preset-unavailable"],
      ModChangesSheet: ["mod-changes"],
      WorldSettingsSheet: ["world-settings"],
      GameSettingsSheet: ["game-settings"],
      InvitationSheet: ["invite"],
    },
  },
  terminal: {
    "Config.tsx": { Editor: ["config-file"] },
    "Assistant.tsx": { AssistantDrawer: ["assistant"] },
    "Access.tsx": { Users: ["linked-accounts"], Roles: ["role"], RoleEditor: ["role-create", "role-edit"] },
    "Dialogs.tsx": {
      ScopeDialog: ["scope"],
      ConfirmationDialog: ["stop", "archive", "wipe", "restore", "promote", "promote-unstarted", "delete-user", "delete-role-terminal"],
      CreateWorldSheet: ["create-world"],
      CreatePresetSheet: ["create-preset", "create-preset-collection", "create-preset-unavailable"],
      ModChangesSheet: ["mod-changes"],
      WorldSettingsSheet: ["world-settings"],
      GameSettingsSheet: ["game-settings"],
      InvitationSheet: ["invite"],
    },
  },
};
