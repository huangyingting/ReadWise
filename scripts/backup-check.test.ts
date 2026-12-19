import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { BACKUP_INCIDENT, evaluateBackup, main, parseBackupStatus, STALE_AFTER_MS } from "./backup-check.ts";

const NOW = new Date("2026-12-16T21:17:00Z");
const encode = (record: unknown) => Buffer.from(JSON.stringify(record)).toString("base64");
const runCommandOutput = (encoded: string, state: string) => `Enable succeeded: \n[stdout]\nBACKUP_STATUS ${encoded} ${state}\n\n[stderr]\n`;
const RECENT = { last_success: "2026-12-16T19:02:59.038648+00:00", daily: "daily/2026-12-17.sql.gz" };

test("the VM's Run Command output parses into the last backup and the unit state", () => {
  assert.deepEqual(parseBackupStatus(runCommandOutput(encode(RECENT), "inactive")), {
    lastSuccess: new Date("2026-12-16T19:02:59.038Z"),
    daily: "daily/2026-12-17.sql.gz",
    unitState: "inactive",
  });
  assert.deepEqual(parseBackupStatus(runCommandOutput("-", "failed")), { lastSuccess: null, daily: null, unitState: "failed" });
  assert.deepEqual(parseBackupStatus(runCommandOutput("bm90IGpzb24=", "active")), { lastSuccess: null, daily: null, unitState: "active" });
  assert.equal(parseBackupStatus("ERROR: (AuthorizationFailed)"), null);
});

test("a recent, successful backup is healthy", () => {
  const result = evaluateBackup(parseBackupStatus(runCommandOutput(encode(RECENT), "inactive")), NOW);
  assert.deepEqual(result.problems, []);
  assert.equal(result.note, "Last successful backup: 2026-12-16T19:02:59Z (`daily/2026-12-17.sql.gz`)");
});

test("a failed unit, a stale backup, a missing record, and an unreachable VM are problems", () => {
  const stale = { last_success: new Date(NOW.getTime() - STALE_AFTER_MS - 3_600_000).toISOString() };
  assert.deepEqual(
    evaluateBackup(parseBackupStatus(runCommandOutput(encode(stale), "failed")), NOW).problems.map((problem) => problem.key),
    ["failed", "stale"],
  );
  assert.match(evaluateBackup(parseBackupStatus(runCommandOutput(encode(stale), "inactive")), NOW).problems[0]!.detail, /27 hours ago/);
  assert.deepEqual(
    evaluateBackup(parseBackupStatus(runCommandOutput("-", "inactive")), NOW).problems.map((problem) => problem.key),
    ["missing"],
  );
  assert.deepEqual(
    evaluateBackup(null, NOW).problems.map((problem) => problem.key),
    ["unreachable"],
  );
});

function fakeGitHub(openIssues: unknown[]) {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  const fetchFn = (async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const method = init?.method ?? "GET";
    calls.push({ method, path: `${url.pathname}${url.search}`, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (method === "GET" && url.pathname.endsWith("/issues")) return new Response(JSON.stringify(openIssues), { status: 200 });
    if (method === "GET" && url.pathname.endsWith("/comments")) return new Response("[]", { status: 200 });
    return new Response("{}", { status: 201 });
  }) as typeof fetch;
  return { fetchFn, calls };
}

const quiet = { log: () => undefined, error: () => undefined };

function statusFile(content: string): string {
  const file = join(mkdtempSync(join(tmpdir(), "backup-check-")), "status.txt");
  writeFileSync(file, content);
  return file;
}

test("main opens one backup-incident issue when the backup failed, under its own label", async () => {
  const { fetchFn, calls } = fakeGitHub([]);
  const env = { BACKUP_STATUS_FILE: statusFile(runCommandOutput("-", "failed")), GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "o/r" };
  assert.equal(await main(env, fetchFn, quiet, NOW), 0);
  assert.equal(calls[0]!.path, `/repos/o/r/issues?state=open&labels=${BACKUP_INCIDENT.label}&per_page=10&sort=created&direction=desc`);
  const created = calls.find((call) => call.method === "POST" && call.path === "/repos/o/r/issues")!.body as { title: string; labels: string[]; body: string };
  assert.equal(created.title, "Database backup: failed, missing");
  assert.deepEqual(created.labels, ["backup-incident"]);
  assert.match(created.body, /Triage: docs\/platform\/database-runbooks\.md#postgresql-backup/);
});

test("main closes the backup incident once a fresh backup exists, and fails only when it cannot run", async () => {
  const { fetchFn, calls } = fakeGitHub([{ number: 4, body: "<!-- ops-health: failed,missing -->" }]);
  const env = { BACKUP_STATUS_FILE: statusFile(runCommandOutput(encode(RECENT), "inactive")), GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "o/r" };
  assert.equal(await main(env, fetchFn, quiet, NOW), 0);
  assert.ok(calls.some((call) => call.method === "PATCH" && call.path === "/repos/o/r/issues/4"));

  const unreadable = { BACKUP_STATUS_FILE: "/nonexistent/status.txt", GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "o/r" };
  const { fetchFn: fetch2, calls: calls2 } = fakeGitHub([]);
  await main(unreadable, fetch2, quiet, NOW);
  assert.match((calls2.find((call) => call.path === "/repos/o/r/issues" && call.method === "POST")!.body as { title: string }).title, /unreachable/);

  assert.equal(await main({}, fetchFn, quiet, NOW), 1);
});
