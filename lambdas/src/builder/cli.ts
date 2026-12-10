/*
 * The release and preset-catalog builders' rules (ADR-0116), called from their
 * shell scripts through lambdas/tools/builder-cli.ts. The scripts only fetch,
 * hash and upload; each rule they apply lives here once, with unit tests.
 *
 * A command prints `key=value` lines on standard output, the same keys on every
 * branch, and its errors on standard error.
 */

import { schemaErrors } from "../domain/json-schema.ts";

export interface CliResult {
  readonly code: number;
  readonly stdout: readonly string[];
  readonly stderr: readonly string[];
}

export interface CliFiles {
  readJson(path: string): unknown;
}

const USAGE = "usage: builder-cli <command> [arguments]\ncommands:\n  spec-errors <spec.json> <schema.json>";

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

export function runBuilderCli(argv: readonly string[], files: CliFiles): CliResult {
  const [command, ...args] = argv;
  switch (command) {
    case "spec-errors": return specErrors(args, files);
    default: return { code: 2, stdout: [], stderr: [USAGE] };
  }
}
