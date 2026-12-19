/**
 * Source-level UI tests for classroom lifecycle controls (#1211).
 *
 * Teacher client islands mutate the existing classroom lifecycle endpoints and
 * must use shared primitives for loading/error/retry states.
 */
process.env.LOG_LEVEL = "error";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";

import { buildUrl, endpoints } from "@readwise/contracts";

const WORKTREE = resolve(import.meta.dirname, "..");

function readSrc(relPath: string): string {
  return readFileSync(join(WORKTREE, relPath), "utf8");
}

test("lifecycle endpoints map to the v1 classroom routes", () => {
  assert.equal(buildUrl(endpoints.updateClassroom, { params: { id: "class-1" } }), "/api/v1/classrooms/class-1");
  assert.equal(endpoints.updateClassroom.method, "PATCH");
  assert.equal(endpoints.deleteClassroom.method, "DELETE");
  assert.equal(buildUrl(endpoints.listClassrooms, { query: { archived: "true" } }), "/api/v1/classrooms?archived=true");
});

test("ClassroomSettingsCard wires rename, archive, unarchive, delete, and 409 copy", () => {
  const src = readSrc("src/components/teacher/ClassroomSettingsCard.tsx");

  assert.ok(src.includes('"use client"'), "is a client island");
  assert.ok(src.includes("TeacherFormShell"), "reuses the teacher form shell");
  assert.ok(src.includes("<Card"), "uses Card primitive");
  assert.ok(src.includes("<Field"), "uses Field primitive");
  assert.ok(src.includes("<Input"), "uses Input primitive");
  assert.ok(src.includes("<Button"), "uses Button primitive");
  assert.ok(src.includes("ConfirmAction"), "uses existing confirm primitive");
  assert.ok(src.includes("<PanelError"), "uses shared error primitive");
  assert.ok(src.includes("endpoints.updateClassroom"), "uses the update endpoint");
  assert.ok(src.includes("name: trimmedName"), "renames via { name } body");
  assert.ok(src.includes("body: { archived }"), "archives/unarchives via { archived } body");
  assert.ok(src.includes("endpoints.deleteClassroom"), "deletes via the delete endpoint");
  assert.ok(src.includes("EMPTY_CLASSROOM_DELETE_MESSAGE"), "maps 409 delete conflicts");
  assert.ok(src.includes("Classroom isn't empty — remove students and assignments first."), "has clear 409 copy");
  assert.ok(src.includes("router.refresh()"), "refreshes after lifecycle success");
  assert.ok(src.includes("isArchived ?"), "branches archived classrooms to unarchive-only actions");
});

test("ArchivedClassroomsSection fetches archived classrooms with states and unarchive action", () => {
  const src = readSrc("src/components/teacher/ArchivedClassroomsSection.tsx");

  assert.ok(src.includes('"use client"'), "is a client island");
  assert.ok(src.includes('endpoints.listClassrooms, { query: { archived: "true" } }'), "fetches archived query");
  assert.ok(src.includes("loadArchivedClassrooms"), "has retryable loader");
  assert.ok(src.includes("<PanelLoading"), "uses shared loading primitive");
  assert.ok(src.includes("<PanelEmpty"), "uses shared empty primitive");
  assert.ok(src.includes("<PanelError"), "uses shared error primitive");
  assert.ok(src.includes("<Button"), "uses Button primitive for retry/unarchive");
  assert.ok(src.includes("Retry"), "offers retry on load failure");
  assert.ok(src.includes("body: { archived: false }"), "unarchives via PATCH body");
  assert.ok(src.includes("router.refresh()"), "refreshes after unarchive");
});

test("teacher pages mount classroom lifecycle UI without changing active list behavior", () => {
  const teacherPage = readSrc("src/app/(app)/teacher/page.tsx");
  const detailPage = readSrc("src/app/(app)/teacher/classrooms/[id]/page.tsx");

  assert.ok(teacherPage.includes("ArchivedClassroomsSection"), "teacher dashboard mounts archived recovery");
  assert.ok(teacherPage.includes("listClassroomsForTeacher(userId)"), "active list still uses active query");
  assert.ok(detailPage.includes("ClassroomSettingsCard"), "detail page mounts settings card");
  assert.ok(detailPage.includes("canManageActiveClassroom"), "active-only controls are gated");
  assert.ok(detailPage.includes("archivedAt={classroom.archivedAt?.toISOString() ?? null}"), "passes archived state");
});

for (const rel of [
  "src/components/teacher/ClassroomSettingsCard.tsx",
  "src/components/teacher/ArchivedClassroomsSection.tsx",
]) {
  test(`${rel} is token-driven (no raw hex, no inline font-size/style)`, () => {
    const src = readSrc(rel).replace(/#\d+/g, "");
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src), "must not use a raw hex colour");
    assert.ok(!src.includes("fontSize"), "must not set an inline fontSize");
    assert.ok(!src.includes("style={{"), "must not use inline styles");
  });
}
