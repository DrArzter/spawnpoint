# The normalized view every reader must give of a manifest; the shell and the
# TypeScript reader tests compare it with <name>.view.json. Every reader that
# has a TypeScript twin is here, so each one runs on every fixture
# (lambdas/test/release-manifest.test.ts checks that list).
include "release-manifest";
{
  game: manifest_game("minecraft"),
  preset: manifest_preset,
  source: manifest_source,
  server_files: server_files,
  world_data: world_data_paths,
  client_files: client_files,
  spec: manifest_spec,
  server_files_in: {mods: server_files_in("mods"), overrides: server_files_in("overrides")},
  gate: manifest_gate("minecraft")
}
