// The builders' rules for their shell scripts (lambdas/src/builder/cli.ts).
// CodeBuild runs the bundle that lambdas/scripts/build.sh writes to
// lambdas/dist/builder-cli/builder-cli.mjs; it needs no dependency.
//
//   node lambdas/dist/builder-cli/builder-cli.mjs <command> [arguments]

import { readFileSync, writeFileSync } from "node:fs";

import { runBuilderCli } from "../src/builder/cli.ts";

let result;
try {
  result = runBuilderCli(process.argv.slice(2), {
    readJson: (path) => JSON.parse(readFileSync(path, "utf8")),
    readText: (path) => readFileSync(path, "utf8"),
    writeText: (path, text) => writeFileSync(path, text),
    writeJson: (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`),
  });
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exit(2);
}
for (const line of result.stdout) console.log(line);
for (const line of result.stderr) console.error(line);
process.exit(result.code);
