# contract

The types that the API sends and both sides check, written once. The Lambdas and the panel import these files.

- The files are plain TypeScript: no `node:` module, no AWS SDK, no DOM and no React, so both builds accept them.
  `lambdas/test/contract-purity.test.ts` enforces this.
- An import between files here carries the `.ts` extension.
- JSON on the wire uses camelCase keys ([AGENTS.md](../AGENTS.md#data-formats-and-names)).

One file per area of the API (`access.ts`, `control-plane.ts`, `operations.ts`, `errors.ts` and so on). Each file
says what it holds in its first comment.
