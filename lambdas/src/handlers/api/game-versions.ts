import { findGameModule } from "../../control-plane/game-modules.ts";
import { listVersions, VersionQueryError, type VersionDocuments } from "../../control-plane/game-versions.ts";
import { errorResponse, parseJsonText, response, type Response } from "./http.ts";

// The versions a field of a game's preset may name (ADR-0116), from the list
// its schema declares: the console's preset form offers these. `field` is the
// field's path, `version` by default; `values` the fields its list needs.
export function gameVersionsFeature(documents: VersionDocuments) {
  return {
    async listGameVersions(gameId: string, query: Readonly<Record<string, string | undefined>> | undefined): Promise<Response> {
      const module = findGameModule(gameId);
      if (module === undefined) return errorResponse(404, "not_found");
      const field = query?.field ?? "version";
      const list = module.presetForm !== null && Object.hasOwn(module.presetForm.lists, field) ? module.presetForm.lists[field] : undefined;
      if (list === undefined) return errorResponse(404, "game_has_no_version_list");
      const values = queryValues(query?.values);
      if (values === null) return errorResponse(400, "invalid_version_query");
      try {
        const versions = await listVersions(list, values, documents);
        return response(200, { gameId, field, latest: versions[0]?.id ?? null, versions });
      } catch (error) {
        if (error instanceof VersionQueryError) return errorResponse(400, "invalid_version_query");
        return errorResponse(502, "version_list_unavailable");
      }
    },
  };
}

// The values arrive as one JSON object of strings, by field path.
function queryValues(text: string | undefined): Readonly<Record<string, string>> | null {
  if (text === undefined || text === "") return {};
  try {
    const value = parseJsonText(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return Object.values(value).every((item) => typeof item === "string") ? value as Record<string, string> : null;
  } catch {
    return null;
  }
}
