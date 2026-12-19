/**
 * Unit tests for the content reporting command module and admin queue (#738).
 *
 * No real DB is touched — Prisma is mocked via node:test module mocking.
 */
process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import {
  ArticleStatus,
  ArticleVisibility,
  ContentReportReason,
  ContentReportStatus,
  type Prisma,
} from "@prisma/client";

// ---------------------------------------------------------------------------
// Prisma mock
// ---------------------------------------------------------------------------

type MockArticle = {
  id: string;
  title: string;
  status: ArticleStatus;
  visibility: ArticleVisibility;
  ownerId: string | null;
  organizationId: string | null;
} | null;
type MockReport = {
  id: string;
  reporterUserId: string;
  articleId: string;
  reason: ContentReportReason;
  note: string | null;
  status: ContentReportStatus;
  createdAt: Date;
  resolvedAt: Date | null;
  resolvedBy: string | null;
};

let mockArticle: MockArticle = null;
let mockReports: MockReport[] = [];
let mockFindFirst: MockReport | null = null;
let membershipRows: Array<{ userId: string; orgId: string }> = [];

function article(overrides: Partial<NonNullable<MockArticle>> = {}): NonNullable<MockArticle> {
  return {
    id: "article-1",
    title: "Test Article",
    status: ArticleStatus.PUBLISHED,
    visibility: ArticleVisibility.PUBLIC,
    ownerId: null,
    organizationId: null,
    ...overrides,
  };
}

function matchesArticleWhere(
  articleRow: NonNullable<MockArticle>,
  where: Prisma.ArticleWhereInput = {},
): boolean {
  const record = articleRow as unknown as Record<string, unknown>;
  const clauses = where as Record<string, unknown>;
  const and = clauses.AND;
  if (Array.isArray(and) && !and.every((clause) => matchesArticleWhere(articleRow, clause as Prisma.ArticleWhereInput))) {
    return false;
  }
  const or = clauses.OR;
  if (Array.isArray(or) && !or.some((clause) => matchesArticleWhere(articleRow, clause as Prisma.ArticleWhereInput))) {
    return false;
  }
  for (const [key, expected] of Object.entries(clauses)) {
    if (key === "AND" || key === "OR") continue;
    const actual = record[key];
    if (expected && typeof expected === "object" && "in" in expected) {
      const values = (expected as { in?: unknown[] }).in ?? [];
      if (!values.includes(actual)) return false;
      continue;
    }
    if (actual !== expected) return false;
  }
  return true;
}

function makeReport(overrides: Partial<MockReport> = {}): MockReport {
  return {
    id: "r1",
    reporterUserId: "u1",
    articleId: "article-1",
    reason: ContentReportReason.UNSAFE_CONTENT,
    note: null,
    status: ContentReportStatus.OPEN,
    createdAt: new Date(),
    resolvedAt: null,
    resolvedBy: null,
    ...overrides,
  };
}

before(() => {
  const article = {
    findFirst: async (args: { where?: Prisma.ArticleWhereInput; select?: Record<string, boolean> }) => {
      if (!mockArticle || !matchesArticleWhere(mockArticle, args.where)) return null;
      return args.select ? { id: mockArticle.id } : mockArticle;
    },
  };
  const membership = {
    findMany: async (args: { where: { userId: string }; select: { orgId: true } }) =>
      membershipRows
        .filter((row) => row.userId === args.where.userId)
        .map((row) => ({ orgId: row.orgId })),
  };

  const contentReport = {
    create: async (args: { data: Omit<MockReport, "id" | "createdAt" | "resolvedAt" | "resolvedBy">; select?: Record<string, boolean> }) => {
      const report: MockReport = {
        id: `report-${mockReports.length + 1}`,
        ...args.data,
        resolvedAt: null,
        resolvedBy: null,
        createdAt: new Date(),
      };
      mockReports.push(report);
      return { id: report.id };
    },
    findFirst: async (_args: unknown) => mockFindFirst,
    findMany: async (args: {
      where?: { status?: ContentReportStatus };
      orderBy?: unknown;
      skip?: number;
      take?: number;
      select?: Record<string, unknown>;
    }) => {
      const status = args.where?.status ?? ContentReportStatus.OPEN;
      const filtered = mockReports.filter((r) => r.status === status);
      const skip = args.skip ?? 0;
      const take = args.take ?? filtered.length;
      return filtered.slice(skip, skip + take).map((r) => ({
        ...r,
        article: { title: "Test Article" },
      }));
    },
    count: async (args: { where?: { status?: ContentReportStatus } }) => {
      const status = args.where?.status ?? ContentReportStatus.OPEN;
      return mockReports.filter((r) => r.status === status).length;
    },
    findUnique: async (args: { where: { id: string }; select?: Record<string, boolean> }) => {
      return mockReports.find((r) => r.id === args.where.id) ?? null;
    },
    update: async (args: {
      where: { id: string };
      data: Partial<MockReport>;
      select?: Record<string, boolean>;
    }) => {
      const idx = mockReports.findIndex((r) => r.id === args.where.id);
      if (idx < 0) throw new Error("not found");
      Object.assign(mockReports[idx], args.data);
      return { id: mockReports[idx].id, status: mockReports[idx].status };
    },
  };

  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: { article, contentReport, membership },
    },
  });
});

beforeEach(() => {
  mockArticle = article();
  mockReports = [];
  mockFindFirst = null;
  membershipRows = [];
});

// ---------------------------------------------------------------------------
// Tests: createContentReport
// ---------------------------------------------------------------------------

test("createContentReport — creates report for a valid article", async () => {
  const { createContentReport } = await import("@/lib/moderation/reports");
  const result = await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "article-1",
    reason: ContentReportReason.UNSAFE_CONTENT,
    note: null,
  });
  assert.ok(result.ok, `Expected ok but got: ${!result.ok ? (result as { error: string }).error : ""}`);
  if (result.ok) assert.ok(result.reportId.startsWith("report-"));
  assert.equal(mockReports.length, 1);
});

test("createContentReport — stores only articleId and reason (no article text)", async () => {
  const { createContentReport } = await import("@/lib/moderation/reports");
  await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "article-1",
    reason: ContentReportReason.RIGHTS_COPYRIGHT,
    note: null,
  });
  const report = mockReports[0];
  assert.equal(report.articleId, "article-1");
  assert.equal(report.reason, ContentReportReason.RIGHTS_COPYRIGHT);
  assert.equal(report.note, null);
});

test("createContentReport — accepts optional note under 500 chars", async () => {
  const { createContentReport } = await import("@/lib/moderation/reports");
  const result = await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "article-1",
    reason: ContentReportReason.OTHER,
    note: "Short note.",
  });
  assert.ok(result.ok);
  assert.equal(mockReports[0].note, "Short note.");
});

test("createContentReport — rejects note over 500 chars", async () => {
  const { createContentReport } = await import("@/lib/moderation/reports");
  const result = await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "article-1",
    reason: ContentReportReason.OTHER,
    note: "x".repeat(501),
  });
  assert.ok(!result.ok);
  if (!result.ok) {
    assert.equal(result.status, 400);
    assert.ok(result.error.includes("500"));
  }
});

test("createContentReport — returns 404 when article not found", async () => {
  const { createContentReport } = await import("@/lib/moderation/reports");
  mockArticle = null;
  const result = await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "missing-article",
    reason: ContentReportReason.EXTRACTION_BROKEN,
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.equal(result.status, 404);
});

test("createContentReport — returns uniform 404 for unreadable private and draft articles", async () => {
  const { createContentReport } = await import("@/lib/moderation/reports");
  mockArticle = article({
    id: "private-article",
    visibility: ArticleVisibility.PRIVATE,
    ownerId: "other-user",
  });
  const privateResult = await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "private-article",
    reason: ContentReportReason.EXTRACTION_BROKEN,
  });
  assert.deepEqual(privateResult, { ok: false, error: "Article not found", status: 404 });

  mockArticle = article({
    id: "draft-article",
    status: ArticleStatus.DRAFT,
    visibility: ArticleVisibility.PUBLIC,
  });
  const draftResult = await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "draft-article",
    reason: ContentReportReason.EXTRACTION_BROKEN,
  });
  assert.deepEqual(draftResult, { ok: false, error: "Article not found", status: 404 });
});

test("createContentReport — allows a reader to report an owned private article", async () => {
  const { createContentReport } = await import("@/lib/moderation/reports");
  mockArticle = article({
    id: "owned-private",
    visibility: ArticleVisibility.PRIVATE,
    ownerId: "user-1",
  });
  const result = await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "owned-private",
    reason: ContentReportReason.EXTRACTION_BROKEN,
  });
  assert.ok(result.ok);
  assert.equal(mockReports.length, 1);
});

test("createContentReport — allows an org member to report an org article", async () => {
  const { createContentReport } = await import("@/lib/moderation/reports");
  membershipRows = [{ userId: "user-1", orgId: "org-1" }];
  mockArticle = article({
    id: "org-article",
    visibility: ArticleVisibility.ORG,
    organizationId: "org-1",
  });
  const result = await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "org-article",
    reason: ContentReportReason.CLASSROOM_CONCERN,
  });
  assert.ok(result.ok);
  assert.equal(mockReports.length, 1);
});

test("createContentReport — deduplicates within 1-hour window (returns 429)", async () => {
  const { createContentReport } = await import("@/lib/moderation/reports");
  mockFindFirst = makeReport({
    id: "existing-report",
    reporterUserId: "user-1",
  });
  const result = await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "article-1",
    reason: ContentReportReason.UNSAFE_CONTENT,
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.equal(result.status, 429);
});

test("createContentReport — rejects invalid reason", async () => {
  const { createContentReport } = await import("@/lib/moderation/reports");
  const result = await createContentReport({
    reporter: { id: "user-1", role: "Reader" },
    articleId: "article-1",
    reason: "not_a_real_reason" as ContentReportReason,
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.equal(result.status, 400);
});

// ---------------------------------------------------------------------------
// Tests: listContentReports (admin queue)
// ---------------------------------------------------------------------------

test("listContentReports — returns open reports by default", async () => {
  const { listContentReports } = await import("@/lib/moderation/reports");
  mockReports = [
    makeReport({ id: "r1" }),
    makeReport({
      id: "r2",
      reporterUserId: "u2",
      reason: ContentReportReason.WRONG_LEVEL,
      status: ContentReportStatus.RESOLVED,
      resolvedAt: new Date(),
      resolvedBy: "admin-1",
    }),
  ];
  const result = await listContentReports();
  assert.equal(result.reports.length, 1);
  assert.equal(result.reports[0].id, "r1");
  assert.equal(result.total, 1);
});

test("listContentReports — filters by status", async () => {
  const { listContentReports } = await import("@/lib/moderation/reports");
  mockReports = [
    makeReport({
      id: "r1",
      status: ContentReportStatus.RESOLVED,
      resolvedAt: new Date(),
      resolvedBy: "admin-1",
    }),
  ];
  const result = await listContentReports({ status: ContentReportStatus.RESOLVED });
  assert.equal(result.reports.length, 1);
  assert.equal(result.reports[0].status, ContentReportStatus.RESOLVED);
});

test("listContentReports — returns articleTitle from joined article", async () => {
  const { listContentReports } = await import("@/lib/moderation/reports");
  mockReports = [
    makeReport({
      id: "r1",
      reason: ContentReportReason.OTHER,
    }),
  ];
  const result = await listContentReports();
  assert.equal(result.reports[0].articleTitle, "Test Article");
});

// ---------------------------------------------------------------------------
// Tests: updateReportStatus
// ---------------------------------------------------------------------------

test("updateReportStatus — resolves an open report", async () => {
  const { updateReportStatus } = await import("@/lib/moderation/reports");
  mockReports = [
    makeReport({ id: "r1" }),
  ];
  const result = await updateReportStatus({
    reportId: "r1",
    status: ContentReportStatus.RESOLVED,
    resolvedBy: "admin-1",
  });
  assert.ok(result.ok);
  if (result.ok) assert.equal(result.status, ContentReportStatus.RESOLVED);
});

test("updateReportStatus — dismisses a report", async () => {
  const { updateReportStatus } = await import("@/lib/moderation/reports");
  mockReports = [
    makeReport({
      id: "r1",
      reason: ContentReportReason.INACCURATE_AI,
    }),
  ];
  const result = await updateReportStatus({
    reportId: "r1",
    status: ContentReportStatus.DISMISSED,
    resolvedBy: "admin-1",
  });
  assert.ok(result.ok);
  if (result.ok) assert.equal(result.status, ContentReportStatus.DISMISSED);
});

test("updateReportStatus — returns 404 for unknown report", async () => {
  const { updateReportStatus } = await import("@/lib/moderation/reports");
  const result = await updateReportStatus({
    reportId: "nonexistent",
    status: ContentReportStatus.RESOLVED,
    resolvedBy: "admin-1",
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.equal(result.status, 404);
});

test("updateReportStatus — rejects invalid status", async () => {
  const { updateReportStatus } = await import("@/lib/moderation/reports");
  mockReports = [
    makeReport({
      id: "r1",
      reason: ContentReportReason.OTHER,
    }),
  ];
  const result = await updateReportStatus({
    reportId: "r1",
    status: "INVALID" as ContentReportStatus,
    resolvedBy: "admin-1",
  });
  assert.ok(!result.ok);
  if (!result.ok) assert.equal(result.status, 400);
});

// ---------------------------------------------------------------------------
// Tests: constant / label validation
// ---------------------------------------------------------------------------

test("REPORT_REASON_LABELS — covers all ContentReportReason values", async () => {
  const { REPORT_REASON_LABELS, REPORT_REASONS } = await import("@/lib/moderation/reports");
  for (const reason of REPORT_REASONS) {
    assert.ok(
      REPORT_REASON_LABELS[reason],
      `Missing label for reason: ${reason}`,
    );
  }
});

test("REPORT_STATUS_LABELS — covers all ContentReportStatus values", async () => {
  const { REPORT_STATUS_LABELS } = await import("@/lib/moderation/reports");
  const statuses = Object.values(ContentReportStatus);
  for (const status of statuses) {
    assert.ok(
      REPORT_STATUS_LABELS[status],
      `Missing label for status: ${status}`,
    );
  }
});

test("isReportReason — returns true for valid reasons", async () => {
  const { isReportReason } = await import("@/lib/moderation/reports");
  assert.ok(isReportReason(ContentReportReason.UNSAFE_CONTENT));
  assert.ok(isReportReason(ContentReportReason.RIGHTS_COPYRIGHT));
  assert.ok(!isReportReason("not_valid"));
  assert.ok(!isReportReason(null));
});
