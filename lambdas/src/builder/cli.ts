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
import { recoverReleases, type FoundRelease } from "./release-recovery.ts";

export interface CliResult {
  readonly code: number;
  readonly stdout: readonly string[];
  readonly stderr: readonly string[];
}

export interface CliFiles {
  readJson(path: string): unknown;
  writeJson(path: string, value: unknown): void;
}

const USAGE = "usage: builder-cli <command> [arguments]\ncommands:\n  spec-errors <spec.json> <schema.json>\n  merge-catalog <run.json> <published.json> <has-revisions:true|false> <out.json>\n  recover-releases <catalog.json> <found.json> <out.json>";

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

// Every release with a manifest is listed (release-recovery.ts). found.json is
// the array of manifests the script found and checked.
function recoverReleasesCommand(args: readonly string[], files: CliFiles): CliResult {
  const [catalogFile, foundFile, outFile] = args;
  if (args.length !== 3 || catalogFile === undefined || foundFile === undefined || outFile === undefined) return usage();
  const catalog = files.readJson(catalogFile) as Catalog;
  const found = files.readJson(foundFile);
  if (!Array.isArray(found)) return { code: 1, stdout: ["result=invalid", "recovered=0"], stderr: ["error: the found releases are not a list"] };
  files.writeJson(outFile, recoverReleases(catalog, found as FoundRelease[]));
  return { code: 0, stdout: ["result=recovered", `recovered=${found.filter((release: FoundRelease) => !release.listed).length}`], stderr: [] };
}

export function runBuilderCli(argv: readonly string[], files: CliFiles): CliResult {
  const [command, ...args] = argv;
  switch (command) {
    case "spec-errors": return specErrors(args, files);
    case "merge-catalog": return mergeCatalogCommand(args, files);
    case "recover-releases": return recoverReleasesCommand(args, files);
    default: return { code: 2, stdout: [], stderr: [USAGE] };
  }
}
