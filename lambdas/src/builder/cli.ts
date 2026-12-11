/*
 * The release and preset-catalog builders' rules (ADR-0116), called from their
 * shell scripts through lambdas/tools/builder-cli.ts. The scripts only fetch,
 * hash and upload; each rule they apply lives here once, with unit tests.
 *
 * A command prints `key=value` lines on standard output, the same keys on every
 * branch, and its errors on standard error.
 */

import { schemaErrors } from "../domain/json-schema.ts";
import { presetGame, presetShape, presetSpec, type GameRelease } from "../domain/preset-reader.ts";
import { droppedReleases, mergeCatalog, type Catalog, type CatalogSource } from "./catalog-merge.ts";
import { assembleCatalog, type PresetDirectory } from "./catalog-assembly.ts";
import { foundRelease, recoverReleases, releaseCandidates } from "./release-recovery.ts";

export interface CliResult {
  readonly code: number;
  readonly stdout: readonly string[];
  readonly stderr: readonly string[];
}

export interface CliFiles {
  readJson(path: string): unknown;
  readText(path: string): string;
  writeJson(path: string, value: unknown): void;
  writeText(path: string, text: string): void;
}

const USAGE = [
  "usage: builder-cli <command> [arguments]",
  "commands:",
  "  preset-game profile=<json> legacy_game=",
  "  check-preset profile=<json> directory= legacy_game= game_manifest=<game.json> schema=<preset.schema.json>",
  "  preset-spec profile=<json> game_manifest=<game.json> out=<json>",
  "  assemble-catalog kind= origin= revision= snapshot_key= snapshot_sha256= legacy_game= directories=<tsv> source_revisions=<json or empty> out=<json>",
  "  merge-catalog <run.json> <published.json> <has-revisions:true|false> <out.json>",
  "  dropped-releases published=<json> written=<json> out=<tsv>",
  "  release-candidates catalog=<json> listing=<json> game= out=<keys.txt>",
  "  recover-releases catalog=<json> listing=<json> manifests=<dir> game= legacy_game= out=<json>",
].join("\n");

const GAME = /^[a-z0-9][a-z0-9-]{0,31}$/;

// `name=value` arguments; undefined when one is missing, unknown or repeated.
function options<N extends string>(args: readonly string[], names: readonly N[]): Record<N, string> | undefined {
  const values: Partial<Record<N, string>> = {};
  for (const arg of args) {
    const at = arg.indexOf("=");
    const name = arg.slice(0, at) as N;
    if (at < 0 || !names.includes(name) || name in values) return undefined;
    values[name] = arg.slice(at + 1);
  }
  return names.every((name) => name in values) ? values as Record<N, string> : undefined;
}

function readJsonOrUndefined(files: CliFiles, path: string): unknown {
  try {
    return files.readJson(path);
  } catch {
    return undefined;
  }
}

// The game a preset file names; empty when it names none.
function presetGameCommand(args: readonly string[], files: CliFiles): CliResult {
  const o = options(args, ["profile", "legacy_game"]);
  if (o === undefined) return usage();
  const game = presetGame(readJsonOrUndefined(files, o.profile), o.legacy_game);
  return { code: 0, stdout: [`game=${typeof game === "string" ? game : ""}`], stderr: [] };
}

// A preset file for a build: the envelope, schema 1's rules, and the spec
// against the game's preset.schema.json. Each spec error goes to standard error.
function checkPresetCommand(args: readonly string[], files: CliFiles): CliResult {
  const o = options(args, ["profile", "directory", "legacy_game", "game_manifest", "schema"]);
  if (o === undefined) return usage();
  const preset = readJsonOrUndefined(files, o.profile);
  const release = ((files.readJson(o.game_manifest) as { release?: GameRelease }).release ?? {}) as GameRelease;
  if (!presetShape(preset, o.legacy_game, o.directory, release)) return { code: 1, stdout: ["valid=false", "errors=0"], stderr: [] };
  const errors = schemaErrors(presetSpec(preset as Record<string, unknown>, release), files.readJson(o.schema) as never, "spec");
  return {
    code: errors.length === 0 ? 0 : 1,
    stdout: [`valid=${errors.length === 0}`, `errors=${errors.length}`],
    stderr: errors.map((line) => `error: ${line}`),
  };
}

// The game's spec of a preset file, in either schema, as one line of JSON.
function presetSpecCommand(args: readonly string[], files: CliFiles): CliResult {
  const o = options(args, ["profile", "game_manifest", "out"]);
  if (o === undefined) return usage();
  const release = ((files.readJson(o.game_manifest) as { release?: GameRelease }).release ?? {}) as GameRelease;
  files.writeText(o.out, `${JSON.stringify(presetSpec(files.readJson(o.profile) as Record<string, unknown>, release))}\n`);
  return { code: 0, stdout: ["result=written"], stderr: [] };
}

const usage = (): CliResult => ({ code: 2, stdout: [], stderr: [USAGE] });

// The run's catalog takes the published catalog's history (catalog-merge.ts).
// Every preset of a run carries the run's source.
function mergeCatalogCommand(args: readonly string[], files: CliFiles): CliResult {
  const [runFile, publishedFile, hasRevisions, outFile] = args;
  if (args.length !== 4 || runFile === undefined || publishedFile === undefined || outFile === undefined
    || (hasRevisions !== "true" && hasRevisions !== "false")) return usage();
  const run = files.readJson(runFile) as Catalog;
  const runSource = run.presets[0]?.source as CatalogSource | undefined;
  if (runSource === undefined) return { code: 1, stdout: ["result=invalid", "taken="], stderr: ["error: the run's catalog has no preset"] };
  const result = mergeCatalog(run, files.readJson(publishedFile) as Record<string, unknown>, runSource, hasRevisions === "true");
  if (result.kind === "taken") {
    return { code: 1, stdout: ["result=taken", `taken=${result.ids.join(" ")}`], stderr: [`error: preset id already held by another source: ${result.ids.join(" ")}`] };
  }
  files.writeJson(outFile, result.catalog);
  return { code: 0, stdout: ["result=merged", "taken="], stderr: [] };
}

// One `preset<TAB>release` line per release of a preset the publish dropped (ADR-0119).
function droppedReleasesCommand(args: readonly string[], files: CliFiles): CliResult {
  const o = options(args, ["published", "written", "out"]);
  if (o === undefined) return usage();
  const dropped = droppedReleases(readJsonOrUndefined(files, o.published), files.readJson(o.written));
  files.writeText(o.out, dropped.map(({ presetId, release }) => `${presetId}\t${release}\n`).join(""));
  return { code: 0, stdout: ["result=listed", `dropped_presets=${new Set(dropped.map(({ presetId }) => presetId)).size}`, `dropped_releases=${dropped.length}`], stderr: [] };
}

// The run's catalog from the snapshot's preset directories (catalog-assembly.ts).
// `directories` has one `id<TAB>digest<TAB>profile.json path` line per directory.
function assembleCatalogCommand(args: readonly string[], files: CliFiles): CliResult {
  const o = options(args, ["kind", "origin", "revision", "snapshot_key", "snapshot_sha256", "legacy_game", "directories", "source_revisions", "out"]);
  if (o === undefined) return usage();
  const directories: PresetDirectory[] = files.readText(o.directories).split("\n").filter((line) => line.length > 0).map((line) => {
    const [id = "", digest = "", path = ""] = line.split("\t");
    return { id, digest, profile: readJsonOrUndefined(files, path) };
  });
  const result = assembleCatalog(directories, {
    kind: o.kind, origin: o.origin, revision: o.revision, snapshotKey: o.snapshot_key, snapshotSha256: o.snapshot_sha256,
  }, o.legacy_game, o.source_revisions === "" ? undefined : readJsonOrUndefined(files, o.source_revisions));
  if (result.kind === "refused") return { code: 1, stdout: ["result=refused", "game=", "presets=0"], stderr: [`error: ${result.error}`] };
  files.writeJson(o.out, result.catalog);
  return { code: 0, stdout: ["result=assembled", `game=${result.game}`, `presets=${directories.length}`], stderr: [] };
}

const UNLISTED: CliResult = { code: 1, stdout: ["result=unlisted", "candidates=0"], stderr: ["warning: could not list published releases"] };

// The manifest keys the script fetches before recover-releases: one per line.
function releaseCandidatesCommand(args: readonly string[], files: CliFiles): CliResult {
  const o = options(args, ["catalog", "listing", "game", "out"]);
  if (o === undefined || !GAME.test(o.game)) return usage();
  const candidates = releaseCandidates(files.readJson(o.catalog) as Catalog, readJsonOrUndefined(files, o.listing), o.game);
  if (candidates === undefined) return UNLISTED;
  files.writeText(o.out, candidates.map(({ key }) => `${key}\n`).join(""));
  return { code: 0, stdout: ["result=listed", `candidates=${candidates.length}`], stderr: [] };
}

// Every release with a manifest is listed (release-recovery.ts). The script
// saved each candidate's manifest at <manifests>/<key>; a missing one is skipped.
function recoverReleasesCommand(args: readonly string[], files: CliFiles): CliResult {
  const o = options(args, ["catalog", "listing", "manifests", "game", "legacy_game", "out"]);
  if (o === undefined || !GAME.test(o.game)) return usage();
  const catalog = files.readJson(o.catalog) as Catalog;
  const candidates = releaseCandidates(catalog, readJsonOrUndefined(files, o.listing), o.game);
  if (candidates === undefined) return UNLISTED;
  const found = candidates.flatMap((candidate) => {
    const release = foundRelease(candidate, readJsonOrUndefined(files, `${o.manifests}/${candidate.key}`), o.game, o.legacy_game);
    return release === undefined ? [] : [release];
  });
  files.writeJson(o.out, recoverReleases(catalog, found));
  return { code: 0, stdout: ["result=recovered", `recovered=${found.filter((release) => !release.listed).length}`], stderr: [] };
}

export function runBuilderCli(argv: readonly string[], files: CliFiles): CliResult {
  const [command, ...args] = argv;
  switch (command) {
    case "preset-game": return presetGameCommand(args, files);
    case "check-preset": return checkPresetCommand(args, files);
    case "preset-spec": return presetSpecCommand(args, files);
    case "assemble-catalog": return assembleCatalogCommand(args, files);
    case "merge-catalog": return mergeCatalogCommand(args, files);
    case "dropped-releases": return droppedReleasesCommand(args, files);
    case "release-candidates": return releaseCandidatesCommand(args, files);
    case "recover-releases": return recoverReleasesCommand(args, files);
    default: return { code: 2, stdout: [], stderr: [USAGE] };
  }
}
