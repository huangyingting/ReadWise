/**
 * Scheduled production check (#1342), run by `.github/workflows/ops-health.yml`
 * from outside the VM:
 *
 * 1. probes the public `/api/ready` and the bearer-authenticated
 *    `/api/ops/health` summary;
 * 2. turns failures into problems (`warn` checks are reported but never page);
 * 3. keeps one open GitHub issue labelled `ops-incident`: opens it when
 *    something fails, comments when the set of problems changes, and closes it
 *    with a comment once everything is healthy again.
 *
 * Environment: OPS_HEALTH_URL (site origin), OPS_HEALTH_SECRET, GITHUB_TOKEN,
 * GITHUB_REPOSITORY, and optionally GITHUB_SERVER_URL / GITHUB_RUN_ID for the
 * run link. Nothing it posts carries user content: the summary has none.
 */
import { pathToFileURL } from "node:url";

export const INCIDENT_LABEL = "ops-incident";

/** What an incident issue is about: its label, title, and where to triage it. */
export type IncidentKind = {
  label: string;
  /** Issue title prefix, followed by the failing problem keys. */
  title: string;
  /** "health check", "backup check": used in the issue text. */
  check: string;
  triage: string;
};

export const OPS_INCIDENT: IncidentKind = {
  label: INCIDENT_LABEL,
  title: "Production health",
  check: "health check",
  triage: "docs/operations/incident-response.md",
};
const DIGEST_MARKER = /<!-- ops-health: ([^>]*) -->/;
const PROBE_TIMEOUT_MS = 20_000;
/** A failing probe is repeated once after this long, so a deploy's restart is not an incident. */
export const CONFIRM_AFTER_MS = 60_000;

type CheckStatus = "ok" | "warn" | "fail";
export type SummaryCheck = { key: string; status: CheckStatus; summary: string };
export type OpsSummary = { status: CheckStatus; release: string; checkedAt: string; checks: SummaryCheck[] };

/** One thing that is wrong; `key` identifies it across runs. */
export type Problem = { key: string; detail: string };

/** `release` names the deployed release; `note` replaces that line for other checks. */
export type ProbeResult = { problems: Problem[]; warnings: Problem[]; release: string | null; note?: string };

export type Issue = { number: number; body: string | null };

export type IncidentAction =
  | { kind: "none" }
  | { kind: "open"; title: string; body: string }
  | { kind: "comment"; issue: number; body: string }
  | { kind: "close"; issue: number; body: string };

type Fetch = typeof fetch;

async function fetchJson(fetchFn: Fetch, url: string, init: RequestInit = {}): Promise<{ status: number; json: unknown }> {
  const response = await fetchFn(url, { ...init, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    // a non-JSON body (a proxy error page) is still a status to report
  }
  return { status: response.status, json };
}

/** Probes readiness and the summary; a probe that cannot run is itself a problem. */
export async function probe(baseUrl: string, secret: string, fetchFn: Fetch = fetch): Promise<ProbeResult> {
  const problems: Problem[] = [];
  const warnings: Problem[] = [];
  let release: string | null = null;
  const origin = baseUrl.replace(/\/+$/, "");

  try {
    const ready = await fetchJson(fetchFn, `${origin}/api/ready`);
    const status = (ready.json as { status?: string } | null)?.status;
    if (ready.status !== 200 || status !== "ready") {
      problems.push({ key: "ready", detail: `/api/ready answered HTTP ${ready.status}${status ? ` (${status})` : ""}.` });
    }
  } catch {
    problems.push({ key: "ready", detail: "/api/ready did not answer (site unreachable or timed out)." });
  }

  try {
    const health = await fetchJson(fetchFn, `${origin}/api/ops/health`, { headers: { authorization: `Bearer ${secret}` } });
    if (health.status !== 200) {
      problems.push({ key: "summary", detail: `/api/ops/health answered HTTP ${health.status}.` });
    } else {
      const summary = health.json as OpsSummary;
      release = summary.release;
      for (const check of summary.checks) {
        if (check.status === "fail") problems.push({ key: check.key, detail: check.summary });
        if (check.status === "warn") warnings.push({ key: check.key, detail: check.summary });
      }
    }
  } catch {
    problems.push({ key: "summary", detail: "/api/ops/health did not answer (site unreachable or timed out)." });
  }

  return { problems, warnings, release };
}

/** Stable identity of a set of problems, stored in the issue so the next run can compare. */
export function digest(problems: Problem[]): string {
  return problems
    .map((problem) => problem.key)
    .sort()
    .join(",");
}

/** The digest recorded last on the incident (its latest comment with a marker, else its body). */
export function lastDigest(issueBody: string | null, comments: string[]): string | null {
  for (const text of [...comments].reverse()) {
    const match = DIGEST_MARKER.exec(text);
    if (match) return match[1]!;
  }
  return DIGEST_MARKER.exec(issueBody ?? "")?.[1] ?? null;
}

function footer(result: ProbeResult, runUrl: string | null): string {
  const context = result.note ?? `Release: \`${result.release ?? "unknown"}\``;
  return `${context}${runUrl ? ` · [check run](${runUrl})` : ""}`;
}

function report(result: ProbeResult, runUrl: string | null): string {
  const lines = result.problems.map((problem) => `- **${problem.key}**: ${problem.detail}`);
  const warnings = result.warnings.map((warning) => `- ${warning.key}: ${warning.detail}`);
  return [
    ...lines,
    ...(warnings.length > 0 ? ["", "Also warning:", ...warnings] : []),
    "",
    footer(result, runUrl),
    "",
    `<!-- ops-health: ${digest(result.problems)} -->`,
  ].join("\n");
}

/** What to do with the incident issue given this run's result. */
export function decideIncidentAction(
  result: ProbeResult,
  open: Issue | null,
  openComments: string[],
  runUrl: string | null,
  now: Date = new Date(),
  kind: IncidentKind = OPS_INCIDENT,
): IncidentAction {
  const at = now.toISOString().replace(/\.\d+Z$/, "Z");
  if (result.problems.length === 0) {
    if (!open) return { kind: "none" };
    return {
      kind: "close",
      issue: open.number,
      body: [`Recovered: every check passed at ${at}.`, "", footer(result, runUrl)].join("\n"),
    };
  }
  if (!open) {
    return {
      kind: "open",
      title: `${kind.title}: ${result.problems.map((problem) => problem.key).join(", ")}`,
      body: [`The scheduled ${kind.check} found problems at ${at}.`, "", report(result, runUrl), "", `Triage: ${kind.triage}`].join("\n"),
    };
  }
  if (lastDigest(open.body, openComments) === digest(result.problems)) return { kind: "none" };
  return { kind: "comment", issue: open.number, body: [`The problems changed at ${at}.`, "", report(result, runUrl)].join("\n") };
}

// ---- GitHub ------------------------------------------------------------------------

export type GitHub = {
  openIncident: () => Promise<Issue | null>;
  comments: (issue: number) => Promise<string[]>;
  apply: (action: IncidentAction) => Promise<void>;
};

export function gitHubClient(repository: string, token: string, fetchFn: Fetch = fetch, kind: IncidentKind = OPS_INCIDENT): GitHub {
  const api = `https://api.github.com/repos/${repository}`;
  const headers = {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "x-github-api-version": "2022-11-28",
    "content-type": "application/json",
  };
  async function call(path: string, init: RequestInit = {}, allowStatus?: number): Promise<unknown> {
    const response = await fetchFn(`${api}${path}`, { ...init, headers });
    if (response.status === allowStatus) return null;
    if (!response.ok) throw new Error(`GitHub ${init.method ?? "GET"} ${path} failed: HTTP ${response.status}`);
    return response.status === 204 ? null : response.json();
  }
  return {
    async openIncident() {
      const issues = (await call(`/issues?state=open&labels=${kind.label}&per_page=10&sort=created&direction=desc`)) as Array<
        Issue & { pull_request?: unknown }
      >;
      const issue = issues.find((candidate) => !candidate.pull_request);
      return issue ? { number: issue.number, body: issue.body } : null;
    },
    async comments(issue) {
      const comments = (await call(`/issues/${issue}/comments?per_page=100`)) as Array<{ body: string | null }>;
      return comments.map((comment) => comment.body ?? "");
    },
    async apply(action) {
      if (action.kind === "open") {
        // The label is how later runs find the open incident; 422 means it exists.
        await call(
          "/labels",
          { method: "POST", body: JSON.stringify({ name: kind.label, color: "d73a4a", description: `Opened and closed by the scheduled ${kind.check}` }) },
          422,
        );
        await call("/issues", { method: "POST", body: JSON.stringify({ title: action.title, body: action.body, labels: [kind.label] }) });
      } else if (action.kind === "comment" || action.kind === "close") {
        await call(`/issues/${action.issue}/comments`, { method: "POST", body: JSON.stringify({ body: action.body }) });
        if (action.kind === "close") {
          await call(`/issues/${action.issue}`, { method: "PATCH", body: JSON.stringify({ state: "closed", state_reason: "completed" }) });
        }
      }
    },
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function main(
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: Fetch = fetch,
  log: Pick<Console, "log" | "error"> = console,
  sleep: (ms: number) => Promise<unknown> = wait,
): Promise<number> {
  const { OPS_HEALTH_URL, OPS_HEALTH_SECRET, GITHUB_TOKEN, GITHUB_REPOSITORY } = env;
  if (!OPS_HEALTH_URL || !OPS_HEALTH_SECRET || !GITHUB_TOKEN || !GITHUB_REPOSITORY) {
    log.error("OPS_HEALTH_URL, OPS_HEALTH_SECRET, GITHUB_TOKEN, and GITHUB_REPOSITORY are required.");
    return 1;
  }
  const runUrl = env.GITHUB_SERVER_URL && env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null;

  let result = await probe(OPS_HEALTH_URL, OPS_HEALTH_SECRET, fetchFn);
  if (result.problems.length > 0) {
    await sleep(CONFIRM_AFTER_MS);
    result = await probe(OPS_HEALTH_URL, OPS_HEALTH_SECRET, fetchFn);
  }
  const github = gitHubClient(GITHUB_REPOSITORY, GITHUB_TOKEN, fetchFn);
  const open = await github.openIncident();
  const comments = open ? await github.comments(open.number) : [];
  const action = decideIncidentAction(result, open, comments, runUrl);
  await github.apply(action);

  for (const problem of result.problems) log.log(`FAIL ${problem.key}: ${problem.detail}`);
  for (const warning of result.warnings) log.log(`WARN ${warning.key}: ${warning.detail}`);
  log.log(`Incident action: ${action.kind}${"issue" in action ? ` #${action.issue}` : ""}`);
  // Production problems are reported through the incident issue; the run only
  // fails when the check itself cannot run, so a long incident does not also
  // send a failed-run email every ten minutes.
  return 0;
}

const entrypoint = process.argv[1];
if (entrypoint && import.meta.url === pathToFileURL(entrypoint).href) {
  process.exitCode = await main();
}
