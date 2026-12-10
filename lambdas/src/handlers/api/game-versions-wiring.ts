import { versionDocumentStore } from "../../control-plane/version-document-store.ts";
import { gameVersionsFeature } from "./game-versions.ts";

// The version lists as deployed: fetched over HTTPS and kept for an hour.
// The preset feature checks a version against the same copy.
export const deployedVersionDocuments = versionDocumentStore();
export const deployedGameVersions = gameVersionsFeature(deployedVersionDocuments);
