import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = readFileSync(new URL("../../../.github/workflows/ops-health.yml", import.meta.url), "utf8");
const deploymentWorkflow = readFileSync(new URL("../../../.github/workflows/deploy-vm.yml", import.meta.url), "utf8");

test("the ops health workflow runs every ten minutes, only when enabled, with issue access", () => {
  assert.match(workflow, /cron: "3-59\/10 \* \* \* \*"/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /vars\.OPS_HEALTH_ENABLED == 'true'/);
  assert.match(workflow, /issues: write/);
  assert.match(workflow, /OPS_HEALTH_URL: \$\{\{ vars\.OPS_HEALTH_URL \}\}/);
  assert.match(workflow, /OPS_HEALTH_SECRET: \$\{\{ secrets\.OPS_HEALTH_SECRET \}\}/);
  assert.match(workflow, /scripts\/ops-health\.ts/);
});

test("deployment forwards the ops health secret to the application", () => {
  assert.match(deploymentWorkflow, /OPS_HEALTH_SECRET=\{0\}[\s\S]*secrets\.OPS_HEALTH_SECRET/);
});
