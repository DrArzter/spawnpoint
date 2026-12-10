import { versionDocumentStore } from "../../control-plane/version-document-store.ts";
import { gameVersionsFeature } from "./game-versions.ts";

// The version lists as deployed: fetched over HTTPS and kept for an hour.
export const deployedGameVersions = gameVersionsFeature(versionDocumentStore());
