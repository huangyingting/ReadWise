import assert from "node:assert/strict";
import { test } from "node:test";
import { bump, latestVersion, nextRelease, parseVersion } from "./release-version.ts";

test("release versions ignore non-semver tags and sort numerically", () => {
  assert.deepEqual(latestVersion(["v0.9.9", "v0.10.2", "v1.0.0-rc.1", "v0.10.10"]), { major: 0, minor: 10, patch: 10 });
  assert.equal(parseVersion("v01.2.3"), null);
  assert.equal(parseVersion("release-1"), null);
});

test("release bumps major for breaking changes, minor for features, otherwise patch", () => {
  const version = { major: 1, minor: 2, patch: 3 };
  assert.equal(bump(version, ["fix: bug"]), "v1.2.4");
  assert.equal(bump(version, ["feat(api): endpoint"]), "v1.3.0");
  assert.equal(bump(version, ["feat(api)!: endpoint"]), "v2.0.0");
  assert.equal(bump(version, ["chore: migrate\n\nBREAKING CHANGE: schema"]), "v2.0.0");
  assert.equal(bump(null, []), "v0.1.0");
});

test("release is idempotent for a commit already tagged and falls back to patch for divergent history", () => {
  const git = (args: string[]) => {
    if (args[0] === "tag" && args[1] === "--list") return "v0.1.0";
    if (args[0] === "tag" && args[1] === "--points-at") return "v0.1.1";
    throw new Error("unexpected git call");
  };
  assert.equal(nextRelease("sha", git), "v0.1.1");
  const divergent = (args: string[]) => {
    if (args[0] === "tag" && args[1] === "--list") return "v0.1.0";
    if (args[0] === "tag" && args[1] === "--points-at") return "";
    if (args[0] === "merge-base") throw new Error("not ancestor");
    if (args[0] === "show") return "chore: cleanup";
    throw new Error("unexpected git call");
  };
  assert.equal(nextRelease("sha", divergent), "v0.1.1");
});
