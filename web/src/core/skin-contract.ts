import type { ComponentType, ReactNode } from "react";

import type { SnackbarQueue } from "../components/ui/Snackbar";
import type { TipLook } from "../components/ui/TipLayer";
import type { AccessModel, BootModel, ConfirmationModel, CreatePresetModel, ModChangesModel, CreateWorldModel, GameSettingsModel, InvitationModel, ProfileModel, ReleasesModel, SettingsModel, ScopeModel, ShellModel, WorldModel, RootHomeModel, WorldsModel, WorldSettingsModel } from "./models";

/**
 * The contract between the bones and a face; the bones own it, so core never imports a skin.
 *
 * A skin is every face the console can wear, as one set of views. The bones
 * build the models and choose the page; the skin draws them. Two rules bind
 * a skin, and the contract test checks both: every action in a model reaches
 * the screen as a control carrying `data-action` with the action's id, and no
 * view reaches past its model into the API.
 */
export type Skin = Readonly<{
  id: SkinId;
  name: string;
  /** The frame: bars, navigation, the page slot, and the mounts for dialogs. */
  Shell: ComponentType<{ model: ShellModel; children: ReactNode }>;
  Boot: ComponentType<{ model: BootModel }>;
  Worlds: ComponentType<{ model: WorldsModel }>;
  RootHome: ComponentType<{ model: RootHomeModel }>;
  /** A world, with its own console and its host's metrics as tabs (ADR-0062). */
  World: ComponentType<{ model: WorldModel }>;
  Releases: ComponentType<{ model: ReleasesModel }>;
  Access: ComponentType<{ model: AccessModel }>;
  Profile: ComponentType<{ model: ProfileModel }>;
  /** Appearance for everyone, the feature switches for the owner (ADR-0127). */
  Settings: ComponentType<{ model: SettingsModel }>;
  ScopeDialog: ComponentType<{ model: ScopeModel }>;
  ConfirmationDialog: ComponentType<{ model: ConfirmationModel | null }>;
  CreateWorldSheet: ComponentType<{ model: CreateWorldModel }>;
  /** A preset made in the console (ADR-0116). */
  CreatePresetSheet: ComponentType<{ model: CreatePresetModel }>;
  /** What changed in the collection a preset follows (ADR-0118 section 7). */
  ModChangesSheet: ComponentType<{ model: ModChangesModel }>;
  WorldSettingsSheet: ComponentType<{ model: WorldSettingsModel }>;
  GameSettingsSheet: ComponentType<{ model: GameSettingsModel }>;
  InvitationSheet: ComponentType<{ model: InvitationModel }>;
  /** The shell draws the one Refresh (`ShellModel.refreshAction`); a page draws its own `refresh` only as a retry. */
  shellRefresh?: boolean;
  /** A skin that draws the notification queue itself; the default host is drawn when absent. */
  renderSnackbar?: (queue: SnackbarQueue) => ReactNode;
  /** How the one tooltip layer draws on this face; the shared look when absent. */
  tips?: TipLook;
}>;

export type SkinId = "console" | "terminal";
