/**
 * Route test for `GET /api/v1/me/assignments`: the caller's own assignments,
 * shaped by the contract. The classroom read model is mocked (its PostgreSQL
 * behaviour lives in the classroom DB tests).
 */
process.env.LOG_LEVEL = "error";

import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { getReq, readJson, type RouteHandler } from "./support/route";
import { type AuthState, fullAuthExports } from "./support/auth-mock";

let authState: AuthState = "ok";
let requestedFor: string[] = [];

const ASSIGNMENT = {
  assignmentId: "as1",
  classroomId: "c1",
  classroomName: "Period 2",
  articleId: "a1",
  articleTitle: "Coral",
  title: null,
  points: 10,
  pointsAwarded: null,
  dueDate: new Date("2026-12-20T23:59:59.000Z"),
  instructions: "Read and summarize",
  feedback: null,
  status: "ASSIGNED",
  quizScore: null,
  completedAt: null,
  textSet: null,
  assignedAt: new Date("2026-12-01T00:00:00.000Z"),
};

before(() => {
  mock.module("@/lib/api/auth", { namedExports: fullAuthExports(() => authState) });
  mock.module("@/lib/classroom", {
    namedExports: {
      listAssignmentsForStudent: async (userId: string) => {
        requestedFor.push(userId);
        return [ASSIGNMENT];
      },
    },
  });
});

beforeEach(() => {
  authState = "ok";
  requestedFor = [];
});

async function route() {
  return (await import("@/app/api/v1/me/assignments/route")) as { GET: RouteHandler };
}

test("lists the signed-in learner's assignments", async () => {
  const { GET } = await route();
  const res = await GET(getReq("http://test/api/v1/me/assignments"), undefined);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  const body = await readJson<{ assignments: Array<{ assignmentId: string; dueDate: string }> }>(res);
  assert.equal(body.assignments[0]?.assignmentId, "as1");
  assert.equal(body.assignments[0]?.dueDate, "2026-12-20T23:59:59.000Z");
  assert.deepEqual(requestedFor, ["user-1"]);
});

test("requires a session", async () => {
  authState = "unauth";
  const { GET } = await route();
  const res = await GET(getReq("http://test/api/v1/me/assignments"), undefined);
  assert.equal(res.status, 401);
  assert.deepEqual(requestedFor, []);
});
