# Release manifests

**This directory holds the contract, not the artefacts.** A release lives in the release bucket, versioned, and the
world's pointer says which one is desired ([ADR-0030](../../docs/adr/0030-desired-and-active-release.md)); the same
path on a host is the download cache `start-session.sh` reconciles from. Release 1.0's manifest was tracked here
while it was being published by hand — its S3 object and VersionId are recorded in
[docs/aws-m1-command-log.md](../../docs/aws-m1-command-log.md), which is where that provenance belongs. Nothing here
is a source of truth for a deployed release.

Each immutable release is stored as `releases/<game>/<preset>/<version>/manifest.json`. Its payload has the same root
and contains the mod files under `mods/` when staged on a server or published to the release bucket.

The builder writes manifest schema 2 ([ADR-0116](../../docs/adr/0116-a-preset-is-a-shared-envelope-and-a-game-spec.md)).
Every reader also accepts schema 1, which releases built before it keep. Read a manifest through the readers,
`server/scripts/release-manifest.jq` on a host and `lambdas/src/control-plane/release-manifest.ts` in the Lambdas; do
not read its fields directly.

A schema 2 manifest has an envelope and the game's `spec`:

- the envelope: `game`, `preset`, `release` in `MAJOR.MINOR` form, `created_at`, `created_by`, `changelog`, and
  `source` (`kind`, `origin`, `revision`);
- `server.files`: every file the server runs, as `{path, sha256, bytes}` below `mods/` or a managed root of
  `overrides/`; the list may be empty;
- `server.world_data` (optional): paths below a managed root that belong to the world, not the release;
- `client.files` (optional): what players download, `client.zip` and the files below `client-mods/`;
- `spec`: the game's own fields, only those the game has. `version`; `loader` only for a game with a versioned mod
  loader; `runtime_image` where the game requires one; `client_kind`; `addons`
  ([ADR-0077](../../docs/adr/0077-pin-extra-mods-on-top-of-an-upstream-modpack.md)); and two descriptive maps,
  `mod_index` (SHA-256 to mod ids) and `sources` (SHA-256 to `curseforge`, `modrinth` or `github`).

A release always names its preset: the builder refuses to run without `RELEASE_PROFILE_ID`,
`RELEASE_PROFILE_REPOSITORY` and `RELEASE_PROFILE_COMMIT`.

SHA-256 plus byte length is the deployment identity. The immutability gate in `upload-release.sh` compares the files
and the spec through `manifest_gate`, the same for both schemas; `mod_index`, `sources` and an addon's source only
describe the release, so reconciliation and the gate ignore them. A release built before sources existed has none, and
the release mods API and the console show its mods as unknown. See
[ADR-0008](../../docs/adr/0008-versioned-mod-releases.md).

Create a manifest from a known-good directory:

```bash
RELEASE_CREATED_BY=owner RELEASE_CHANGELOG='Initial known-good pack' \
RELEASE_PROFILE_ID=main RELEASE_PROFILE_REPOSITORY=https://github.com/<owner>/<config-repository> \
RELEASE_PROFILE_COMMIT=<full commit SHA> \
  server/scripts/build-release-manifest.sh \
  1.0 1.20.1 47.4.10 /path/to/mods server/releases/1.0/manifest.json
```

Build from a clean profile checkout, which sets the preset itself:

```bash
server/scripts/build-profile-release.sh \
  /path/to/my-docker-minecraft-server-config/profiles/main \
  1.0 /path/to/resolved/mods /tmp/main-1.0/manifest.json
```

For a developer smoke test only, resolve a CurseForge source list without starting Minecraft, then build the manifest
from those exact bytes:

```bash
PROFILE_ENV_FILE=/path/to/private/.env \
  server/scripts/resolve-profile-mods.sh \
    /path/to/my-docker-minecraft-server-config/profiles/main \
    /tmp/main-1.0/mods

server/scripts/build-profile-release.sh \
  /path/to/my-docker-minecraft-server-config/profiles/main \
  1.0 /tmp/main-1.0/mods /tmp/main-1.0/manifest.json
```

Keep that dotenv file private (`chmod 600 /path/to/private/.env`); it is an authoring-machine secret and is never
copied into a release.

## The client pack rides with publication

`upload-release.sh` publishes the payload, the manifest and the client pack at
`releases/<game>/<preset>/<release>/client.zip`, which the bot serves as a one-hour presigned link. It lives in publication rather than
in one caller because the workstation cut, the CodeBuild builder and `import-world.sh` all converge there; a pack
built by only one of them is a pack most releases never get. An existing pack is recognised by existence, not digest:
zips embed mtimes and are not byte-reproducible, and release immutability is already enforced by the manifest gate
above. To fill the gap for a release published before this was true, run
`scripts/publish-pack.sh <game> <preset> <release>`.

## The release plan

`server/scripts/plan-release.sh <new-manifest> <previous-manifest | none>` writes what a release changes compared
with an earlier one: the Minecraft version, the loader, the runtime image, `server.mods`, `server.overrides` by root,
the client-only mods and addons, and `client.zip`. Each entry is `added`, `removed`, `changed` (the same name or the
same mod id, another digest) or `unchanged`. It matches by mod id when both manifests have `mod_index`, and by file
name when they do not. It prints `plan_*=` summary lines and up to 50 `plan_entry=` lines.

The CodeBuild builder compares with the preset's `latest_release` in `presets/<game>/catalog.json`. `PREVIOUS_RELEASE`
overrides it, and `none` makes a first release. `upload-release.sh` writes the plan to
`releases/<game>/<preset>/<release>/plan.json` after the payload and just before the manifest, when the caller sets
`RELEASE_PLAN`. The plan is descriptive and outside the immutability gate. A plan that fails or does not upload never
stops a release. A release that is published already keeps its plan. The plan has no storage delta yet: that needs
content-addressed storage, which does not exist yet.

The API diffs releases with the same model (`GET /games/{game}/presets/{preset}/releases/{release}/diff?from=`). It
reads `plan.json` for the pair the build compared, and diffs the two manifests for any other pair. Both are held to
the fixtures in `server/tests/fixtures/release-plan`.

## A profile names its game

Authoring lives in one repository per game, because the contracts differ: a Minecraft profile pins a loader and
CurseForge URLs, a Factorio profile pins an engine version and exact portal versions. A profile declares its game in
a `game` field and **absence means minecraft**, so every existing profile and every release already cut from one is
unchanged. From that field, `server/scripts/_profiles.sh` derives the version field the profile uses, the loader
contract it must satisfy, the mod extension a release contains, and which resolver runs — the pinned
`mc-image-helper` container for minecraft, `server/games/factorio/resolvers/factorio-portal.sh` for factorio, which needs no
container at all. The same three commands cut a Factorio release:

```bash
FACTORIO_USERNAME=... FACTORIO_TOKEN=... \
  server/scripts/resolve-profile-mods.sh \
    /path/to/my-docker-factorio-server-config/profiles/factorio-vanilla \
    /tmp/factorio-1.0/mods

server/scripts/build-profile-release.sh \
  /path/to/my-docker-factorio-server-config/profiles/factorio-vanilla \
  1.0 /tmp/factorio-1.0/mods /tmp/factorio-1.0/manifest.json
```

The manifest's `spec.version` carries the engine version, and it has no `loader`: Factorio has no mod loader. A
schema 1 manifest kept the engine version in `minecraft_version` and repeated it as a placeholder loader (the wart
recorded in ADR-0034); the readers drop that loader.

The resolver delegates to the digest-pinned image's `mc-image-helper curseforge-files` command. It passes the API key
only as container environment, downloads into a sibling stage, and refuses to overwrite a previous output. The game
host later consumes uploaded hashes and bytes; it does not need a CurseForge API key or resolve moving URLs at boot.

This is not the production release path. A release starts in GitHub Actions, which assumes a narrow AWS role through
OIDC and signals the AWS workflow. An ephemeral AWS builder resolves and downloads CurseForge files, freezes their
hashes and publishes the immutable release. Neither a developer workstation nor the game host is a production builder.
The AWS builder, its Step Functions wrapper, the OIDC identity and the Action now exist in code; they remain inert until
their Terraform roots are applied and the two output ARNs are configured as GitHub repository variables. Until that
acceptance run succeeds, `scripts/cut-release.sh` remains a manual bootstrap/diagnostic tool rather than the supported
automation contract.

For `vanilla-forge`, pass an existing empty mods directory. A profile declaring a mod source refuses an empty resolved
directory, and an empty-mod profile refuses supplied JARs. Uncommitted changes below the profile directory are refused,
so the embedded commit always describes the inputs that were actually built.

Apply a staged release to a disposable target:

```bash
RELEASE_SOURCE_DIR=/path/to/release-payload \
  server/scripts/reconcile-release.sh server/releases/1.0/manifest.json /tmp/test-mods
```

Reconciliation verifies the source and copied bytes before replacing the destination directory with a same-filesystem
rename. The old directory is restored if the commit step fails. The destination contains
`.spawnpoint-release.json`, so the installed state is inspectable without consulting the control plane.
