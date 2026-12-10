# ADR-0116 — A preset is a shared envelope and a game's own spec

- Status: Accepted
- Date: 2026-12-09
- Milestone: M6
- Amends: [ADR-0047](0047-normalize-preset-sources-before-building.md) (the first source that is not Git, and the
  provenance fields it renames), [ADR-0042](0042-preset-scoped-release-identity.md) (where a preset's provenance is
  kept)
- Builds on: [ADR-0088](0088-a-game-declares-its-facts-once.md) (a game declares its facts once),
  [ADR-0034](0034-per-game-adapter.md) (whose `minecraft_version` wart in the manifest this removes for new releases)

## Context

A preset can come only from a GitHub repository today. The owner wants presets that are made in the console, and
the first test is any vanilla Minecraft version.

The preset file was designed around Minecraft. Every game must fill `loader` and `mods`, so Factorio writes
`{"type": "factorio", "version": null}` and Zomboid writes `{"type": "workshop", "version": null}`. A preset with no
`game` field means Minecraft. The version field has a different name per game (`minecraft_version`,
`factorio_version`, `zomboid_build`), and `_profiles.sh` checks the loader and mod rules for every game.

The catalog also has one source per game. `presets/<game>/catalog.json` holds one `source` block, and the catalog
builder refuses a repository that mixes games. A console preset and a GitHub preset of the same game cannot be in
that catalog together.

## Decision

### 1. The envelope: what the platform reads for every game

A preset file (`profile.json`, schema 2) has these fields and no others at its top level:

| Field | Rule |
| --- | --- |
| `schema_version` | `2` |
| `game` | Required. A game module id. A preset without it is invalid; it never means a default game. |
| `id` | Required. `^[a-z0-9][a-z0-9-]{0,31}$`, the same as its folder name. |
| `display_name` | Required. 1 to 80 characters. |
| `icon` | Optional. An icon id from the pinned game-icons set (`author/name`, for example `lorc/cog`), on the backend's allow-list. Without it the preset shows its game's mark. |
| `footprint` | Optional. `memory_mib` and `cores`, at least the game's own footprint (ADR-0054). |
| `spec` | Required. The game's own part. The platform passes it to the game module and does not read it. |

### 2. The spec: what the game module owns

Each game module declares the shape of its `spec` in `server/games/<id>/preset.schema.json` (JSON Schema). The
module's `release` block in `game.json` (version field, loader types, resolvers, side lists, addons) moves into that
schema and the module's resolver. `_profiles.sh` validates the envelope, then validates `spec` against the module's
schema; it no longer knows the words `loader` or `mods`.

A game declares only what it has. A game without a loader has no loader field, in the preset and in the releases it
builds. No field is filled with a placeholder to satisfy a shape shared with another game.

The module also declares where the values of its version field come from, when there is a list to choose from (for
Minecraft, Mojang's version manifest). The console builds the preset form from the schema and that list.

It declares the list on its schema's version field as `x-version-list` (`kind`, `url`, `types`). Minecraft names
Mojang's version manifest and its `release` type. `GET /games/{gameId}/versions` (permission `release.read`) returns
that list, newest first; the Lambda keeps a copy for an hour and serves the last good copy when Mojang does not answer.

The schema describes the whole form, and the platform names no game and no field. A field with `x-version-list` takes a
value from that list. A list may depend on other fields: `by` picks one source per value of a field, and a source URL
names other fields as `{path}`. An object with `x-form` is one choice of its `x-labels`; with `none`, the choice may be
left out, and the object with it. Minecraft offers vanilla, Fabric (Fabric's stable loaders for the game version) and
Forge (Forge's builds for the game version). The snapshot gives each game its `presetForm`; the versions route takes
`field` and the `values` the list depends on. Creating a preset checks every list field the spec fills against its
list.
A Minecraft release without a loader is vanilla: the builder writes none for the bare loader, the manifest shape refuses
`vanilla` as a schema 2 loader, and the host starts such a release with `TYPE=VANILLA`.

### 3. Provenance belongs to each preset, not to the catalog

The source adds provenance; it is never written in the preset file:

- `kind`: the adapter, `github-snapshot` or `panel`;
- `origin`: where the preset came from (a repository URL, or `panel`);
- `revision`: an immutable revision (a Git commit, or the preset digest);
- `snapshot`: the S3 key and SHA-256 of the materialized source.

Catalog schema 3 records this block on every preset entry, next to the `profile_digest` it already has. The top-level
`source` block is no longer written; a reader still accepts it from a schema 2 catalog. One catalog per game now holds
presets from several sources.

The new attributes are `origin` and `revision`. The stored `repository`, `commit` and `source_commit` keep their names
and their values for existing presets and releases; they are not renamed (AGENTS.md, data formats).

Schema 3 is read before it is written. `preset-catalog.ts` reads each preset's source in schema 3 and the catalog's in
schema 2, and a build takes its source from its own preset. The release builder keeps a schema 3 catalog at schema 3,
and the catalog builder carries a preset's revision over from either schema. Until worlds can record a console preset,
the readers accept only `github-snapshot` provenance.

The catalog builder writes schema 3. A publish replaces the presets of its own source (`kind` and `origin`) and keeps
every other preset of the catalog as it was. It fails, and leaves the catalog unchanged, when its source names an id
that another source holds.

Worlds accept a console preset before the console can make one. The catalog reader accepts `panel` provenance
(`origin: "panel"`, the digest as `revision`, the file under `preset-sources/panel/<game>/<id>/<digest>.json`), and a
release of it records `revision` in `built_from` instead of `source_commit`. A world record stores such a preset as
`origin` and `revision`, and a GitHub preset as `repository` and `commit`, as before. The API sends each preset's
`source`; it still sends `repository` and `commit` for a GitHub preset, for a console page loaded before the deploy.

### 4. The second source: the console

The `panel` adapter materializes a preset that the API wrote to the release bucket. The API validates the envelope and
the game's `spec`, writes the file under one key builder (`preset-sources/panel/<game>/<id>/<digest>.json`), and starts
the same catalog and release builders. The adapter checks that the key matches the game, id and digest, and that the
bytes match the digest, as the GitHub adapter checks a commit and its archive. The person who made the preset is in
the audit record, not in the preset.

A console preset never changes. An edit writes a new revision, which builds a new release, as a commit does. Making
or editing a preset is its own panel permission.

`POST /games/{gameId}/presets` (`create_preset`, permission `preset.create`) takes `{id, displayName, spec}`. It checks
the spec against the game's schema with the same rules as the builders (`lambdas/src/domain/json-schema.ts`), and a version against the game's version list.
It refuses an id that the catalog already holds, writes the file once, and starts the catalog workflow with
`configSourceKind: "panel"`; the existing build request then builds it. A console publish owns only its own preset id:
it keeps every other preset, console presets included, and it never takes over an id that another source holds.

### 5. The first slice

Vanilla Minecraft from the console: the envelope plus `spec: { "version": "<a Mojang release>" }` and no loader and no
mods. The Minecraft schema and the Mojang version list come first; Fabric, Forge and mod lists come later, each in its
own change.

### 6. Moving the GitHub presets over

The builders read schema 1 through one compatibility reader that maps it to the envelope and the module's `spec`, so
the preset repositories can move to schema 2 one commit at a time. The reader goes away when no repository has a
schema 1 file. A schema 1 file without `game` is read as Minecraft by that reader only, until the repositories name
their game; new input never gets that default.

That reader is `lambdas/src/domain/preset-reader.ts`, which the builders call through the builder CLI
(`_profiles.sh`, the release builder, the mod resolver and the catalog builder). It is held to the twin fixtures in
`server/tests/fixtures/preset`. It checks a `spec` against its game's `preset.schema.json` with a small JSON Schema
subset (`lambdas/src/domain/json-schema.ts`), the same check the API runs. A keyword the subset does not know is an
error, never skipped. No game host reads a preset file. The module's `release` block stays in `game.json` while
the compatibility reader needs its version field and loader rules, and the release manifest rules still read it.

### 7. A release manifest is split the same way

A release manifest (schema 1) mixes platform facts with Minecraft words: `minecraft_version`, a `loader` that every
game must fill, `server.mods`, a client `kind` of `curseforge-modpack` or `mod-set`, `mod_index`, addons with a side,
and a `source` on each mod. Manifest schema 2 has an envelope and the game's `spec`:

| Envelope field | What it is |
| --- | --- |
| `schema_version` | `2` |
| `game` | Required. |
| `preset` | The preset id. Schema 1 has it in `source_profile.id`. |
| `release` | `MAJOR.MINOR`. |
| `created_at`, `created_by`, `changelog` | As in schema 1. |
| `source` | The preset's provenance from section 3 (`kind`, `origin`, `revision`) and its `profile_digest`. It replaces `source_profile`. |
| `server.files` | Every file the host installs, each `{path, sha256, bytes}`. The first part of `path` is a root the game module declares (`mods/`, `overrides/...`, `world_data/...`). The host downloads, checks and reconciles these by content, for every game. |
| `client.files` | Optional. Every file a player downloads, each `{path, sha256, bytes}`: `client.zip` for a modpack, `client-mods/<file>` for a players mod set or an addon. A mod set is many files, so `client` is a list, as `server.files` is. |
| `spec` | The game's own part. |

What moves into the Minecraft `spec`: the game version, the loader, the client pack's kind, addons and their sides,
`mod_index`, and where each file was fetched (`curseforge`, `modrinth`, `github`), keyed by SHA-256. A game with none
of these has no `spec` fields for them. `runtime.image` goes into the `spec` of the games that use it.

Release identity does not change: SHA-256 and byte length of every file in `server.files` and `client.files`. Everything
in `spec` that only describes a file stays outside the immutability gate: `mod_index` and where a file was fetched.
The gate compares the files, `world_data` and the rest of the `spec` in either schema, so a schema 2 release and a
schema 1 release with the same content are the same release.

Published manifests are immutable, and a release is kept while a generation names it
([ADR-0052](0052-keep-a-release-while-a-generation-names-it.md)), so schema 1 manifests stay in use for a long time.
The host scripts, the release plan and the API read both schemas through one reader each: on the host the jq
definitions in `server/scripts/release-manifest.jq` (loaded by `_release-manifest.sh`), in the Lambdas
`release-manifest.ts` next to `release-plan.ts`. Every other reader asks those for the envelope and the game's `spec`.
Both readers are held to the fixtures in `server/tests/fixtures/release-manifest`. The schema 1 branch of each reader
is removed when no generation names a schema 1 release.

Schema 2 is accepted everywhere before it is written: one change teaches every shape check, the gate and the
objects-v1 writer schema 2, and is deployed; the next change makes the builder write it. A host updates its checkout
before a start (ADR-0067), so a host that starts a schema 2 release reads it.

## Consequences

- Adding a game adds its preset schema; the platform's preset code does not change.
- A Factorio or Zomboid preset loses its placeholder loader, and its schema 2 manifests have none. Manifests already
  published keep their fields.
- About twenty readers of `.server.mods`, `minecraft_version` and `loader` (host scripts, the release plan, the API,
  the console's release diff) move behind the two manifest readers. That is the largest part of the work, and it
  can be done before schema 2 is written, one reader at a time.
- The catalog builder and `preset-catalog.ts` change together for schema 3; a reader keeps accepting schema 2.
- Each preset now carries its own provenance, so the console can show where every preset came from.
- Until the compatibility reader is removed, there are two ways to read a preset. Removing it is a task with an end:
  the last schema 1 file in the preset repositories.

## Open points

- Whether the server image verifies the Minecraft `server.jar` it downloads. If it does not, the Minecraft `spec`
  records the jar's SHA-1 from Mojang and the host checks it.
- Whether `runtime.image` becomes an optional envelope field later. Today only Factorio requires it, so it stays in
  the specs.
