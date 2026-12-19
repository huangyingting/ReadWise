/**
 * Daily production backup check, run by `.github/workflows/backup-check.yml`.
 *
 * WebStack backs up the VM's PostgreSQL once a day and, when that fails, only
 * writes to the VM's journal. The workflow reads the backup status on the VM
 * through Run Command (the production deploy identity, read-only commands) and
 * passes the output here, which keeps one `backup-incident` issue open while
 * the backup is failing or stale and closes it once a fresh backup exists.
 *
 * Environment: BACKUP_STATUS_FILE (the Run Command output), GITHUB_TOKEN,
 * GITHUB_REPOSITORY, and optionally GITHUB_SERVER_URL / GITHUB_RUN_ID.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { decideIncidentAction, gitHubClient, type IncidentKind, type Problem, type ProbeResult } from "./ops-health.ts";

/** A daily backup older than this (a day plus slack for the timer's delay) is stale. */
export const STALE_AFTER_MS = 26 * 60 * 60_000;

export const BACKUP_INCIDENT: IncidentKind = {
  label: "backup-incident",
  title: "Database backup",
  check: "backup check",
  triage: "docs/platform/database-runbooks.md#postgresql-backup",
};

/** What the VM reported: `BACKUP_STATUS <base64 last-success.json | -> <systemctl is-failed state>`. */
export type BackupStatus = { lastSuccess: Date | null; daily: string | null; unitState: string };

const MARKER = /BACKUP_STATUS (\S+) (\S+)/;

export function parseBackupStatus(output: string): BackupStatus | null {
  const match = MARKER.exec(output);
  if (!match) return null;
  const [, encoded, unitState] = match;
  if (encoded === "-") return { lastSuccess: null, daily: null, unitState: unitState! };
  try {
    const record = JSON.parse(Buffer.from(encoded!, "base64").toString("utf8")) as { last_success?: string; daily?: string };
    const lastSuccess = record.last_success ? new Date(record.last_success) : null;
    return {
      lastSuccess: lastSuccess && !Number.isNaN(lastSuccess.getTime()) ? lastSuccess : null,
      daily: record.daily ?? null,
      unitState: unitState!,
    };
  } catch {
    return { lastSuccess: null, daily: null, unitState: unitState! };
  }
}

function hours(ms: number): string {
  return `${Math.round(ms / 3_600_000)} hours`;
}

export function evaluateBackup(status: BackupStatus | null, now: Date = new Date()): ProbeResult {
  if (!status) {
    return {
      problems: [{ key: "unreachable", detail: "Could not read the backup status from the VM (Run Command failed or the VM is down)." }],
      warnings: [],
      release: null,
      note: "Backup status: unknown",
    };
  }
  const problems: Problem[] = [];
  if (status.unitState === "failed") {
    problems.push({ key: "failed", detail: "The last `webstack-backup.service` run failed; see `journalctl -u webstack-backup.service` on the VM." });
  }
  if (!status.lastSuccess) {
    problems.push({ key: "missing", detail: "No successful backup is recorded on the VM (`/var/lib/webstack-backup/last-success.json`)." });
  } else if (now.getTime() - status.lastSuccess.getTime() > STALE_AFTER_MS) {
    problems.push({ key: "stale", detail: `The last successful backup was ${hours(now.getTime() - status.lastSuccess.getTime())} ago.` });
  }
  const note = status.lastSuccess
    ? `Last successful backup: ${status.lastSuccess.toISOString().replace(/\.\d+Z$/, "Z")}${status.daily ? ` (\`${status.daily}\`)` : ""}`
    : "Last successful backup: none recorded";
  return { problems, warnings: [], release: null, note };
}

export async function main(
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
  log: Pick<Console, "log" | "error"> = console,
  now: Date = new Date(),
): Promise<number> {
  const { BACKUP_STATUS_FILE, GITHUB_TOKEN, GITHUB_REPOSITORY } = env;
  if (!BACKUP_STATUS_FILE || !GITHUB_TOKEN || !GITHUB_REPOSITORY) {
    log.error("BACKUP_STATUS_FILE, GITHUB_TOKEN, and GITHUB_REPOSITORY are required.");
    return 1;
  }
  let output = "";
  try {
    output = readFileSync(BACKUP_STATUS_FILE, "utf8");
  } catch {
    // An unreadable file is the same as an unreachable VM.
  }
  const result = evaluateBackup(parseBackupStatus(output), now);
  const runUrl = env.GITHUB_SERVER_URL && env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null;
  const github = gitHubClient(GITHUB_REPOSITORY, GITHUB_TOKEN, fetchFn, BACKUP_INCIDENT);
  const open = await github.openIncident();
  const comments = open ? await github.comments(open.number) : [];
  const action = decideIncidentAction(result, open, comments, runUrl, now, BACKUP_INCIDENT);
  await github.apply(action);

  for (const problem of result.problems) log.log(`FAIL ${problem.key}: ${problem.detail}`);
  log.log(result.note ?? "");
  log.log(`Incident action: ${action.kind}${"issue" in action ? ` #${action.issue}` : ""}`);
  // Problems are reported through the incident issue; the run fails only when it cannot run.
  return 0;
}

const entrypoint = process.argv[1];
if (entrypoint && import.meta.url === pathToFileURL(entrypoint).href) {
  process.exitCode = await main();
}
