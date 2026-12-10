# The preset reader (ADR-0116). A preset file (profile.json) is schema 2, an
# envelope and the game's spec, or schema 1, the older Minecraft-shaped file.
# Every reader asks these definitions for the envelope and the spec; the
# schema 1 branch goes away when no preset repository has a schema 1 file.
#
# $release is the game's release block (server/games/<id>/game.json .release):
# schema 1 names the version field and fills a loader for every game.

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

# A JSON Schema subset, enough for a game's preset.schema.json. It emits one
# line per error; no output means the value is valid. A keyword it does not
# know is an error, so a schema cannot ask for a rule that is silently skipped.
def schema_annotations: ["$schema", "$id", "$comment", "title", "description", "examples", "default"];
def schema_keywords: ["type", "const", "enum", "pattern", "minLength", "maxLength", "minimum",
  "exclusiveMinimum", "maximum", "required", "properties", "additionalProperties", "dependentRequired",
  "items", "minItems", "uniqueItems", "allOf", "anyOf", "not", "if", "then", "else"];

def schema_type_is($type):
  if $type == "integer" then type == "number" and . == floor else type == $type end;

def schema_errors($schema; $path):
  . as $value |
  if $schema == true then empty
  elif $schema == false then "\($path): not allowed"
  else
    (($schema | keys - schema_annotations - schema_keywords | map(select(startswith("x-") | not)))[]
      | "\($path): unsupported schema keyword \(.)"),
    (if $schema | has("type") then
      ($schema.type | if type == "array" then . else [.] end) as $types |
      if any($types[]; . as $t | $value | schema_type_is($t)) then empty
      else "\($path): must be \($types | join(" or "))" end
    else empty end),
    (if ($schema | has("const")) and $value != $schema.const then "\($path): must be \($schema.const | tojson)" else empty end),
    (if ($schema | has("enum")) and (any($schema.enum[]; . == $value) | not)
      then "\($path): must be one of \($schema.enum | map(tojson) | join(", "))" else empty end),
    (if ($value | type) == "string" then
      (if ($schema | has("pattern")) and ($value | test($schema.pattern) | not) then "\($path): does not match \($schema.pattern)" else empty end),
      (if ($schema | has("minLength")) and ($value | length) < $schema.minLength then "\($path): shorter than \($schema.minLength)" else empty end),
      (if ($schema | has("maxLength")) and ($value | length) > $schema.maxLength then "\($path): longer than \($schema.maxLength)" else empty end)
    else empty end),
    (if ($value | type) == "number" then
      (if ($schema | has("minimum")) and $value < $schema.minimum then "\($path): below \($schema.minimum)" else empty end),
      (if ($schema | has("exclusiveMinimum")) and $value <= $schema.exclusiveMinimum then "\($path): not above \($schema.exclusiveMinimum)" else empty end),
      (if ($schema | has("maximum")) and $value > $schema.maximum then "\($path): above \($schema.maximum)" else empty end)
    else empty end),
    (if ($value | type) == "object" then
      (($schema.required // [])[] | select(. as $key | $value | has($key) | not) | "\($path).\(.): required"),
      (($schema.properties // {}) | to_entries[] | select(.key as $key | $value | has($key))
        | .key as $key | $value[$key] | schema_errors($schema.properties[$key]; "\($path).\($key)")),
      (if $schema | has("additionalProperties") then
        ($value | keys - ($schema.properties // {} | keys))[] as $key
        | $value[$key] | schema_errors($schema.additionalProperties; "\($path).\($key)")
      else empty end),
      (($schema.dependentRequired // {}) | to_entries[] | select(.key as $key | $value | has($key))
        | .key as $key | .value[] | select(. as $needed | $value | has($needed) | not)
        | "\($path).\(.): required with \($key)")
    else empty end),
    (if ($value | type) == "array" then
      (if $schema | has("items") then
        range(0; $value | length) as $i | $value[$i] | schema_errors($schema.items; "\($path)[\($i)]")
      else empty end),
      (if ($schema | has("minItems")) and ($value | length) < $schema.minItems then "\($path): fewer than \($schema.minItems) items" else empty end),
      (if ($schema.uniqueItems // false) and ($value | length) != ($value | unique | length) then "\($path): items repeat" else empty end)
    else empty end),
    (($schema.allOf // [])[] as $part | $value | schema_errors($part; $path)),
    (if ($schema | has("anyOf"))
        and (all($schema.anyOf[]; . as $part | [$value | schema_errors($part; $path)] | length > 0))
      then "\($path): matches none of its choices" else empty end),
    (if ($schema | has("not")) and ([$value | schema_errors($schema.not; $path)] | length == 0)
      then "\($path): matches a shape it must not have" else empty end),
    (if $schema | has("if") then
      if [$value | schema_errors($schema.if; $path)] | length == 0
      then (if $schema | has("then") then $value | schema_errors($schema.then; $path) else empty end)
      else (if $schema | has("else") then $value | schema_errors($schema.else; $path) else empty end) end
    else empty end)
  end;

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

# The errors of the preset's spec against its game's schema.
def preset_spec_errors($release; $schema):
  preset_spec($release) | schema_errors($schema; "spec");
