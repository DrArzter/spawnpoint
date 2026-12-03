import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Without a domain the panel's CloudFront distribution serves the access API
// under its own paths (ADR-0112). A route outside them would reach the S3
// origin instead, so every route must match one of the distribution's patterns.

const here = dirname(fileURLToPath(import.meta.url));
const handlers = resolve(here, "../src/handlers/api");
const webRoot = resolve(here, "../../infra/terraform-web/web.tf");

async function routePaths(): Promise<string[]> {
  const files = (await readdir(handlers)).filter((name) => name.endsWith("-routes.ts"));
  const paths = new Set<string>();
  for (const file of files) {
    const text = await readFile(join(handlers, file), "utf8");
    for (const match of text.matchAll(/"(?:GET|POST|PUT|PATCH|DELETE) (\/[^"]*)"/g)) paths.add(match[1] ?? "");
  }
  return [...paths].sort();
}

async function cloudFrontPatterns(): Promise<string[]> {
  const text = await readFile(webRoot, "utf8");
  const list = /api_path_patterns = \[([^\]]*)\]/.exec(text)?.[1] ?? "";
  return [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? "");
}

// CloudFront's path pattern: `*` matches any characters, including `/`.
function matches(pattern: string, path: string): boolean {
  const expression = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*");
  return new RegExp(`^${expression}$`).test(path);
}

test("every access API route is served by the panel distribution's API paths", async () => {
  const patterns = await cloudFrontPatterns();
  assert.ok(patterns.length > 0, "terraform-web lists its API path patterns");
  const paths = await routePaths();
  assert.ok(paths.length > 50);
  for (const path of paths) {
    assert.ok(patterns.some((pattern) => matches(pattern, path)), `${path} has no CloudFront API path in infra/terraform-web/web.tf`);
  }
});

test("no API path pattern takes the panel's own files", async () => {
  for (const pattern of await cloudFrontPatterns()) {
    for (const file of ["/", "/index.html", "/assets/index-abc.js", "/email/verify.html", "/menu.png", "/sessions.svg"]) {
      assert.ok(!matches(pattern, file), `${pattern} would send ${file} to the API`);
    }
  }
});
