import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CONFIRM_AFTER_MS,
  INCIDENT_LABEL,
  decideIncidentAction,
  digest,
  lastDigest,
  main,
  probe,
  type ProbeResult,
} from "./ops-health.ts";

type Route = (init: RequestInit | undefined) => { status: number; body?: unknown } | Error;

/** A fetch fake keyed by "METHOD path"; records every call. */
function fakeFetch(routes: Record<string, Route | Route[]>) {
  const calls: Array<{ key: string; init: RequestInit | undefined }> = [];
  const fetchFn = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const key = `${init?.method ?? "GET"} ${url.pathname}${url.search}`;
    calls.push({ key, init });
    const entry = routes[key] ?? routes[`${init?.method ?? "GET"} ${url.pathname}`];
    if (!entry) throw new Error(`unexpected ${key}`);
    const route = Array.isArray(entry) ? (entry.length > 1 ? entry.shift()! : entry[0]!) : entry;
    const result = route(init);
    if (result instanceof Error) throw result;
    return new Response(result.body === undefined ? null : JSON.stringify(result.body), { status: result.status });
  }) as typeof fetch;
  return { fetchFn, calls };
}

const READY = () => ({ status: 200, body: { status: "ready" } });
const summary = (checks: Array<{ key: string; status: string; summary: string }>) => () => ({
  status: 200,
  body: { status: "ok", release: "abc123", checkedAt: "2026-12-15T10:00:00Z", checks },
});
const HEALTHY = summary([{ key: "database", status: "ok", summary: "The database is reachable." }]);

test("probe reports failing checks as problems and warnings separately, with the secret", async () => {
  const { fetchFn, calls } = fakeFetch({
    "GET /api/ready": READY,
    "GET /api/ops/health": summary([
      { key: "worker", status: "fail", summary: "No running worker has reported a heartbeat." },
      { key: "jobs", status: "warn", summary: "2 dead letters in 24 hours." },
      { key: "database", status: "ok", summary: "ok" },
    ]),
  });
  const result = await probe("https://example.test/", "s3cret", fetchFn);
  assert.deepEqual(result.problems, [{ key: "worker", detail: "No running worker has reported a heartbeat." }]);
  assert.deepEqual(result.warnings, [{ key: "jobs", detail: "2 dead letters in 24 hours." }]);
  assert.equal(result.release, "abc123");
  const headers = calls[1]!.init!.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer s3cret");
});

test("probe turns an unready site, a rejected secret, and an unreachable site into problems", async () => {
  let result = await probe(
    "https://example.test",
    "s",
    fakeFetch({ "GET /api/ready": () => ({ status: 503, body: { status: "unavailable" } }), "GET /api/ops/health": () => ({ status: 401 }) }).fetchFn,
  );
  assert.deepEqual(result.problems, [
    { key: "ready", detail: "/api/ready answered HTTP 503 (unavailable)." },
    { key: "summary", detail: "/api/ops/health answered HTTP 401." },
  ]);

  result = await probe(
    "https://example.test",
    "s",
    fakeFetch({ "GET /api/ready": () => new Error("ECONNREFUSED"), "GET /api/ops/health": () => new Error("ECONNREFUSED") }).fetchFn,
  );
  assert.deepEqual(
    result.problems.map((problem) => problem.key),
    ["ready", "summary"],
  );
  assert.match(result.problems[0]!.detail, /did not answer/);
});

const failing = (keys: string[]): ProbeResult => ({
  problems: keys.map((key) => ({ key, detail: `${key} is failing.` })),
  warnings: [],
  release: "abc123",
});
const NOW = new Date("2026-12-15T10:00:00.123Z");

test("a failure with no open incident opens one carrying the problem digest", () => {
  const action = decideIncidentAction(failing(["worker", "ready"]), null, [], "https://run", NOW);
  assert.equal(action.kind, "open");
  if (action.kind !== "open") return;
  assert.equal(action.title, "Production health: worker, ready");
  assert.match(action.body, /- \*\*worker\*\*: worker is failing\./);
  assert.match(action.body, /\[check run\]\(https:\/\/run\)/);
  assert.match(action.body, /<!-- ops-health: ready,worker -->/);
  assert.match(action.body, /2026-12-15T10:00:00Z/);
});

test("an open incident gets a comment only when the problems change", () => {
  const open = { number: 7, body: "x\n<!-- ops-health: ready,worker -->" };
  assert.deepEqual(decideIncidentAction(failing(["worker", "ready"]), open, [], null, NOW), { kind: "none" });

  const changed = decideIncidentAction(failing(["worker"]), open, [], null, NOW);
  assert.equal(changed.kind, "comment");
  assert.match(changed.kind === "comment" ? changed.body : "", /<!-- ops-health: worker -->/);

  // The latest marked comment wins over the issue body.
  assert.deepEqual(decideIncidentAction(failing(["worker"]), open, ["note", "y\n<!-- ops-health: worker -->", "plain"], null, NOW), {
    kind: "none",
  });
});

test("recovery closes the open incident; healthy with none open does nothing", () => {
  const healthy: ProbeResult = { problems: [], warnings: [], release: "abc123" };
  const action = decideIncidentAction(healthy, { number: 7, body: "" }, [], null, NOW);
  assert.equal(action.kind, "close");
  assert.match(action.kind === "close" ? action.body : "", /Recovered: every check passed at 2026-12-15T10:00:00Z\./);
  assert.deepEqual(decideIncidentAction(healthy, null, [], null, NOW), { kind: "none" });
});

test("digest and lastDigest are order-independent and tolerate missing markers", () => {
  assert.equal(digest([{ key: "b", detail: "" }, { key: "a", detail: "" }]), "a,b");
  assert.equal(lastDigest(null, []), null);
  assert.equal(lastDigest("<!-- ops-health: a -->", ["<!-- ops-health: b -->"]), "b");
});

const ENV = {
  OPS_HEALTH_URL: "https://example.test",
  OPS_HEALTH_SECRET: "s",
  GITHUB_TOKEN: "t",
  GITHUB_REPOSITORY: "owner/repo",
  GITHUB_SERVER_URL: "https://github.com",
  GITHUB_RUN_ID: "42",
};
const quiet = { log: () => undefined, error: () => undefined };
const ISSUES = `GET /repos/owner/repo/issues?state=open&labels=${INCIDENT_LABEL}&per_page=10&sort=created&direction=desc`;

test("main confirms a failure after a minute, then opens the incident", async () => {
  const slept: number[] = [];
  const { fetchFn, calls } = fakeFetch({
    "GET /api/ready": [() => ({ status: 502 }), () => ({ status: 502 })],
    "GET /api/ops/health": HEALTHY,
    [ISSUES]: () => ({ status: 200, body: [{ number: 3, body: "", pull_request: {} }] }),
    "POST /repos/owner/repo/labels": () => ({ status: 422, body: { message: "already_exists" } }),
    "POST /repos/owner/repo/issues": () => ({ status: 201, body: {} }),
  });
  assert.equal(await main(ENV, fetchFn, quiet, async (ms) => slept.push(ms)), 0);
  const label = calls.find((call) => call.key === "POST /repos/owner/repo/labels")!;
  assert.equal(JSON.parse(String(label.init!.body)).name, INCIDENT_LABEL, "the label exists before the issue uses it");
  assert.deepEqual(slept, [CONFIRM_AFTER_MS]);
  const created = calls.find((call) => call.key === "POST /repos/owner/repo/issues")!;
  const body = JSON.parse(String(created.init!.body)) as { title: string; labels: string[]; body: string };
  assert.equal(body.title, "Production health: ready");
  assert.deepEqual(body.labels, [INCIDENT_LABEL]);
  assert.match(body.body, /actions\/runs\/42/);
});

test("main ignores a failure that clears on the confirming probe", async () => {
  const { fetchFn, calls } = fakeFetch({
    "GET /api/ready": [() => ({ status: 502 }), READY],
    "GET /api/ops/health": HEALTHY,
    [ISSUES]: () => ({ status: 200, body: [] }),
  });
  assert.equal(await main(ENV, fetchFn, quiet, async () => undefined), 0);
  assert.ok(!calls.some((call) => call.init?.method === "POST"));
});

test("main closes the open incident on recovery", async () => {
  const { fetchFn, calls } = fakeFetch({
    "GET /api/ready": READY,
    "GET /api/ops/health": HEALTHY,
    [ISSUES]: () => ({ status: 200, body: [{ number: 9, body: "<!-- ops-health: worker -->" }] }),
    "GET /repos/owner/repo/issues/9/comments": () => ({ status: 200, body: [] }),
    "POST /repos/owner/repo/issues/9/comments": () => ({ status: 201, body: {} }),
    "PATCH /repos/owner/repo/issues/9": () => ({ status: 200, body: {} }),
  });
  assert.equal(await main(ENV, fetchFn, quiet, async () => undefined), 0);
  const patch = calls.find((call) => call.key === "PATCH /repos/owner/repo/issues/9")!;
  assert.deepEqual(JSON.parse(String(patch.init!.body)), { state: "closed", state_reason: "completed" });
});

test("main fails only when it cannot run", async () => {
  assert.equal(await main({}, fakeFetch({}).fetchFn, quiet, async () => undefined), 1);
  const { fetchFn } = fakeFetch({
    "GET /api/ready": READY,
    "GET /api/ops/health": HEALTHY,
    [ISSUES]: () => ({ status: 403 }),
  });
  await assert.rejects(main(ENV, fetchFn, quiet, async () => undefined), /HTTP 403/);
});
