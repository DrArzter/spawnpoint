# ADR-0119 — A deleted preset leaves its worlds and frees the releases no one holds

- Status: Proposed
- Date: 2026-12-10
- Milestone: M6
- Builds on: [ADR-0116](0116-a-preset-is-a-shared-envelope-and-a-game-spec.md) (a console preset),
  [ADR-0080](0080-store-release-files-by-content.md) (holders, retirement and the sweep),
  [ADR-0052](0052-keep-a-release-while-a-generation-names-it.md) (a release stays while a generation names it)
- Relates: [ADR-0039](0039-git-presets-instantiate-world-generations.md) (a world copies its preset's provenance),
  [ADR-0023](0023-multiple-worlds.md) (archive, restore and purge of a world)

## Context

A preset can be made in the console (ADR-0116) or published from a GitHub repository. Nothing can delete one. A
preset that is no longer wanted stays in the catalog and in the game's preset list. Its releases stay in the release
store for ever.

The links run one way. A world record copies its preset's id and provenance when the world is made, and each of its
generations names one release. A start reads the world record and that release. It does not read the catalog or the
preset source. So a world does not need its preset after it exists. It needs its releases.

A GitHub publish already owns every preset of its repository (`otherSourcePresets` in `catalog-merge.ts`): a preset
that the repository no longer has falls out of the catalog at the next publish. What happens to its worlds and its
releases after that is not decided.

ADR-0080 built the parts that free release storage safely: holders in `spawnpoint-release-refs`, retirement of one
release with a typed confirmation and a live check, and a sweep that deletes the content objects no release names. The
sweep runs as a dry run. Retirement is asked for one release at a time.

The owner decided on 2026-12-10:

- The console can delete a preset.
- A preset removed from its GitHub repository leaves the console too.
- The worlds of a deleted preset stay. They keep working and keep their links. They are orphans.
- Releases of a deleted preset that no world needs are deleted. They are not kept "just in case".

## Decision

1. **Delete in the console, console presets only.** A console preset has the action "Delete preset" (permission
   `preset.delete`, a new permission that the owner role holds). The person types the preset's id to confirm. A GitHub
   preset has no delete action: its list shows that its repository manages it, because the next publish would bring it
   back. A GitHub preset leaves by its removal from the repository, as today.
2. **What a deletion does.** Under the catalog's ETag, the preset leaves the catalog, and its source object
   (`preset-sources/panel/<game>/<id>/`) stays, because world records name its revision. A deletion is refused while
   the preset has a build in progress (`preset_building`). A deletion that finds the preset already gone succeeds.
3. **One rule for every way out.** When a preset leaves the catalog, by a deletion or by a publish, each of its
   releases is offered to retirement (ADR-0080, decision 10). The preset's deletion is the typed confirmation for all
   its releases; no second confirmation per release is asked. Retirement keeps its own checks: a release that a world
   generation or a backup holds is not retired (`release_in_use`), and a release with a recent holder waits.
4. **Archived worlds hold their releases.** An archived world keeps its generations and its backups, and a restore
   needs the backup's release. So an archived world's generations and backups are holders like an active world's.
   Only a permanent purge of the world takes its holders away.
5. **The last holder retires the release.** When a purge removes a world, each release that its generations or backups
   named, and whose preset is not in the catalog, is offered to retirement. When the last holder of such a release
   goes, the release is retired with no further question.
6. **No release is lost by a failed step.** An offer that fails or is refused leaves the release held and live. The
   reconciler reports a release with no catalog holder and no other holder as `orphan_release`, so a missed retirement
   shows in its report and a later deletion or purge offers it again.
7. **The bytes go with the sweep.** Retirement removes the release's back-references. The sweep then deletes each
   content object under `objects/` that no release names, with the two proofs of ADR-0080 (decision 8). An object that
   another release still names stays. Real deletes need the repository variable
   `SPAWNPOINT_RELEASE_SWEEP_DRY_RUN=false`, which the owner sets after at least four weekly dry runs. Until then the
   retirement is recorded and the bytes stay.
8. **What stays in the store.** The manifest under `releases/` stays: `DenyReleaseDeletion` does not change. It is
   small, and it keeps the release's identity, so a retired version is never built again under the same name. A legacy
   release (no `storage.layout`) is never retired and never deleted (ADR-0080).
9. **An orphan world.** A world whose preset id is not in the catalog shows "Preset removed" as an indicator with a
   tooltip, in its header and in lists. It starts, stops, backs up, restores and wipes on the releases it holds, as
   before. It is offered no other release: promotion and "check for updates" have no preset to read. Its record does
   not change.
10. **A deleted id is not taken again.** The preset's claim (`preset-sources/panel/<game>/<id>/claim.json`) stays and
    is marked deleted, so a new preset with that id is refused (`preset_exists`). The reason: the builder finds a
    preset's published releases by its id, so a new preset with the old id would list the old preset's releases, and
    the old preset's orphan worlds would look like its worlds. (Amended at implementation: the first text let a new
    preset take the id.)
11. **Every catalog write is conditional.** A deletion, the publish builder and the release builder each write the
    catalog under the ETag they read (`--if-match`, or `--if-none-match` for a new catalog). A writer that loses reads
    the catalog again and repeats its change, so a publish or a build that runs during a deletion does not bring the
    deleted preset back.

## Consequences

- An operator can clear the preset list, and release storage shrinks when the last world of a removed preset is purged
  and the sweep is on.
- Nothing that a world can still use is deleted. The holder rule covers active and archived worlds and backups; a purge
  is the only path to the last holder.
- A GitHub preset is deleted only in its repository. The console cannot delete what the next publish would restore.
- A publish that drops presets now starts retirements. A repository change that removes a preset by mistake retires
  its free releases. The bytes stay until the sweep runs, so restoring the preset in the repository before the sweep
  needs a new build, not the old release.
- Until the owner turns the sweep's real deletes on, deletion frees no bytes. The decision does not depend on it.

## Not decided here

- Whether a removed GitHub preset's worlds may move to another preset. Today they may not.
- A deletion of a game's last preset that still has worlds: it is allowed, and the worlds are orphans.

## Rollout

1. The API: `DELETE /games/{gameId}/presets/{presetId}` through the shared dispatcher, permission `preset.delete`, the
   MCP tool `delete_preset` (destructive), and the demo.
2. Retirement offers on deletion, on a publish that drops presets, and on a purge; the `orphan_release` report class.
3. The console: the delete action, the "managed in its repository" mark on GitHub presets, and the orphan indicator on
   worlds.
4. The owner reads the dry-run sweep reports and sets `SPAWNPOINT_RELEASE_SWEEP_DRY_RUN=false`.
