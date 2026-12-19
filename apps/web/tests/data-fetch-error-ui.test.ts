/**
 * UI wiring tests for explicit data-fetch error + retry states (#1188).
 *
 * These components used to fail closed: reminder preferences rendered nothing on
 * a failed preference fetch and the Offline Library collapsed IndexedDB
 * failures into an empty state. The tests follow the repo source-string
 * convention for client islands, including the contract endpoints they call.
 */
process.env.LOG_LEVEL = "error";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";

const WORKTREE = resolve(import.meta.dirname, "..");

function readSrc(relPath: string): string {
  return readFileSync(join(WORKTREE, relPath), "utf8");
}

test("ReminderPreferencesForm reads and writes the reminder preference endpoints", () => {
  const src = readSrc("src/components/settings/ReminderPreferencesForm.tsx");
  assert.ok(src.includes("endpoints.getReminderPreference"), "loads through the contract endpoint");
  assert.ok(src.includes("endpoints.updateReminderPreference"), "saves through the contract endpoint");
});

test("ReminderPreferencesForm has explicit loading, error, retry, and ready states", () => {
  const src = readSrc("src/components/settings/ReminderPreferencesForm.tsx");
  assert.ok(src.includes("PreferenceLoadState"), "uses an explicit load-state union");
  assert.ok(src.includes('status: "loading"'), "tracks loading");
  assert.ok(src.includes('status: "error"'), "tracks failed fetches separately");
  assert.ok(src.includes('status: "ready"'), "tracks loaded preferences separately");
  assert.ok(src.includes("SkeletonText"), "renders a skeleton while loading");
  assert.ok(src.includes('role="alert"'), "announces load errors");
  assert.ok(src.includes("Retry"), "offers a retry action");
  assert.ok(src.includes("loadPreferences"), "retry re-runs the preferences fetch");
  assert.ok(!src.includes("if (!pref)"), "does not fail closed when the fetch fails");
});

test("OfflineLibraryClient distinguishes loading, IndexedDB errors, empty, and ready states", () => {
  const src = readSrc("src/app/(app)/offline/OfflineLibraryClient.tsx");
  assert.ok(src.includes("OfflineLibraryState"), "uses an explicit load-state union");
  assert.ok(src.includes('status: "loading"'), "tracks loading");
  assert.ok(src.includes('status: "error"'), "tracks IndexedDB read failures separately");
  assert.ok(src.includes('status: "ready"'), "tracks loaded articles separately");
  assert.ok(src.includes("SkeletonText"), "replaces raw Loading text with a skeleton");
  assert.ok(src.includes("Offline library couldn't load"), "renders a distinct error copy");
  assert.ok(src.includes('role="alert"'), "announces the error state");
  assert.ok(src.includes("Retry"), "offers a retry action");
  assert.ok(src.includes("loadOfflineArticles"), "retry re-runs the IndexedDB read");
  assert.ok(!src.includes(".catch(() => setArticles([]))"), "does not collapse read errors to empty");
  assert.ok(!src.includes("Loading…"), "does not use raw loading text");
});

test("ReadingPlacementCard no longer fails closed on placement fetch errors", () => {
  const src = readSrc("src/components/placement/ReadingPlacementCard.tsx");
  assert.ok(src.includes("loadError"), "tracks load failure separately from unavailable");
  assert.ok(src.includes("Placement couldn&apos;t load"), "renders a placement fetch error");
  assert.ok(src.includes('role="alert"'), "announces the placement fetch error");
  assert.ok(src.includes("Retry"), "offers a retry action");
  assert.ok(src.includes("loadPlacement"), "retry re-runs the placement fetch");
});

for (const rel of [
  "src/components/settings/ReminderPreferencesForm.tsx",
  "src/app/(app)/offline/OfflineLibraryClient.tsx",
]) {
  test(`${rel} is token-driven (no raw hex, no inline font-size/style)`, () => {
    const src = readSrc(rel).replace(/#\d+/g, "");
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src), "must not use a raw hex colour");
    assert.ok(!src.includes("fontSize"), "must not set an inline fontSize");
    assert.ok(!src.includes("style={{"), "must not use inline styles");
  });
}
