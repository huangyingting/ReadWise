import { NextResponse } from "next/server";
import { endpoints } from "@readwise/contracts";
import { defineV1FileRoute } from "@/lib/api/define-route";
import {
  type AnalyticsOverview,
  type RetentionCohort,
  getAnalyticsOverview,
  getRetentionCohorts,
  resolveTimeRange,
  parseAnalyticsQuery,
} from "@/lib/analytics/queries";
import { csvRows } from "@/lib/utils/csv";

type CsvRow = Array<string | number>;

const RETENTION_WEEKS = 8;
const CSV_HEADERS: CsvRow = ["section", "key", "label", "value", "extra"];

function conversionRows(overview: AnalyticsOverview): CsvRow[] {
  const rate = (key: string, label: string, value: AnalyticsOverview["activation"]): CsvRow => [
    "conversion",
    key,
    label,
    `${value.ratePct}%`,
    `${value.numerator}/${value.denominator}`,
  ];
  return [
    rate("activation", "Onboarded → read", overview.activation),
    rate("reading_completion", "Read → completed", overview.readingCompletion),
    rate("study_conversion", "Saved → returned", overview.studyConversion),
  ];
}

function buildCsvRows(overview: AnalyticsOverview, cohorts: RetentionCohort[]): CsvRow[] {
  const rows: CsvRow[] = [CSV_HEADERS];
  for (const s of overview.funnel) rows.push(["funnel", s.key, s.label, s.users, `${s.conversionFromStartPct}%`]);
  rows.push(...conversionRows(overview));
  for (const f of overview.featureUsage) rows.push(["feature_usage", f.type, f.label, f.events, f.users]);
  for (const c of cohorts) {
    for (const cell of c.cells) {
      rows.push(["retention", c.cohortWeek, `week+${cell.offset}`, `${cell.pct}%`, `${cell.count}/${c.size}`]);
    }
  }
  return rows;
}

/**
 * Product analytics aggregates (funnel / conversion / feature usage /
 * retention cohorts) for the requested range and segment, as CSV or JSON.
 */
export const GET = defineV1FileRoute(endpoints.adminExportAnalytics, async ({ query }) => {
  const parsed = parseAnalyticsQuery({ days: query.days, level: query.level, topic: query.topic });
  const { since, until, days } = resolveTimeRange(parsed.days);
  const [overview, cohorts] = await Promise.all([
    getAnalyticsOverview({ since, until, segment: parsed.segment }),
    getRetentionCohorts({ weeks: RETENTION_WEEKS, segment: parsed.segment }),
  ]);

  if (query.format === "json") {
    return NextResponse.json(
      {
        range: { since: since.toISOString(), until: until.toISOString(), days },
        segment: parsed.segment ?? null,
        overview,
        retention: cohorts,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return new NextResponse(csvRows(buildCsvRows(overview, cohorts)), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="analytics-${days}d.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
});
