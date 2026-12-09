# The release manifest reader (ADR-0116). Every script that reads a release
# manifest asks these definitions instead of its fields, so schema 1 (Minecraft
# words) and schema 2 (an envelope and the game's own spec) read the same.
# The input of each definition is the manifest. Load it with
#   jq -L <server/scripts> 'include "release-manifest"; <filter>'
# or through release_manifest_jq in _release-manifest.sh.

def manifest_v2: .schema_version == 2;

# Schema 1 manifests written before a release named its game have none; the
# caller passes the legacy game (_legacy-game.sh) for those.
def manifest_game($legacy): .game // $legacy;

def manifest_preset: if manifest_v2 then .preset else .source_profile.id end;

# Where the preset came from: {kind, origin, revision}, or null for a release
# cut by hand.
def manifest_source:
  if manifest_v2 then .source
  elif (.source_profile | type) == "object" then
    {kind: "github-snapshot", origin: .source_profile.repository, revision: .source_profile.commit}
  else null end;

# Every file the host installs: [{path, sha256, bytes}], the path's first part
# being the root it goes to (mods/, overrides/).
def server_files:
  if manifest_v2 then (.server.files // [])
  else
    [(.server.mods // [])[] | {path: ("mods/" + .file), sha256, bytes}]
    + [(.server.overrides // [])[] | {path: ("overrides/" + .path), sha256, bytes}]
  end;

# The files under one root, each with its name below that root.
def server_files_in($root):
  [server_files[] | select(.path | startswith($root + "/")) | . + {name: (.path | ltrimstr($root + "/"))}];

# Paths inside the managed roots that belong to the world, not the release.
def world_data_paths: .server.world_data // [];

# Every file a player downloads: [{path, sha256, bytes}]. A modpack is
# client.zip plus its addons; a mod set is its files, beside its pack if it has one.
def client_files:
  if manifest_v2 then (.client.files // [])
  else
    (if (.client.sha256 | type) == "string" then [{path: "client.zip", sha256: .client.sha256, bytes: .client.bytes}] else [] end)
    + (if .client.kind == "mod-set" then [(.client.mods // [])[] | {path: ("client-mods/" + .file), sha256, bytes}] else [] end)
    + [(.client.addons // [])[] | {path: ("client-mods/" + .file), sha256, bytes}]
  end;

# The game's own part. Schema 1 keeps it at the top level in Minecraft words;
# this maps it to the spec a schema 2 manifest has. A schema 1 loader is a
# placeholder in a game without loaders: Factorio names its own game with the
# engine version, Zomboid names "workshop" with none. A game declares only what
# it has, so the spec leaves those out.
def manifest_spec:
  if manifest_v2 then (.spec // {})
  else
    {}
    + (if (.minecraft_version | type) == "string" then {version: .minecraft_version} else {} end)
    + (if (.loader | type) == "object" and .loader.version != null and .loader.type != .game
        then {loader: {type: .loader.type, version: .loader.version}} else {} end)
    + (if (.runtime.image | type) == "string" then {runtime_image: .runtime.image} else {} end)
    + (if (.client.kind | type) == "string" then {client_kind: .client.kind} else {} end)
    + (if (.client.addons | type) == "array" then {addons: .client.addons} else {} end)
    + (if (.mod_index | type) == "object" then {mod_index: .mod_index} else {} end)
    + ([(.server.mods // [])[], (.client.mods // [])[], (.client.addons // [])[] | select((.source | type) == "string") | {key: .sha256, value: .source}]
        | if length == 0 then {} else {sources: from_entries} end)
  end;
