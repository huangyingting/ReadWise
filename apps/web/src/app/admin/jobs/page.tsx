import Link from "next/link";
import { parsePageParam } from "@/lib/http/search-params";
import { requireCapability } from "@/lib/auth/session";
import { CAPABILITIES } from "@/lib/access/rbac";
import { listAdminJobs, getJobDashboard, type AdminJobRow } from "@/lib/admin/jobs";
import { JobStatus, JobType } from "@prisma/client";
import AdminJobActions from "@/components/admin/AdminJobActions";
import AdminBackfillForm from "@/components/admin/AdminBackfillForm";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Badge, type BadgeProps } from "@/components/ui/Badge";
import {
  Disclosure,
  Metric,
  MetricStrip,
  Section,
  type MetricProps,
} from "@/components/ui";
import {
  AdminPageHeader,
  AdminFilterBar,
  AdminResultCount,
  AdminTableWrap,
  AdminPagination,
} from "@/components/admin";
import { formatDateTime, formatLockAge } from "@/lib/format/display-format";

type SearchParams = {
  status?: string;
  type?: string;
  articleId?: string;
  reason?: string;
  stuck?: string;
  page?: string;
};

const STATUS_VALUES = Object.values(JobStatus);
const TYPE_VALUES = Object.values(JobType);
const TERMINAL = new Set<string>([JobStatus.COMPLETED, JobStatus.DEAD_LETTER]);

function jobActionState(status: AdminJobRow["status"]) {
  const isTerminal = TERMINAL.has(status);
  return {
    canRetry: status === JobStatus.FAILED || status === JobStatus.DEAD_LETTER,
    canCancel: !isTerminal,
    canArchive: isTerminal,
  };
}

function statusVariant(status: string): BadgeProps["variant"] {
  if (status === JobStatus.COMPLETED) return "success";
  if (status === JobStatus.DEAD_LETTER || status === JobStatus.FAILED) return "danger";
  if (status === JobStatus.RUNNING || status === JobStatus.CLAIMED) return "warning";
  return "neutral";
}

function statusMetricTone(status: string, count: number): MetricProps["tone"] {
  if (count === 0) return "default";
  if (status === JobStatus.DEAD_LETTER || status === JobStatus.FAILED) return "danger";
  return "default";
}

function buildHref(sp: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (value !== undefined && value !== "" && !(key === "page" && value === 1)) {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `/admin/jobs?${qs}` : "/admin/jobs";
}

function JobsTable({ jobs }: { jobs: AdminJobRow[] }) {
  return (
    <AdminTableWrap ariaLabel="Jobs table (scrollable)">
      <thead>
        <tr>
          <th>Type / Article</th>
          <th>Status</th>
          <th>Attempts</th>
          <th>Lock age</th>
          <th>Created</th>
          <th>Last error</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {jobs.map((job) => {
          const { canRetry, canCancel, canArchive } = jobActionState(job.status);
          return (
            <tr key={job.id}>
              <td>
                <div className="font-medium">{job.type}</div>
                {job.articleId ? (
                  <Link
                    href={`/admin/articles/${job.articleId}`}
                    className="text-primary-text hover:underline text-[length:var(--text-sm)]"
                  >
                    {job.feature ? `${job.feature} · ` : ""}
                    {job.articleId}
                  </Link>
                ) : (
                  <span className="muted text-[length:var(--text-sm)]">
                    {job.dedupeKey ?? job.id}
                  </span>
                )}
                {job.originRequestId && (
                  <div className="text-[length:var(--text-sm)]">
                    <Link
                      href={`/admin/errors?window=30d&q=${encodeURIComponent(job.originRequestId)}`}
                      className="muted hover:underline"
                      title="Errors from the request that queued this job"
                    >
                      Request <code>{job.originRequestId.slice(0, 8)}</code>
                    </Link>
                  </div>
                )}
              </td>
              <td>
                <Badge variant={statusVariant(job.status)}>{job.status}</Badge>
              </td>
              <td>
                {job.attempts}/{job.maxAttempts}
              </td>
              <td className="muted">{formatLockAge(job.lockAgeMs)}</td>
              <td className="muted">{formatDateTime(job.createdAt)}</td>
              <td className="text-danger-text text-[length:var(--text-sm)]">
                {job.lastError ?? "—"}
              </td>
              <td>
                <AdminJobActions
                  jobId={job.id}
                  canRetry={canRetry}
                  canCancel={canCancel}
                  canArchive={canArchive}
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </AdminTableWrap>
  );
}

export default async function AdminJobsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireCapability(CAPABILITIES.jobsManage, "/admin/jobs");

  const sp = await searchParams;
  const status = (sp.status ?? "").trim();
  const type = (sp.type ?? "").trim();
  const articleId = (sp.articleId ?? "").trim();
  const reason = (sp.reason ?? "").trim();
  const stuck = sp.stuck === "1";
  const page = parsePageParam(sp.page);
  const hasActiveFilters =
    status.length > 0 ||
    type.length > 0 ||
    articleId.length > 0 ||
    reason.length > 0 ||
    stuck;

  const [result, dashboard] = await Promise.all([
    listAdminJobs({ status, type, articleId, failureReason: reason, stuck, page }),
    getJobDashboard(),
  ]);

  return (
    <section className="stack">
      <AdminPageHeader>Jobs</AdminPageHeader>

      <MetricStrip columns={4} aria-label="Job totals">
        <Metric label="Total jobs" value={dashboard.total} />
        {STATUS_VALUES.map((s) => (
          <Metric
            key={s}
            label={s}
            value={dashboard.byStatus[s] ?? 0}
            tone={statusMetricTone(s, dashboard.byStatus[s] ?? 0)}
          />
        ))}
        <Metric
          label="Stuck / locked"
          value={dashboard.stuck}
          tone={dashboard.stuck > 0 ? "warning" : "default"}
        />
      </MetricStrip>

      <Disclosure
        title="Backfill & rebuild"
        description="Enqueue capped jobs to (re)generate derived content"
      >
        <div className="stack">
          <p className="m-0 muted text-[length:var(--type-ui)]">
            Use <strong>Dry run</strong> first to preview the plan. Rebuilds clear cached
            AI content only — never saved words or reading progress.
          </p>
          <AdminBackfillForm />
        </div>
      </Disclosure>

      <AdminFilterBar>
        <Select
          name="status"
          defaultValue={status}
          selectSize="sm"
          className="w-auto"
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          {STATUS_VALUES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <Select
          name="type"
          defaultValue={type}
          selectSize="sm"
          className="w-auto"
          aria-label="Filter by type"
        >
          <option value="">All types</option>
          {TYPE_VALUES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
        <Input
          type="search"
          name="articleId"
          defaultValue={articleId}
          placeholder="Article id…"
          inputSize="sm"
          className="flex-[1_1_180px]"
          aria-label="Filter by article id"
        />
        <Input
          type="search"
          name="reason"
          defaultValue={reason}
          placeholder="Failure reason…"
          inputSize="sm"
          className="flex-[1_1_180px]"
          aria-label="Filter by failure reason"
        />
        <label className="inline-flex items-center gap-[var(--space-1)] text-[length:var(--text-sm)]">
          <input type="checkbox" name="stuck" value="1" defaultChecked={stuck} />
          Stuck only
        </label>
        <Button type="submit" variant="primary" size="sm" className="w-auto">
          Filter
        </Button>
      </AdminFilterBar>

      <AdminResultCount
        total={result.total}
        page={result.page}
        pageSize={result.pageSize}
        noun="jobs"
      />

      {result.jobs.length > 0 && <JobsTable jobs={result.jobs} />}

      {result.jobs.length === 0 && (
        <EmptyState
          title={hasActiveFilters ? "No jobs match these filters" : "No jobs yet"}
          description={
            hasActiveFilters
              ? "Clear filters to return to the full job queue."
              : "Jobs will appear after background processing is enqueued."
          }
          action={
            hasActiveFilters
              ? { label: "Clear filters", href: "/admin/jobs" }
              : undefined
          }
        />
      )}

      <AdminPagination
        page={result.page}
        totalPages={result.totalPages}
        buildHref={(p) =>
          buildHref({
            status,
            type,
            articleId,
            reason,
            stuck: stuck ? 1 : undefined,
            page: p,
          })
        }
      />

      {dashboard.deadLetter.length > 0 && (
        <Section title="Recent dead-letter jobs" density="compact">
          <JobsTable jobs={dashboard.deadLetter} />
        </Section>
      )}
    </section>
  );
}
