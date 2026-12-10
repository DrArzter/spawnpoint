# The preset reader (ADR-0116). A preset file (profile.json) is schema 2, an
# envelope and the game's spec, or schema 1, the older Minecraft-shaped file.
# Every reader asks these definitions for the envelope and the spec; the
# schema 1 branch goes away when no preset repository has a schema 1 file.
#
# $release is the game's release block (server/games/<id>/game.json .release):
# schema 1 names the version field and fills a loader for every game.
#
# The spec is checked against its game's preset.schema.json by
# lambdas/src/domain/json-schema.ts, through the builder CLI.

def preset_v2: .schema_version == 2;

# A schema 1 file without game is the legacy game; new input never gets a default.
def preset_game($legacy):
  if preset_v2 then .game else (.game // $legacy) end;

def preset_id_shape: type == "string" and test("^[a-z0-9][a-z0-9-]{0,31}$");

# The envelope every game has. Fields the file does not have are left out.
def preset_envelope($legacy):
  {game: preset_game($legacy), id, display_name}
  + (if has("icon") then {icon} else {} end)
  + (if has("footprint") then {footprint} else {} end);

# The game's spec. Schema 1 keeps it at the top level: the version under the
# game's own field name, a loader every game had to fill, runtime.image, and
# mods with null for a field it does not use. A loader that is the game itself
# or a bare loader (vanilla) is no loader.
def preset_spec($release):
  if preset_v2 then .spec
  else
    {version: .[$release.version_field]}
    + (if (.loader.type // null) != null
        and ($release.loader_versioned == true)
        and (.loader.type | IN(($release.bare_loader_types // [])[]) | not)
        then {loader: {type: .loader.type, version: .loader.version}} else {} end)
    + (if (.runtime.image // null) != null then {runtime_image: .runtime.image} else {} end)
    + (if (.mods.source // null) != null
        then {mods: (.mods | with_entries(select(.value != null)))} else {} end)
  end;

# The envelope's rules (ADR-0116 section 1), the same for every game.
def preset_footprint_shape:
  type == "object" and (keys - ["memory_mib", "cores"] | length == 0)
  and (.memory_mib | type == "number" and . == floor and . > 0)
  and (.cores | type == "number" and . > 0);

def preset_display_name_shape: type == "string" and length > 0 and length <= 80;

# Schema 1 needed display_name only in the catalog, which checks it itself.
def preset_envelope_shape($legacy; $directory_id):
  (preset_game($legacy) | preset_id_shape)
  and (.id | preset_id_shape) and .id == $directory_id
  and (if preset_v2 or has("display_name") then (.display_name | preset_display_name_shape) else true end)
  and ((has("footprint") | not) or (.footprint | preset_footprint_shape))
  and (if preset_v2 then
      (keys - ["schema_version", "game", "id", "display_name", "icon", "footprint", "spec"] | length == 0)
      and (.game | type == "string")
      and ((has("icon") | not) or (.icon | type == "string" and test("^[a-z0-9-]+/[a-z0-9-]+$")))
      and (.spec | type == "object")
    else .schema_version == 1 end);

# Schema 1's own rules, kept for the compatibility reader: the loader a game
# had to fill and the mod fields it allowed. Schema 2 has the game's schema.
def preset_v1_shape($release):
  ($release.runtime_image_required == true) as $runtime_image_required |
  (.[$release.version_field] | type == "string" and length > 0)
  and (.loader.type | IN(($release.loader_types // [])[]))
  and (if .loader.type | IN(($release.bare_loader_types // [])[])
    then (.loader.version == null or (.loader.version | type == "string" and length > 0))
    elif $release.loader_versioned == true
    then (.loader.version | type == "string" and length > 0)
    else .loader.version == null
  end)
  and (if $runtime_image_required
    then (.runtime.image | type == "string" and test("^[A-Za-z0-9._/-]+(:[A-Za-z0-9._-]+)?@sha256:[0-9a-f]{64}$"))
    else ((has("runtime") | not) or
      (.runtime.image | type == "string" and test("^[A-Za-z0-9._/-]+(:[A-Za-z0-9._-]+)?@sha256:[0-9a-f]{64}$")))
  end)
  and (.mods.source == null or (.mods.source | type == "string" and length > 0))
  and ((.mods.resolver // null) == null or
    ((.mods.resolver | type == "string") and (.mods.resolver | IN(($release.resolvers // [])[]))))
  and (if .mods.source == null then ((.mods.resolver // null) == null) else true end)
  and all(.mods.server_only, .mods.client_only; . == null or (type == "string" and length > 0))
  and (if (.mods.server_only // .mods.client_only // null) == null then true
    else ($release.side_lists == true and .mods.source != null and (.mods.resolver // "curseforge-files") == "curseforge-files")
  end)
  and (.mods.addons == null or (
    (.mods.addons | type == "string" and length > 0)
    and $release.addons == true and (.loader.type | IN(($release.bare_loader_types // [])[]) | not)
    and .mods.resolver == "curseforge-modpack"));
