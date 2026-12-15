import type { ReactNode } from "react";
import { buildUrl, endpoints } from "@readwise/contracts";
import Link from "next/link";
import { requireCapability } from "@/lib/auth/session";
import { CAPABILITIES } from "@/lib/access/rbac";
import {
  getAnalyticsOverview,
  getPlatformBreakdown,
  getRetentionCohorts,
  PLATFORM_EVENTS,
  resolveTimeRange,
  TIME_RANGE_PRESETS,
  parseAnalyticsQuery,
} from "@/lib/analytics/queries";
import { AdminPageHeader, BarChart, BarChartRow, AdminTableWrap } from "@/components/admin";
import { AnalyticsTabs } from "@/components/admin/AnalyticsTabs";
import { RetentionTable } from "@/components/admin/RetentionTable";
import { Card } from "@/components/ui/Card";
import { Metric, MetricStrip } from "@/components/ui";
import { Select } from "@/components/ui/Select";
import { Button, buttonVariants } from "@/components/ui/Button";
import { ENGLISH_LEVELS } from "@/lib/profile/option-registries";
import { CATEGORIES } from "@/lib/taxonomy/categories";

const RETENTION_COHORT_WEEKS = 8;
const FILTER_LABEL_CLASS = "flex flex-col gap-[var(--space-1)] text-[length:var(--type-label)]";
const SECTION_HEADING_CLASS =
  "m-0 font-[family-name:var(--font-display)] font-semibold text-[length:var(--type-section-title)] text-text";
/* Two-up dashboard grid on wide screens so related charts sit side by side. */
const PANEL_GRID_CLASS = "grid gap-[var(--space-4)] xl:grid-cols-2";

const EXPORT_LINKS = [
  { format: "csv", label: "Export CSV" },
  { format: "json", label: "Export JSON" },
] as const;

type SearchParams = {
  days?: string;
  level?: string;
  topic?: string;
};

type AnalyticsOverview = Awaited<ReturnType<typeof getAnalyticsOverview>>;
type ExportFormat = (typeof EXPORT_LINKS)[number]["format"];

function toFunnelBuckets(funnel: AnalyticsOverview["funnel"]) {
  return funnel.map((step) => ({
    key: step.key,
    label: step.label,
    count: step.users,
  }));
}

function toFeatureBuckets(featureUsage: AnalyticsOverview["featureUsage"]) {
  return featureUsage.map((feature) => ({
    key: feature.type,
    label: feature.label,
    count: feature.events,
  }));
}

function buildExportParams(resolvedDays: number, level: string, topic: string) {
  return { days: String(resolvedDays), level: level || undefined, topic: topic || undefined };
}

function getExportHref(format: ExportFormat, params: ReturnType<typeof buildExportParams>): string {
  return buildUrl(endpoints.adminExportAnalytics, { query: { format, ...params } });
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function SectionHeading({ children }: { children: ReactNode }) {
  return <h2 className={SECTION_HEADING_CLASS}>{children}</h2>;
}

export default async function AdminAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireCapability(CAPABILITIES.analyticsView, "/admin/analytics");

  const sp = await searchParams;
  const { days, segment } = parseAnalyticsQuery(sp);
  const level = segment?.level ?? "";
  const topic = segment?.topic ?? "";

  const { since, until, days: resolvedDays } = resolveTimeRange(days);

  const [overview, cohorts, platforms] = await Promise.all([
    getAnalyticsOverview({ since, until, segment }),
    getRetentionCohorts({ weeks: RETENTION_COHORT_WEEKS, segment }),
    getPlatformBreakdown({ since, until, segment }),
  ]);

  const funnelBuckets = toFunnelBuckets(overview.funnel);
  const featureBuckets = toFeatureBuckets(overview.featureUsage);
  const exportParams = buildExportParams(resolvedDays, level, topic);

  return (
    <section className="stack">
      <AdminPageHeader actions={<AnalyticsTabs active="product" />}>
        Analytics
      </AdminPageHeader>

      <form method="get" className="flex flex-wrap items-end gap-[var(--space-2)]">
        <label className={FILTER_LABEL_CLASS}>
          <span className="muted">Time range</span>
          <Select name="days" defaultValue={String(resolvedDays)} selectSize="sm" className="w-auto">
            {TIME_RANGE_PRESETS.map((p) => (
              <option key={p.days} value={p.days}>
                {p.label}
              </option>
            ))}
          </Select>
        </label>
        <label className={FILTER_LABEL_CLASS}>
          <span className="muted">Level</span>
          <Select name="level" defaultValue={level} selectSize="sm" className="w-auto">
            <option value="">All levels</option>
            {ENGLISH_LEVELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </Select>
        </label>
        <label className={FILTER_LABEL_CLASS}>
          <span className="muted">Topic</span>
          <Select name="topic" defaultValue={topic} selectSize="sm" className="w-auto">
            <option value="">All topics</option>
            {CATEGORIES.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.label}
              </option>
            ))}
          </Select>
        </label>
        <Button type="submit" variant="primary" size="sm" className="w-auto">
          Apply
        </Button>
        <div className="ml-auto flex gap-[var(--space-1)]">
          {EXPORT_LINKS.map((link) => (
            <Link
              key={link.format}
              className={buttonVariants({ variant: "ghost", size: "sm" })}
              href={getExportHref(link.format, exportParams)}
              prefetch={false}
            >
              {link.label}
            </Link>
          ))}
        </div>
      </form>

      <p className="m-0 text-[length:var(--type-ui)] text-text-subtle">
        {formatDate(since)} → {formatDate(until)} ·{" "}
        {overview.totals.events} events · {overview.totals.users} users
        {overview.segmentUserCount !== null
          ? ` · segment: ${overview.segmentUserCount} members`
          : ""}
      </p>

      <MetricStrip columns={4} aria-label="Key rates">
        <Metric label="Activation rate" value={`${overview.activation.ratePct}%`} />
        <Metric
          label="Reading completion"
          value={`${overview.readingCompletion.ratePct}%`}
        />
        <Metric label="Study conversion" value={`${overview.studyConversion.ratePct}%`} />
        <Metric label="Total events" value={overview.totals.events} />
      </MetricStrip>

      <SectionHeading>Onboarding → study funnel</SectionHeading>
      <div className={PANEL_GRID_CLASS}>
        <BarChart title="Conversion funnel" buckets={funnelBuckets} />
        <AdminTableWrap ariaLabel="Funnel detail (scrollable)">
          <thead>
            <tr>
              <th>Stage</th>
              <th>Users</th>
              <th>From previous</th>
              <th>From start</th>
            </tr>
          </thead>
          <tbody>
            {overview.funnel.map((s) => (
              <tr key={s.key}>
                <td>{s.label}</td>
                <td>{s.users}</td>
                <td className="muted">{s.conversionFromPrevPct}%</td>
                <td className="muted">{s.conversionFromStartPct}%</td>
              </tr>
            ))}
          </tbody>
        </AdminTableWrap>
      </div>

      <div className={PANEL_GRID_CLASS}>
        <div className="stack">
          <SectionHeading>Conversion rates</SectionHeading>
          <Card>
            <div className="stack">
              <BarChartRow
                label="Activation (onboarded → read)"
                valuenow={overview.activation.ratePct}
                renderValue={`${overview.activation.ratePct}% (${overview.activation.numerator}/${overview.activation.denominator})`}
              />
              <BarChartRow
                label="Reading completion (read → completed)"
                valuenow={overview.readingCompletion.ratePct}
                renderValue={`${overview.readingCompletion.ratePct}% (${overview.readingCompletion.numerator}/${overview.readingCompletion.denominator})`}
              />
              <BarChartRow
                label="Study conversion (saved → returned)"
                valuenow={overview.studyConversion.ratePct}
                renderValue={`${overview.studyConversion.ratePct}% (${overview.studyConversion.numerator}/${overview.studyConversion.denominator})`}
              />
            </div>
          </Card>
        </div>
        <div className="stack">
          <SectionHeading>Feature usage (events)</SectionHeading>
          <BarChart title="Feature usage" buckets={featureBuckets} />
        </div>
      </div>

      <SectionHeading>Web and app</SectionHeading>
      {platforms.length === 0 ? (
        <p className="muted m-0">No activity in this range.</p>
      ) : (
        <AdminTableWrap ariaLabel="Usage by platform (scrollable)">
          <thead>
            <tr>
              <th>Platform</th>
              <th>Active learners</th>
              {PLATFORM_EVENTS.map((event) => (
                <th key={event.key}>{event.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {platforms.map((row) => (
              <tr key={row.client}>
                <td>{row.label}</td>
                <td>{row.activeLearners}</td>
                {PLATFORM_EVENTS.map((event) => (
                  <td key={event.key} className="muted">
                    {row.events[event.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </AdminTableWrap>
      )}

      <SectionHeading>Weekly retention cohorts</SectionHeading>
      <RetentionTable cohorts={cohorts} />
    </section>
  );
}
