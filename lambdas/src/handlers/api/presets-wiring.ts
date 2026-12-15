import { awsPanelPresets, awsPresetDeletion } from "../../control-plane/s3-panel-presets.ts";
import { steamWorkshopCollections } from "../../control-plane/steam-workshop-port.ts";
import { deployedVersionDocuments } from "./game-versions-wiring.ts";
import { presetsFeature } from "./presets.ts";

// Console presets as deployed: S3 and the catalog workflow, the version lists
// the version route serves, and the mod sources that have collections.
export const deployedPresets = presetsFeature(awsPanelPresets(), deployedVersionDocuments, awsPresetDeletion(), { "steam-workshop": steamWorkshopCollections() });
