# Tests only: the schema 2 twin of a schema 1 manifest (ADR-0116), the same
# files and spec in the envelope. Run with -L server/scripts.
include "release-manifest";
{schema_version: 2, game: manifest_game("minecraft"), preset: manifest_preset, release, created_at, created_by, changelog,
 source: manifest_source,
 server: ({files: server_files} + (if (world_data_paths | length) > 0 then {world_data: world_data_paths} else {} end))}
+ (if (client_files | length) > 0 then {client: {files: client_files}} else {} end)
+ {spec: (manifest_spec | if has("addons") then .addons |= map(del(.source)) else . end)}
