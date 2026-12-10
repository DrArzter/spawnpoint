import { awsPanelPresets, awsPresetDeletion } from "../../control-plane/s3-panel-presets.ts";
import { deployedVersionDocuments } from "./game-versions-wiring.ts";
import { presetsFeature } from "./presets.ts";

// Console presets as deployed: S3 and the catalog workflow, and the version
// lists the version route serves.
export const deployedPresets = presetsFeature(awsPanelPresets(), deployedVersionDocuments, awsPresetDeletion());
