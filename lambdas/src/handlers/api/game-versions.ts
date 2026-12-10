import { findGameModule } from "../../control-plane/game-modules.ts";
import { gameVersions, type VersionDocuments } from "../../control-plane/game-versions.ts";
import { errorResponse, response, type Response } from "./http.ts";

// The versions a game's preset may name (ADR-0116), from the list its module
// declares: the console's preset form offers these.
export function gameVersionsFeature(documents: VersionDocuments) {
  return {
    async listGameVersions(gameId: string): Promise<Response> {
      const module = findGameModule(gameId);
      if (module === undefined) return errorResponse(404, "not_found");
      if (module.versionList === null) return errorResponse(404, "game_has_no_version_list");
      try {
        const versions = await gameVersions(module.versionList, documents);
        return response(200, { gameId, latest: versions[0]?.id ?? null, versions });
      } catch {
        return errorResponse(502, "version_list_unavailable");
      }
    },
  };
}
