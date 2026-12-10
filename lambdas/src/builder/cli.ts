/*
 * The release and preset-catalog builders' rules (ADR-0116), called from their
 * shell scripts through lambdas/tools/builder-cli.ts. The scripts only fetch,
 * hash and upload; each rule they apply lives here once, with unit tests.
 *
 * A command prints `key=value` lines on standard output, the same keys on every
 * branch, and its errors on standard error.
 */

import { schemaErrors } from "../domain/json-schema.ts";
import { mergeCatalog, type Catalog, type CatalogSource } from "./catalog-merge.ts";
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
  "  spec-errors <spec.json> <schema.json>",
  "  assemble-catalog kind= origin= revision= snapshot_key= snapshot_sha256= legacy_game= directories=<tsv> source_revisions=<json or empty> out=<json>",
  "  merge-catalog <run.json> <published.json> <has-revisions:true|false> <out.json>",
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

// The spec against its game's preset.schema.json.
function specErrors(args: readonly string[], files: CliFiles): CliResult {
  const [specFile, schemaFile] = args;
  if (args.length !== 2 || specFile === undefined || schemaFile === undefined) return { code: 2, stdout: [], stderr: [USAGE] };
  const errors = schemaErrors(files.readJson(specFile), files.readJson(schemaFile) as never, "spec");
  return {
    code: errors.length === 0 ? 0 : 1,
    stdout: [`valid=${errors.length === 0}`, `errors=${errors.length}`],
    stderr: errors.map((line) => `error: ${line}`),
  };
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
    case "spec-errors": return specErrors(args, files);
    case "assemble-catalog": return assembleCatalogCommand(args, files);
    case "merge-catalog": return mergeCatalogCommand(args, files);
    case "release-candidates": return releaseCandidatesCommand(args, files);
    case "recover-releases": return recoverReleasesCommand(args, files);
    default: return { code: 2, stdout: [], stderr: [USAGE] };
  }
}
