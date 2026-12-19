/**
 * Writes docs/platform/openapi-v1.json from packages/contracts.
 *
 * Usage (from repo root):
 *   npm run openapi           # regenerate
 *   npm run openapi -- --check  # fail when the committed document is stale
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOpenApiDocument, CONTRACT_VERSION, endpointList } from "../src/index.ts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const OPENAPI_PATH = join(REPO_ROOT, "docs", "platform", "openapi-v1.json");

/** The serialized document, with a trailing newline. */
export function renderOpenApi(): string {
  return `${JSON.stringify(buildOpenApiDocument(endpointList, { version: CONTRACT_VERSION }), null, 2)}\n`;
}

type Deps = {
  read: (path: string) => string;
  write: (path: string, content: string) => void;
  log: (message: string) => void;
};

export const defaultDeps: Deps = {
  read: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return "";
    }
  },
  write: (path, content) => writeFileSync(path, content),
  log: (message) => console.log(message),
};

export function main(argv: string[] = process.argv.slice(2), deps: Deps = defaultDeps): number {
  const fresh = renderOpenApi();
  const current = deps.read(OPENAPI_PATH);
  if (current === fresh) {
    deps.log("✓ docs/platform/openapi-v1.json is up to date");
    return 0;
  }
  if (argv.includes("--check")) {
    deps.log("✗ docs/platform/openapi-v1.json is stale; run npm run openapi");
    return 1;
  }
  deps.write(OPENAPI_PATH, fresh);
  deps.log("✓ wrote docs/platform/openapi-v1.json");
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
