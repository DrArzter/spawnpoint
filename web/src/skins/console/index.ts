import type { Skin } from "../skin";
import { RootHome } from "./RootHome";
import { Access } from "./Access";
import { Boot } from "./Boot";
import { ConfirmationDialog, CreatePresetSheet, ModChangesSheet, CreateWorldSheet, GameSettingsSheet, InvitationSheet, WorldSettingsSheet } from "./Dialogs";
import { Profile } from "./Profile";
import { Settings } from "./Settings";
import { Releases } from "./Releases";
import { ScopeDialog } from "./Scope";
import { Shell } from "./Shell";
import { World } from "./World";
import { Worlds } from "./Worlds";
import { t } from "../../i18n";

// The console face (C+A, ADR-0072): an AWS-console grammar on a content grid,
// without its brand. Every view and primitive is the face's own (ui/, styles/).
export const consoleSkin: Skin = {
  id: "console",
  name: t("shell.cloudConsole"),
  Shell,
  Boot,
  Worlds,
  RootHome,
  World,
  Releases,
  Access,
  Profile,
  Settings,
  ScopeDialog,
  ConfirmationDialog,
  CreateWorldSheet,
  CreatePresetSheet,
  ModChangesSheet,
  WorldSettingsSheet,
  GameSettingsSheet,
  InvitationSheet,
  shellRefresh: true,
  // The shell's flashbar draws the queue (useSnackbarQueue), so the default host is not drawn.
  renderSnackbar: () => null,
  tips: { className: "c-tip c-popover" },
};
