/**
 * Unit tests for the /admin/security audit-log + event-filter UI wiring (#1143).
 *
 * The page previously rendered only posture StatCards + a STATIC, unfiltered
 * list of the 100 most-recent in-process security events; two backing routes
 * (`GET /api/v1/admin/security/events` with type/severity filters, and the durable
 * `GET /api/v1/admin/audit-logs`) were unsurfaced. This adds two client islands —
 * `AdminSecurityEventsPanel` and `AdminAuditLogPanel` — modelled on
 * DeletedArticleQueue.
 *
 * No jsdom / real DOM: the pure query builders and the contract URLs they
 * produce are asserted directly; the islands are verified by source-string.
 * Backend behaviour stays covered by the route tests.
 */
process.env.LOG_LEVEL = "error";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";

import {
  DEFAULT_SECURITY_EVENTS_LIMIT,
  MAX_SECURITY_EVENTS_LIMIT,
  SECURITY_SEVERITIES,
  securityEventsQuery,
  severityBadgeVariant,
} from "@/lib/admin/security/events-ui";
import {
  DEFAULT_AUDIT_PAGE_SIZE,
  MAX_AUDIT_PAGE_SIZE,
  auditLogQuery,
} from "@/lib/admin/security/audit-log-ui";
import { buildUrl, endpoints } from "@readwise/contracts";

const WORKTREE = resolve(import.meta.dirname, "..");

function readSrc(relPath: string): string {
  return readFileSync(join(WORKTREE, relPath), "utf8");
}

const eventsUrl = (filters: Parameters<typeof securityEventsQuery>[0]) =>
  buildUrl(endpoints.adminListSecurityEvents, { query: securityEventsQuery(filters) });
const auditUrl = (filters: Parameters<typeof auditLogQuery>[0]) =>
  buildUrl(endpoints.adminListAuditLogs, { query: auditLogQuery(filters) });

// ---------------------------------------------------------------------------
// Pure query builders (the queries the islands send)
// ---------------------------------------------------------------------------

test("securityEventsQuery includes type+severity when set, always sends limit", () => {
  assert.deepEqual(securityEventsQuery({ type: "csrf_blocked", severity: "high", limit: 100 }), {
    type: "csrf_blocked",
    severity: "high",
    limit: "100",
  });
});

test("securityEventsQuery omits empty type + 'all' severity", () => {
  const q = securityEventsQuery({ type: "   ", severity: "", limit: DEFAULT_SECURITY_EVENTS_LIMIT });
  assert.equal(q.type, undefined, "blank type omitted");
  assert.equal(q.severity, undefined, "empty severity ('all') omitted");
  assert.equal(q.limit, String(DEFAULT_SECURITY_EVENTS_LIMIT));
});

test("the events URL targets the events route", () => {
  assert.equal(
    eventsUrl({ type: "login_failed", severity: "critical", limit: 200 }),
    "/api/v1/admin/security/events?type=login_failed&severity=critical&limit=200",
  );
  assert.equal(eventsUrl({ type: "rate_limited", severity: "", limit: 100 }), "/api/v1/admin/security/events?type=rate_limited&limit=100");
});

test("severity bounds + Select options match the route contract", () => {
  assert.deepEqual([...SECURITY_SEVERITIES], ["low", "medium", "high", "critical"]);
  assert.equal(MAX_SECURITY_EVENTS_LIMIT, 500);
  assert.equal(severityBadgeVariant("critical"), "danger");
  assert.equal(severityBadgeVariant("low"), "neutral");
  assert.equal(severityBadgeVariant("weird"), "neutral", "unknown severity falls back to neutral");
});

test("auditLogQuery always sends page+pageSize, omits empty filters", () => {
  assert.deepEqual(auditLogQuery({ page: 2, pageSize: 50, action: "", actorId: "  ", targetType: "" }), {
    page: "2",
    pageSize: "50",
    action: undefined,
    actorId: undefined,
    targetType: undefined,
  });
});

test("auditLogQuery includes action+actorId+targetType when set", () => {
  const q = auditLogQuery({
    page: 1,
    pageSize: DEFAULT_AUDIT_PAGE_SIZE,
    action: "admin.force_rescrape.activate",
    actorId: "user-1",
    targetType: "article",
  });
  assert.equal(q.action, "admin.force_rescrape.activate");
  assert.equal(q.actorId, "user-1");
  assert.equal(q.targetType, "article");
  assert.equal(MAX_AUDIT_PAGE_SIZE, 100);
});

test("the audit URL targets the audit-logs route with paging (empties omitted)", () => {
  assert.equal(
    auditUrl({ page: 1, pageSize: 50, action: "admin.audit_log.read", actorId: "", targetType: "" }),
    "/api/v1/admin/audit-logs?page=1&pageSize=50&action=admin.audit_log.read",
  );
});

// ---------------------------------------------------------------------------
// AdminSecurityEventsPanel island — primitives, states, filters, token-driven
// ---------------------------------------------------------------------------

test("AdminSecurityEventsPanel is a client island fetching the events route with filters", () => {
  const src = readSrc("src/components/admin/security/AdminSecurityEventsPanel.tsx");
  assert.ok(src.includes('"use client"'), "must be a client component");
  assert.ok(src.includes("api.call(endpoints.adminListSecurityEvents"), "loads via the v1 client");
  assert.ok(src.includes("securityEventsQuery"), "builds the query from the pure helper");
  assert.ok(src.includes("classifyAdminFetchError"), "classifies fetch errors");
  assert.ok(src.includes("<Select"), "has a severity Select filter");
  assert.ok(src.includes("<Input"), "has a type Input filter");
  assert.ok(src.includes("Refresh"), "has a Refresh action (point-in-time snapshot)");
  assert.ok(src.includes("PanelSkeleton"), "renders a loading skeleton");
  assert.ok(src.includes("EmptyState"), "renders an empty state");
  assert.ok(src.includes("PanelErrorState"), "renders the error/forbidden/unauthorized states");
  assert.ok(src.includes('aria-live'), "has an aria-live count line");
  // Same 8 columns the page showed before.
  for (const header of ["Time", "Type", "Severity", "Status", "Route", "Actor", "IP", "Count"]) {
    assert.ok(src.includes(`>${header}<`), `keeps the ${header} column`);
  }
});

test("shared admin queue hook fetches via the v1 client, classifies errors, and mirrors filters to the URL", () => {
  const src = readSrc("src/components/admin/useAdminQueue.ts");
  assert.ok(src.includes("api.call"));
  assert.ok(src.includes("classifyAdminFetchError"));
  assert.ok(src.includes("router.replace"));
});

test("shared admin panel states render deny-by-default and alert error states", () => {
  const src = readSrc("src/components/admin/panel-states.tsx");
  assert.ok(src.includes('"forbidden"'), "handles 403");
  assert.ok(src.includes('"unauthorized"'), "handles 401 with a sign-in action");
  assert.ok(src.includes('role="alert"'), "generic errors are announced");
  assert.ok(src.includes("OffsetPagination") && src.includes("PanelPagination"), "page + offset pagers");
});

// ---------------------------------------------------------------------------
// AdminAuditLogPanel island — primitives, states, pagination, metadata-only
// ---------------------------------------------------------------------------

test("AdminAuditLogPanel is a client island fetching the audit route, paginated", () => {
  const src = readSrc("src/components/admin/security/AdminAuditLogPanel.tsx");
  assert.ok(src.includes('"use client"'), "must be a client component");
  assert.ok(src.includes("api.call(endpoints.adminListAuditLogs"), "loads via the v1 client");
  assert.ok(src.includes("auditLogQuery"), "builds the query from the pure helper");
  assert.ok(src.includes("classifyAdminFetchError"), "classifies fetch errors");
  assert.ok(src.includes("PanelPagination"), "paginates prev/next");
  assert.ok(src.includes("PanelSkeleton"), "renders a loading skeleton");
  assert.ok(src.includes("EmptyState"), "renders an empty state");
  assert.ok(src.includes("PanelErrorState"), "renders the error/forbidden/unauthorized states");
  // action / actorId / targetType filters.
  for (const field of ["Action", "Actor id", "Target type"]) {
    assert.ok(src.includes(field), `has the ${field} filter`);
  }
});

test("AdminAuditLogPanel renders ONLY metadata columns — never metadata blob / userAgent", () => {
  const src = readSrc("src/components/admin/security/AdminAuditLogPanel.tsx");
  assert.ok(!src.includes(".metadata"), "must not access the sanitized metadata blob");
  assert.ok(!src.includes(".userAgent"), "must not access the free-text userAgent");
  // The rendered columns are metadata-only.
  for (const header of ["Time", "Action", "Actor", "Target", "IP", "Request"]) {
    assert.ok(src.includes(`>${header}<`), `keeps the ${header} column`);
  }
});

test("the audit-log DTO helper excludes metadata + userAgent by construction", () => {
  const src = readSrc("src/lib/admin/security/audit-log-ui.ts");
  // The Pick<> row type must not name metadata or userAgent.
  assert.ok(!src.includes('"metadata"'), "DTO Pick excludes metadata");
  assert.ok(!src.includes('"userAgent"'), "DTO Pick excludes userAgent");
});

// ---------------------------------------------------------------------------
// Both islands token-driven (no raw hex / inline font-size / inline style)
// ---------------------------------------------------------------------------

for (const rel of [
  "src/components/admin/security/AdminSecurityEventsPanel.tsx",
  "src/components/admin/security/AdminAuditLogPanel.tsx",
  "src/components/admin/panel-states.tsx",
]) {
  test(`${rel} is token-driven (no raw hex, no inline font-size/style)`, () => {
    const src = readSrc(rel).replace(/#\d+/g, "");
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src), "must not use a raw hex colour");
    assert.ok(!src.includes("fontSize"), "must not set an inline fontSize");
    assert.ok(!src.includes("style={{"), "must not use inline styles");
  });
}

// ---------------------------------------------------------------------------
// security/page.tsx — renders BOTH panels, still gates on securityView
// ---------------------------------------------------------------------------

test("security page mounts both panels and keeps the securityView gate + dynamic", () => {
  const src = readSrc("src/app/admin/security/page.tsx");
  assert.ok(src.includes("AdminSecurityEventsPanel"), "renders the events panel");
  assert.ok(src.includes("AdminAuditLogPanel"), "renders the audit-log panel");
  assert.ok(
    src.includes("requireCapability(CAPABILITIES.securityView"),
    "keeps the securityView capability gate",
  );
  assert.ok(src.includes('export const dynamic = "force-dynamic"'), "stays force-dynamic");
  // Posture StatCards preserved.
  assert.ok(src.includes("Trusted proxy") && src.includes("CSRF same-origin"), "keeps the posture StatCards");
  // The old static server-rendered events table is gone.
  assert.ok(!src.includes("getRecentSecurityEvents"), "no longer fetches events server-side");
});
