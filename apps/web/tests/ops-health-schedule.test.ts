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

test("a failing nightly CI run keeps one nightly-failure issue open until a green night", () => {
  const ci = readFileSync(new URL("../../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const job = ci.slice(ci.indexOf("  nightly-tracker:"));
  assert.match(job, /if: \$\{\{ always\(\) && github\.event_name == 'schedule' \}\}/);
  assert.match(job, /needs: \[[^\]]*e2e-ui-audit[^\]]*\]/, "the full UI audit, which only runs nightly, is tracked");
  assert.match(job, /issues: write/);
  assert.match(job, /gh issue create --title "Nightly CI failing/);
  assert.match(job, /gh issue close "\$open"/);
});

test("the backup check runs daily after WebStack's backup, with the production identity and read-only VM commands", () => {
  const backup = readFileSync(new URL("../../../.github/workflows/backup-check.yml", import.meta.url), "utf8");
  assert.match(backup, /cron: "17 21 \* \* \*"/, "two hours after the 19:00 UTC backup");
  assert.match(backup, /vars\.BACKUP_CHECK_ENABLED == 'true'/);
  assert.match(backup, /environment: production/);
  assert.match(backup, /id-token: write/);
  assert.match(backup, /issues: write/);
  assert.match(backup, /last-success\.json/);
  assert.match(backup, /systemctl is-failed webstack-backup\.service/);
  assert.doesNotMatch(backup, /systemctl (start|restart|stop)|rm -|psql/, "the VM script only reads");
  assert.match(backup, /if: \$\{\{ !cancelled\(\) \}\}/, "an unreachable VM is still reported");
  assert.match(backup, /scripts\/backup-check\.ts/);
});
