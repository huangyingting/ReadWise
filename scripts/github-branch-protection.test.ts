import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("main requires pull requests even with zero approvals and cannot be bypassed", () => {
  const policy = JSON.parse(readFileSync(".github/branch-protection.json", "utf8")) as {
    enforce_admins: boolean;
    required_pull_request_reviews: { required_approving_review_count: number } | null;
    required_status_checks: { strict: boolean; contexts: string[] };
    required_linear_history: boolean;
    allow_force_pushes: boolean;
    allow_deletions: boolean;
  };
  assert.notEqual(policy.required_pull_request_reviews, null);
  assert.equal(policy.required_pull_request_reviews?.required_approving_review_count, 0);
  assert.equal(policy.enforce_admins, true);
  assert.equal(policy.required_status_checks.strict, true);
  assert.deepEqual(policy.required_status_checks.contexts, ["CI summary"]);
  assert.equal(policy.required_linear_history, true);
  assert.equal(policy.allow_force_pushes, false);
  assert.equal(policy.allow_deletions, false);
});
