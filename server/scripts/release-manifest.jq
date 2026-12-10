# The release manifest reader (ADR-0116). Every script that reads a release
# manifest asks these definitions instead of its fields, so schema 1 (Minecraft
# words) and schema 2 (an envelope and the game's own spec) read the same.
# The input of each definition is the manifest. Load it with
#   jq -L <server/scripts> 'include "release-manifest"; <filter>'
# or through release_manifest_jq in _release-manifest.sh.

def manifest_v2: .schema_version == 2;

# Schema 1 manifests written before a release named its game have none; the
# caller passes the legacy game (_legacy-game.sh) for those.
# Pass null, not empty: jq binds an argument by running the body once per
# value, so manifest_game(empty) gives nothing at all.
def manifest_game($legacy): .game // $legacy;

def manifest_preset: if manifest_v2 then .preset else .source_profile.id end;

# Where the preset came from: {kind, origin, revision}, or null for a release
# cut by hand.
def manifest_source:
  if manifest_v2 then
    .source | if type == "object" then {kind, origin, revision}
      + (if (.profile_digest | type) == "string" then {profile_digest} else {} end) else null end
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

def client_files_in($root):
  [client_files[] | select(.path | startswith($root + "/")) | . + {name: (.path | ltrimstr($root + "/"))}];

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

# What the immutability gate compares (ADR-0116): the files and the game's
# spec, in either schema. created_at, the changelog, mod_index and where a
# file was fetched only describe the release.
def manifest_gate($legacy):
  {
    game: manifest_game($legacy),
    release,
    server_files: (server_files | sort_by(.path)),
    world_data: (world_data_paths | sort),
    client_files: (client_files | sort_by(.path)),
    spec: (manifest_spec | del(.mod_index, .sources)
      | if has("addons") then .addons |= (map(del(.source)) | sort_by(.file)) else . end)
  };

# --- The shape of a schema 2 manifest -----------------------------------------
# Schema 1 keeps the checks each script had; a schema 2 manifest is checked
# here once. $rules is the game's release block in game.json:
# {loader_types, runtime_image_required}.

def manifest_id: type == "string" and test("^[a-z0-9][a-z0-9-]{0,31}$");
def manifest_sha256: type == "string" and test("^[0-9a-f]{64}$");
def manifest_bytes: type == "number" and floor == . and . >= 0;
def manifest_runtime_image: type == "string" and test("^[A-Za-z0-9._/-]+(:[A-Za-z0-9._-]+)?@sha256:[0-9a-f]{64}$");
# The roots below overrides/ the host manages (ADR-0077).
def managed_override_roots: ["config", "defaultconfigs", "kubejs", "scripts", "global_packs", "openloader"];
def manifest_relative_path:
  type == "string" and length > 0 and (startswith("/") | not) and (contains("\\") | not)
  and (split("/") | all(. != "" and . != "." and . != ".."));
def manifest_mod_name: type == "string" and test("^[^/\\\\]+\\.(jar|zip)$");
def server_file_path:
  manifest_relative_path and (split("/") as $part |
    ($part[0] == "mods" and ($part | length) == 2 and ($part[1] | manifest_mod_name))
    or ($part[0] == "overrides" and ($part | length) >= 3 and ($part[1] | IN(managed_override_roots[]))));
def client_file_path:
  . == "client.zip"
  or (manifest_relative_path and (split("/") as $part |
    $part[0] == "client-mods" and ($part | length) == 2 and ($part[1] | manifest_mod_name)));
def manifest_files(path_rule):
  type == "array"
  and all(.[]; (.path | path_rule) and (.sha256 | manifest_sha256) and (.bytes | manifest_bytes))
  and ([.[].path] | unique | length) == length;

def manifest_server_mods: server_files_in("mods") | map({key: .name, value: .sha256}) | from_entries;
def manifest_client_mods:
  client_files | map(select(.path | startswith("client-mods/")) | {key: (.path | ltrimstr("client-mods/")), value: .sha256}) | from_entries;

# The envelope and its files, without the game's rules.
def manifest_v2_files_shape:
  manifest_server_mods as $server_mods |
  manifest_client_mods as $client_mods |
  .schema_version == 2
  and (.game | manifest_id)
  and (.preset | manifest_id)
  and (.release | type == "string" and test("^[0-9]+\\.[0-9]+$"))
  and (.created_at | type == "string" and length > 0)
  and (.created_by | type == "string" and length > 0)
  and (.changelog | type == "string")
  and (.source | type == "object" and (.kind | type == "string" and length > 0))
  and ((has("storage") | not) or (.storage | type == "object"))
  and (.server | type == "object")
  and (.server.files | manifest_files(server_file_path))
  # world_data (ADR-0077): below a managed root, and clear of every shipped override.
  and ((.server | has("world_data") | not) or (
    (.server.world_data | type == "array" and length > 0 and length == (unique | length))
    and all(.server.world_data[]; type == "string" and (test("[\\t\\n\\\\]") | not)
      and (split("/") as $part | ($part | length) >= 2 and ($part[0] | IN(managed_override_roots[])))
      and manifest_relative_path)
    and ([.server.world_data[] as $path | server_files_in("overrides")[]
      | select(.name == $path or (.name | startswith($path + "/")) or (.name as $file | $path | startswith($file + "/")))] | length == 0)))
  and ((has("client") | not) or (.client.files | manifest_files(client_file_path) and length > 0))
  # A players mod the server also runs is the same file.
  and all($client_mods | to_entries[]; ($server_mods[.key] // .value) == .value)
  and (.spec | type == "object");

# The whole manifest: its files, then the game's spec under the game's rules.
def manifest_v2_shape($rules):
  manifest_server_mods as $server_mods |
  manifest_client_mods as $client_mods |
  manifest_v2_files_shape
  and (if ($rules.runtime_image_required // false)
    then (.spec.runtime_image | manifest_runtime_image)
    else ((.spec | has("runtime_image") | not) or (.spec.runtime_image | manifest_runtime_image)) end)
  # A game without a versioned mod loader has none (ADR-0116); a loader is one the game knows.
  and ((.spec | has("loader") | not) or (
    ($rules.loader_versioned == true)
    and (.spec.loader.type | IN(($rules.loader_types // [])[])) and .spec.loader.type != .game
    and (.spec.loader.type | IN(($rules.bare_loader_types // [])[]) | not)
    and (.spec.loader.version | type == "string" and length > 0)))
  and ((.spec | has("mod_index") | not) or (.spec.mod_index | type == "object" and all(to_entries[];
    (.key | manifest_sha256) and (.value | type == "array" and all(.[]; type == "string")))))
  and ((.spec | has("sources") | not) or (.spec.sources | type == "object" and all(to_entries[];
    (.key | manifest_sha256) and (.value | IN("curseforge", "modrinth", "github")))))
  # Addons (ADR-0077): a both or server addon is a server mod with the same
  # digest; a client addon is a players file of its own, never a server name.
  and ((.spec | has("addons") | not) or (
    (.spec.addons | type == "array" and length > 0)
    and all(.spec.addons[];
      (.file | type == "string" and test("^[^/\\\\]+\\.jar$"))
      and (.sha256 | manifest_sha256)
      and (.bytes | manifest_bytes and . > 0)
      and (.side | IN("both", "server", "client"))
      and (if .side == "client"
        then $server_mods[.file] == null and $client_mods[.file] == .sha256
        else $server_mods[.file] == .sha256 end))
    and ([.spec.addons[].file] | unique | length) == (.spec.addons | length)));
