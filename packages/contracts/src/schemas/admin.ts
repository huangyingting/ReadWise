/**
 * Back-office (`/api/v1/admin/*`) schemas: content moderation, ingestion and
 * discovery operations, jobs, members, organizations, series, tags, analytics,
 * and security. Every endpoint is capability-gated; fields are ids, statuses,
 * counts, timestamps, and reason codes — never article text or secrets.
 */
import { z } from "zod";
import { clampedIntQuery, IsoDateTime } from "./common.ts";
import { MembershipRole } from "./classroom.ts";

const Id = z.string().trim().min(1).max(200);
const Reason = z.string().trim().min(1).max(500);

/** An optional free-text filter: trimmed, capped, and absent when empty. */
function filterQuery(max: number) {
  return z
    .string()
    .optional()
    .transform((raw) => (raw ?? "").trim().slice(0, max) || undefined);
}

/** An optional enum filter where unknown values are ignored (stale links never fail). */
function lenientEnumQuery<const T extends readonly [string, ...string[]]>(values: T) {
  return z
    .string()
    .optional()
    .transform((raw): T[number] | undefined => {
      const value = (raw ?? "").trim();
      return (values as readonly string[]).includes(value) ? (value as T[number]) : undefined;
    });
}

const PAGE = clampedIntQuery(1, 1_000_000, 1);
const OFFSET = clampedIntQuery(0, 1_000_000_000, 0);
const Ok = { ok: z.literal(true) } as const;

// ---- shared enums -----------------------------------------------------------

export const CANDIDATE_STATUSES = [
  "DISCOVERED",
  "BASELINE",
  "QUEUED",
  "INGESTING",
  "INGESTED",
  "SKIPPED",
  "REJECTED",
  "FAILED",
  "CONFLICT",
  "DUPLICATE_ALIAS",
  "NEEDS_REVIEW",
  "QUARANTINED",
  "SKIPPED_REVIEW",
  "SKIPPED_OUTSIDE_WINDOW",
] as const;
export const CandidateStatus = z.enum(CANDIDATE_STATUSES);
export const CONFLICT_STATUSES = ["OPEN", "RESOLVED", "DISMISSED"] as const;
export const ConflictStatus = z.enum(CONFLICT_STATUSES);
export const LIFECYCLE_MODES = ["BASELINE", "SHADOW", "ACTIVE", "PAUSED", "DISABLED", "RETIRED"] as const;
export const LifecycleMode = z.enum(LIFECYCLE_MODES);
export const BACKFILL_RUN_STATUSES = ["RUNNING", "PAUSED", "COMPLETED", "CANCELLED", "FAILED"] as const;
export const BackfillRunStatus = z.enum(BACKFILL_RUN_STATUSES);
export const VolumeAnomaly = z.enum(["none", "spike", "drop", "unknown"]);

// ---- overview and analytics -------------------------------------------------

export const AdminStats = z.object({
  users: z.number(),
  admins: z.number(),
  articles: z.number(),
  published: z.number(),
  tags: z.number(),
  readingProgress: z.number(),
  statusCounts: z.array(z.object({ status: z.string(), count: z.number() })),
});

const KeyedCount = z.object({ key: z.string(), label: z.string(), count: z.number() });
export const AdminAnalytics = z.object({
  articlesByCategory: z.array(KeyedCount),
  articlesByLevel: z.array(KeyedCount),
  memberActivity: z.object({
    totalMembers: z.number(),
    activeReaders: z.number(),
    readsTracked: z.number(),
    completedReads: z.number(),
    savedWords: z.number(),
  }),
  topTags: z.array(KeyedCount),
});

export const AnalyticsExportQuery = z.object({
  format: z.enum(["csv", "json"]).catch("json").default("json"),
  days: z.string().max(10).optional(),
  level: z.string().max(40).optional(),
  topic: z.string().max(120).optional(),
});

const UsageTotals = {
  count: z.number(),
  promptTokens: z.number(),
  completionTokens: z.number(),
  totalTokens: z.number(),
  estimatedCostUsd: z.number(),
};
const UsageRow = z.object({ ...UsageTotals, key: z.string() });
const BudgetWindow = z.object({ limit: z.number().nullable(), used: z.number(), remaining: z.number().nullable() });
export const AiUsageQuery = z.object({ hours: clampedIntQuery(1, 168, 24) });
export const AiUsageReport = z.object({
  budget: z.object({
    windowMs: z.number(),
    windowStart: z.string(),
    totalUsed: z.number(),
    estimatedCostUsd: z.number(),
    limits: z.object({
      userDaily: z.number().nullable(),
      globalDaily: z.number().nullable(),
      backgroundDaily: z.number().nullable(),
      featureDefaultDaily: z.number().nullable(),
    }),
    global: z.object({ interactive: BudgetWindow, background: BudgetWindow }),
    features: z.array(BudgetWindow.extend({ feature: z.string() })),
  }),
  usage: z.object({
    total: z.object({ ...UsageTotals, fallbackCount: z.number(), cacheHitCount: z.number() }),
    byFeature: z.array(UsageRow),
    byModel: z.array(UsageRow),
    byStatus: z.array(UsageRow),
    range: z.object({ since: z.string().nullable(), until: z.string().nullable() }),
  }),
  usageSinceHours: z.number(),
});

// ---- articles ---------------------------------------------------------------

export const ADMIN_ARTICLE_STATUSES = ["DRAFT", "PROCESSING", "PUBLISHED", "FAILED", "ARCHIVED"] as const;
export const AdminArticlesQuery = z.object({
  q: z.string().max(200).default(""),
  /** Case-insensitive; empty means every status. */
  status: z
    .string()
    .optional()
    .transform((raw) => raw?.trim().toUpperCase() || undefined)
    .pipe(z.enum(ADMIN_ARTICLE_STATUSES).optional()),
  page: clampedIntQuery(1, 10_000, 1),
});
export const AdminArticleList = z.object({
  articles: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      author: z.string().nullable(),
      source: z.string().nullable(),
      category: z.string().nullable(),
      status: z.string(),
      visibility: z.string(),
      sourceType: z.string(),
      difficulty: z.string().nullable(),
      readingMinutes: z.number().nullable(),
      createdAt: IsoDateTime,
    }),
  ),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  totalPages: z.number(),
  query: z.string(),
  status: z.string().nullable(),
  sort: z.enum(["status", "createdAt", "title", "author", "difficulty"]),
  order: z.enum(["asc", "desc"]),
});

export const IngestBody = z.object({ url: z.string().trim().min(1).max(2000) });
/** A URL already in the library is reported, not re-ingested. */
export const IngestResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("saved"), id: z.string() }),
  z.object({ status: z.literal("duplicate"), id: z.string().nullable() }),
]);

export const REVIEW_STATES = ["unreviewed", "approved", "needs_work", "rejected"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];
/** Every band an article can carry (`general` is not a learner filter). */
export const ARTICLE_MATURITY_BANDS = ["elementary", "middle_school", "high_school", "general"] as const;
export const ArticleReviewBody = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  excerpt: z.string().trim().max(2000).optional(),
  category: z.string().trim().max(100).optional(),
  difficulty: z.string().trim().max(10).optional(),
  maturityBand: z.enum(ARTICLE_MATURITY_BANDS).optional(),
  /** Article default Write Prompt; empty restores the generic prompt. */
  writePrompt: z.string().trim().max(1000).optional(),
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
  /** Ownerless public-library subset only. */
  visibility: z.enum(["PUBLIC", "UNLISTED"]).optional(),
  reviewState: z.enum(REVIEW_STATES).optional(),
  qualityFlags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(25).optional(),
  note: z.string().trim().max(2000).optional(),
});
export const ArticleReviewed = z.object({
  ...Ok,
  reviewState: z.string(),
  changes: z.record(z.string(), z.unknown()),
});

export const TAKEDOWN_STATES = ["active", "unpublished", "archived", "takedown"] as const;
export type TakedownState = (typeof TAKEDOWN_STATES)[number];
export const TakedownBody = z.object({
  state: z.enum(TAKEDOWN_STATES),
  note: z.string().trim().max(2000).optional(),
  rightsNote: z.string().trim().max(2000).optional(),
});
export const TakedownApplied = z.object({ ...Ok, state: z.enum(TAKEDOWN_STATES), status: z.string() });

export const ArticleRebuilt = z.object({
  ...Ok,
  cleared: z.object({
    translations: z.number(),
    vocabulary: z.number(),
    quizQuestions: z.number(),
    tags: z.number(),
    speech: z.number(),
    readingProgress: z.number(),
  }),
});

export const ARTICLE_LEVEL_KEYS = ["A2", "B1", "B2", "C1"] as const;
export const ArticleLevelParams = z.object({ id: Id, level: z.enum(ARTICLE_LEVEL_KEYS) });
export const ArticleLevelBody = z.object({
  title: z.string().trim().min(1).max(300),
  text: z.string().trim().min(1).max(60_000),
});
export const SavedArticleLevel = z.object({
  level: z.object({
    levelKey: z.enum(ARTICLE_LEVEL_KEYS),
    title: z.string(),
    wordCount: z.number(),
    lexileApprox: z.number().nullable(),
    cefrLevel: z.string().nullable(),
    source: z.string(),
    updatedAt: IsoDateTime,
  }),
});
export const GenerateLevelBody = z.object({ replace: z.boolean().optional() });
export const LevelQueued = z.object({ queued: z.literal(true), jobId: z.string() });

// ---- force rescrape ---------------------------------------------------------

const ContentVersion = z.object({
  id: z.string(),
  status: z.enum(["PENDING", "ACTIVE", "SUPERSEDED", "REJECTED", "FAILED"]),
  isActive: z.boolean(),
  isPending: z.boolean(),
  fingerprint: z.string().nullable(),
  fingerprintVersion: z.number().nullable(),
  extractorVersion: z.number().nullable(),
  requestedById: z.string().nullable(),
  reason: z.string(),
  failureReason: z.string().nullable(),
  wordCount: z.number().nullable(),
  readingMinutes: z.number().nullable(),
  derivedRegenerationRequestedAt: IsoDateTime.nullable(),
  unresolvedAnchorCount: z.number().nullable(),
  unresolvedAnchorIds: z.array(z.string()).nullable(),
  createdAt: IsoDateTime,
  activatedAt: IsoDateTime.nullable(),
  supersededAt: IsoDateTime.nullable(),
  updatedAt: IsoDateTime,
});
export const ForceRescrapeStatus = z.object({
  status: z.object({
    articleId: z.string(),
    activeVersion: ContentVersion.nullable(),
    pendingVersion: ContentVersion.nullable(),
    annotationCount: z.number(),
    versions: z.array(ContentVersion),
  }),
});
export const ForceRescrapeBody = z.object({ reason: Reason, dryRun: z.boolean().optional() });
export const ForceRescrapeResult = z.union([
  z.object({
    ...Ok,
    dryRun: z.literal(true),
    preview: z.object({
      articleId: z.string(),
      activeVersion: ContentVersion.nullable(),
      annotationCount: z.number(),
      migratorWired: z.boolean(),
      annotationGate: z.union([
        z.object({ pass: z.literal(true), reason: z.enum(["no-annotations", "migrator-available"]) }),
        z.object({ pass: z.literal(false), reason: z.literal("annotation-migration-required") }),
      ]),
      wouldActivate: z.boolean(),
      blockedReason: z.literal("annotation-migration-required").optional(),
    }),
  }),
  z.object({
    ...Ok,
    dryRun: z.literal(false),
    outcome: z.literal("activated"),
    articleId: z.string(),
    versionId: z.string(),
    supersededVersionId: z.string().nullable(),
  }),
  z.object({
    ...Ok,
    dryRun: z.literal(false),
    outcome: z.literal("failed"),
    articleId: z.string(),
    versionId: z.string(),
    reason: z.string(),
  }),
]);

// ---- tags, series, reports --------------------------------------------------

export const AdminTagList = z.object({ tags: z.array(z.object({ id: z.string(), name: z.string() })) });
export const RenameTagBody = z.object({ name: z.string().trim().min(1).max(200) });
export const MergeTagBody = z.object({ targetId: Id });
export const TagsMerged = z.object({ ...Ok, moved: z.number() });

export const SERIES_STATUSES = ["draft", "active", "archived"] as const;
const SeriesSummary = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  topic: z.string().nullable(),
  targetLevelMin: z.string().nullable(),
  targetLevelMax: z.string().nullable(),
  status: z.enum(SERIES_STATUSES),
  public: z.boolean(),
  articleCount: z.number(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
const SeriesWithItems = SeriesSummary.extend({ articleIds: z.array(z.string()) });
export const AdminSeriesList = z.object({ series: z.array(SeriesSummary) });
export const AdminSeriesDetail = z.object({
  series: SeriesWithItems.extend({
    articles: z.array(z.object({ id: z.string(), title: z.string(), slug: z.string().nullable() })),
  }),
});
export const AdminSeriesSaved = z.object({ ...Ok, series: SeriesWithItems });
/** Text fields: null clears, absent leaves unchanged. */
const SeriesFields = {
  description: z.string().trim().max(2000).nullish(),
  topic: z.string().trim().max(120).nullish(),
  targetLevelMin: z.string().trim().max(16).nullish(),
  targetLevelMax: z.string().trim().max(16).nullish(),
  articleIds: z.array(Id).max(500).optional(),
  public: z.boolean().optional(),
  status: z.enum(SERIES_STATUSES).optional(),
};
export const CreateSeriesBody = z.object({
  slug: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(200),
  ...SeriesFields,
});
export const UpdateSeriesBody = z.object({
  slug: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  ...SeriesFields,
});
export const ReorderSeriesBody = z.object({ articleIds: z.array(Id).max(500) });

export const REPORT_STATUSES = ["OPEN", "REVIEWING", "RESOLVED", "DISMISSED"] as const;
export const ReportsQuery = z.object({
  status: z.enum(REPORT_STATUSES).catch("OPEN").default("OPEN"),
  page: PAGE,
  pageSize: clampedIntQuery(1, 100, 25),
});
export const ReportList = z.object({
  reports: z.array(
    z.object({
      id: z.string(),
      reporterUserId: z.string(),
      articleId: z.string(),
      articleTitle: z.string().nullable(),
      reason: z.string(),
      note: z.string().nullable(),
      status: z.enum(REPORT_STATUSES),
      createdAt: IsoDateTime,
      resolvedAt: IsoDateTime.nullable(),
      resolvedBy: z.string().nullable(),
    }),
  ),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  pageCount: z.number(),
});
export const UpdateReportBody = z.object({ status: z.enum(["RESOLVED", "DISMISSED"]) });
export const ReportUpdated = z.object({ ...Ok, reportId: z.string(), status: z.enum(REPORT_STATUSES) });

// ---- content sources --------------------------------------------------------

export const ContentSourceParams = z.object({ key: Id });
const ContentSource = z.object({
  id: z.string(),
  providerKey: z.string(),
  displayName: z.string(),
  baseUrl: z.string().nullable(),
  enabled: z.boolean(),
  crawlPolicy: z.unknown(),
  healthStatus: z.string(),
  lastError: z.string().nullable(),
  lastCrawledAt: IsoDateTime.nullable(),
  lastDiscoveryCount: z.number(),
  totalDiscovered: z.number(),
  totalScraped: z.number(),
  totalFailed: z.number(),
  totalDuplicates: z.number(),
  totalRejected: z.number(),
  consecutiveFailures: z.number(),
  consecutiveZeroDiscovery: z.number(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  health: z.object({
    status: z.enum(["unknown", "healthy", "degraded", "failing"]),
    flagged: z.boolean(),
    reasons: z.array(z.string()),
  }),
});
export const ContentSourceList = z.object({ sources: z.array(ContentSource) });
export const ToggleSourceBody = z.object({ enabled: z.boolean() });
export const ContentSourceToggled = z.object({ ...Ok, source: ContentSource });
export const SourcesSynced = z.object({ ...Ok, created: z.number(), updated: z.number(), total: z.number() });
export const CrawlRunsQuery = z.object({ limit: clampedIntQuery(1, 50, 25) });
export const CrawlRunList = z.object({
  ...Ok,
  providerKey: z.string(),
  runs: z.array(
    z.object({
      id: z.string(),
      providerKey: z.string(),
      source: z.string(),
      mode: z.string(),
      outcome: z.string(),
      durationMs: z.number().nullable(),
      discovered: z.number(),
      scraped: z.number(),
      failed: z.number(),
      duplicates: z.number(),
      rejected: z.number(),
      error: z.string().nullable(),
      createdAt: IsoDateTime,
    }),
  ),
});

export const TRIGGER_MODES = ["incremental", "backfill", "force-rescrape"] as const;
export const ScrapeTriggerBody = z.object({
  provider: z.string().trim().min(1).max(100).optional(),
  all: z.boolean().optional(),
  limit: z.number().int().min(1).max(50).optional(),
  /** Only `incremental` runs; the others are rejected explicitly. */
  mode: z.enum(TRIGGER_MODES).optional(),
});
export const ScrapeTriggered = z.object({
  ...Ok,
  mode: z.enum(TRIGGER_MODES),
  results: z.array(z.object({ provider: z.string(), sourcesRequested: z.number() })),
  totalSourcesRequested: z.number(),
  note: z.string(),
});

// ---- discovery sources and trust --------------------------------------------

export const DiscoverySourcesQuery = z.object({
  providerKey: filterQuery(200),
  lifecycleMode: lenientEnumQuery(LIFECYCLE_MODES),
  limit: clampedIntQuery(1, 500, 200),
});
const CandidateCounts = z.object(
  Object.fromEntries(CANDIDATE_STATUSES.map((status) => [status, z.number().optional()])) as Record<
    (typeof CANDIDATE_STATUSES)[number],
    z.ZodOptional<z.ZodNumber>
  >,
);
const DiscoverySourceMetrics = z.object({
  id: z.string(),
  providerKey: z.string(),
  sourceKey: z.string(),
  definitionVersion: z.number(),
  metrics: z.object({
    status: z.enum(["healthy-caught-up", "healthy-backlog", "partial", "stalled", "gap-detected"]),
    role: z.enum(["PRIMARY_FEED", "SECTION_INDEX", "ARCHIVE_INDEX", "SITEMAP", "SUPPLEMENTAL"]),
    lifecycleMode: LifecycleMode,
    automationPolicy: z.enum(["MANUAL", "SCHEDULED", "CONTINUOUS"]),
    health: z.enum(["UNKNOWN", "HEALTHY", "DEGRADED", "FAILING", "BLOCKED"]),
    gapState: z.enum(["NONE", "SUSPECTED", "DETECTED"]),
    zeroDiscoveryStreak: z.number(),
    consecutiveFailures: z.number(),
    backoffLevel: z.number(),
    backoffActive: z.boolean(),
    watermarkAt: IsoDateTime.nullable(),
    watermarkStallSeconds: z.number().nullable(),
    lastRunAt: IsoDateTime.nullable(),
    lastRunAgeSeconds: z.number().nullable(),
    nextRunAt: IsoDateTime.nullable(),
    baselineCompletedAt: IsoDateTime.nullable(),
    baselineObservedCount: z.number(),
    activatedAt: IsoDateTime.nullable(),
    gapDetectedAt: IsoDateTime.nullable(),
    gapAgeSeconds: z.number().nullable(),
    candidateCounts: CandidateCounts,
    totalCandidates: z.number(),
    backlogCount: z.number(),
    discoveredCount: z.number(),
    ingestedCount: z.number(),
    rejectedCount: z.number(),
    failedCount: z.number(),
    conflictCount: z.number(),
    conflictRate: z.number().nullable(),
    publicationToDiscoveryDelay: z
      .object({ p50Seconds: z.number(), p90Seconds: z.number(), maxSeconds: z.number(), sampleCount: z.number() })
      .nullable(),
    volumeAnomaly: VolumeAnomaly,
    discoveryBudgetPerRun: z.number().nullable(),
    validatorFailures: z.number(),
    hostPausedUntil: IsoDateTime.nullable(),
    hostPauseActive: z.boolean(),
    hostPauseSeconds: z.number().nullable(),
    hostConsecutiveErrors: z.number(),
    hostLastFailureReason: z.string().nullable(),
    discoveryBudgetExhausted: z.boolean(),
    bodyBudgetExhausted: z.boolean(),
    aiBudgetExhausted: z.boolean(),
    backlogThrottleActive: z.boolean(),
    backlogAlert: z.boolean(),
    backlogUtilization: z.number().nullable(),
  }),
});
export const DiscoverySourceList = z.object({ sources: z.array(DiscoverySourceMetrics) });
export const DiscoverySourceDetail = z.object({ source: DiscoverySourceMetrics });

export const LIFECYCLE_ACTIONS = ["begin-baseline", "activate", "pause", "resume", "rollback", "disable", "retire"] as const;
export const LifecycleActionBody = z.object({ action: z.enum(LIFECYCLE_ACTIONS) });
export const LifecycleApplied = z.object({
  ...Ok,
  action: z.enum(LIFECYCLE_ACTIONS),
  fromMode: LifecycleMode,
  toMode: LifecycleMode,
  queuedCount: z.number().optional(),
  deferredCount: z.number().optional(),
  cancelledJobCount: z.number().optional(),
  activationGeneration: z.number().optional(),
});

const TrustPolicy = z.object({
  autoPublishTrusted: z.boolean(),
  canRepublishPublicly: z.boolean(),
  canFetchAuthenticated: z.boolean(),
});
const TrustEvidence = z.object({
  sampleSize: z.number(),
  acceptedCount: z.number(),
  reviewRejectedCount: z.number(),
  decidedCount: z.number(),
  approvalRate: z.number().nullable(),
  oldItemFalsePositives: z.number(),
  oldItemFalsePositiveRate: z.number().nullable(),
  drift: z.object({
    zeroDiscoveryStreak: z.number(),
    consecutiveFailures: z.number(),
    volumeAnomaly: VolumeAnomaly,
    conflictRate: z.number().nullable(),
    oldItemFalsePositives: z.number(),
  }),
});
export const SOURCE_TRUST_BLOCKERS = [
  "insufficient-sample",
  "insufficient-decisions",
  "low-approval-rate",
  "old-item-false-positive",
  "active-drift",
] as const;
export const SourceTrustSnapshot = z.object({
  source: z.object({
    id: z.string(),
    providerKey: z.string(),
    sourceKey: z.string(),
    definitionVersion: z.number(),
    lifecycleMode: LifecycleMode,
    policy: TrustPolicy,
    evidence: TrustEvidence,
    eligibility: z.object({
      eligible: z.boolean(),
      blockers: z.array(z.enum(SOURCE_TRUST_BLOCKERS)),
      warnings: z.array(z.enum(["volume-anomaly", "elevated-conflict-rate", "recent-failures"])),
      evidence: TrustEvidence,
    }),
  }),
});
export const SourceTrustBody = z.object({
  action: z.enum(["promote", "demote"]),
  definitionVersion: z.number().int().min(0),
  reason: Reason,
});
export const SourceTrustChanged = z.object({
  ...Ok,
  action: z.enum(["promote", "demote"]),
  changed: z.boolean(),
  definitionVersion: z.number(),
  before: TrustPolicy,
  after: TrustPolicy,
  toMode: LifecycleMode.optional(),
});

// ---- candidate review -------------------------------------------------------

export const REVIEW_QUEUE_STATUSES = ["NEEDS_REVIEW", "SKIPPED_REVIEW"] as const;
export const CANDIDATE_REVIEW_ACTIONS = ["approve", "reject", "reactivate"] as const;
const CandidateSummary = z.object({
  id: z.string(),
  providerKey: z.string(),
  discoverySourceId: z.string().nullable(),
  identityVersion: z.number(),
  provisionalKey: z.string(),
  canonicalKey: z.string().nullable(),
  status: CandidateStatus,
  observedInBaseline: z.boolean(),
  firstObservedAt: IsoDateTime,
  lastObservedAt: IsoDateTime,
  observationCount: z.number(),
  reviewReason: z.string().nullable(),
  terminalAt: IsoDateTime.nullable(),
  dateProvenance: z.enum(["UNKNOWN", "FEED", "PAGE_METADATA", "URL", "HTTP_HEADER", "INFERRED"]),
  trustedPublishedAt: IsoDateTime.nullable(),
  lastFailureReason: z.string().nullable(),
  ingestAttemptCount: z.number(),
  hasArticle: z.boolean(),
});
export const CandidatesQuery = z.object({
  status: lenientEnumQuery(REVIEW_QUEUE_STATUSES),
  providerKey: filterQuery(200),
  discoverySourceId: filterQuery(200),
  offset: OFFSET,
  limit: clampedIntQuery(1, 200, 50),
});
export const CandidateList = z.object({
  candidates: z.array(CandidateSummary),
  total: z.number(),
  offset: z.number(),
  limit: z.number(),
});
export const CandidateDetail = z.object({
  candidate: CandidateSummary.extend({
    conflicts: z.array(
      z.object({
        id: z.string(),
        status: ConflictStatus,
        reason: z.string().nullable(),
        detectedAt: IsoDateTime,
        resolvedAt: IsoDateTime.nullable(),
      }),
    ),
  }),
});
export const CandidateReviewBody = z.object({
  action: z.enum(CANDIDATE_REVIEW_ACTIONS),
  /** Required for `reject` and `reactivate`. */
  reason: Reason.optional(),
});
export const CandidateReviewed = z.union([
  z.object({
    ...Ok,
    outcome: z.literal("applied"),
    action: z.enum(CANDIDATE_REVIEW_ACTIONS),
    candidateId: z.string(),
    fromStatus: CandidateStatus,
    toStatus: CandidateStatus,
    enqueued: z.boolean(),
  }),
  z.object({
    ...Ok,
    outcome: z.literal("noop"),
    action: z.enum(CANDIDATE_REVIEW_ACTIONS),
    candidateId: z.string(),
    reason: z.string(),
    status: CandidateStatus,
  }),
]);
export const BatchCandidateReviewBody = z.object({
  action: z.enum(CANDIDATE_REVIEW_ACTIONS),
  ids: z.array(Id).max(100),
  reason: Reason.optional(),
});
/** Per-item outcomes: one candidate failing never aborts the others. */
export const BatchCandidateReviewed = z.object({
  ...Ok,
  action: z.enum(CANDIDATE_REVIEW_ACTIONS),
  results: z.array(
    z.union([
      z.object({
        candidateId: z.string(),
        ok: z.literal(true),
        outcome: z.literal("applied"),
        fromStatus: CandidateStatus,
        toStatus: CandidateStatus,
        enqueued: z.boolean(),
      }),
      z.object({
        candidateId: z.string(),
        ok: z.literal(true),
        outcome: z.literal("noop"),
        reason: z.string(),
        status: CandidateStatus,
      }),
      z.object({
        candidateId: z.string(),
        ok: z.literal(false),
        reason: z.literal("illegal"),
        detail: z.string(),
        status: CandidateStatus,
      }),
      z.object({
        candidateId: z.string(),
        ok: z.literal(false),
        reason: z.literal("stale"),
        stale: z.literal(true),
        status: CandidateStatus,
      }),
      z.object({ candidateId: z.string(), ok: z.literal(false), reason: z.literal("not-found") }),
    ]),
  ),
  summary: z.object({ total: z.number(), applied: z.number(), noop: z.number(), failed: z.number() }),
});

// ---- canonical conflicts and deleted identities -----------------------------

const DependentData = z.object({
  highlights: z.number(),
  readingProgress: z.number(),
  readingListItems: z.number(),
  articleMastery: z.number(),
  quizAttempts: z.number(),
  pronunciationAttempts: z.number(),
  tutorMessages: z.number(),
  difficultyFeedback: z.number(),
});
const ConflictSummary = z.object({
  id: z.string(),
  providerKey: z.string(),
  identityVersion: z.number(),
  canonicalKey: z.string(),
  challengerKey: z.string(),
  incumbentCandidateId: z.string().nullable(),
  status: ConflictStatus,
  reason: z.string().nullable(),
  detectedAt: IsoDateTime,
  resolvedAt: IsoDateTime.nullable(),
  resolvedBy: z.string().nullable(),
  conflictingArticleIds: z.array(z.string()),
  dependentData: DependentData,
});
export const ConflictsQuery = z.object({
  status: lenientEnumQuery(CONFLICT_STATUSES),
  providerKey: filterQuery(200),
  offset: OFFSET,
  limit: clampedIntQuery(1, 200, 50),
});
export const ConflictList = z.object({
  conflicts: z.array(ConflictSummary),
  total: z.number(),
  offset: z.number(),
  limit: z.number(),
});
export const ConflictDetail = ConflictSummary.extend({
  kind: z.enum(["type-a", "type-b"]),
  articles: z.array(z.object({ articleId: z.string(), dependentData: DependentData })),
  incumbentArticle: z.object({ id: z.string(), title: z.string(), slug: z.string().nullable() }).nullable(),
});
export const ResolveConflictBody = z.object({
  /** Type A: the surviving public article (one of the participants). */
  survivingArticleId: z.string().trim().min(1).max(200).optional(),
  /** Type B: keep the incumbent or promote the challenger. */
  canonical: z.enum(["incumbent", "challenger"]).optional(),
  reason: Reason,
  confirm: z.boolean(),
  /** Type A only: move the losers' reader data onto the survivor. */
  migrateReaderData: z.boolean().optional(),
});
const MigrationCounts = z.object({ repointed: z.number(), merged: z.number(), skipped: z.number() });
export const ConflictResolved = z.union([
  z.object({
    ...Ok,
    outcome: z.literal("applied"),
    conflictId: z.string(),
    survivingArticleId: z.string(),
    loserArticleIds: z.array(z.string()),
    survivorCandidateId: z.string(),
    migration: z
      .object({
        readingProgress: MigrationCounts,
        readingListItems: MigrationCounts,
        highlights: MigrationCounts,
        articleMastery: MigrationCounts,
        difficultyFeedback: MigrationCounts,
        tutorMessages: MigrationCounts,
        quizAttempts: MigrationCounts,
        pronunciationAttempts: MigrationCounts,
      })
      .optional(),
  }),
  z.object({
    ...Ok,
    outcome: z.literal("applied-type-b"),
    conflictId: z.string(),
    canonical: z.enum(["incumbent", "challenger"]),
    winnerCandidateId: z.string(),
    loserCandidateId: z.string().nullable(),
    archivedArticleId: z.string().nullable(),
  }),
  z.object({
    ...Ok,
    outcome: z.literal("noop"),
    conflictId: z.string(),
    reason: z.string(),
    status: ConflictStatus,
  }),
]);

export const DeletedArticlesQuery = z.object({
  providerKey: filterQuery(200),
  offset: OFFSET,
  limit: clampedIntQuery(1, 200, 50),
});
export const DeletedArticleList = z.object({
  candidates: z.array(
    z.object({
      id: z.string(),
      providerKey: z.string(),
      discoverySourceId: z.string().nullable(),
      identityVersion: z.number(),
      provisionalKey: z.string(),
      canonicalKey: z.string().nullable(),
      status: CandidateStatus,
      terminalReason: z.string().nullable(),
      articleDeletedAt: IsoDateTime.nullable(),
      ingestedAt: IsoDateTime.nullable(),
      firstObservedAt: IsoDateTime,
      lastObservedAt: IsoDateTime,
      observationCount: z.number(),
    }),
  ),
  total: z.number(),
  offset: z.number(),
  limit: z.number(),
});
export const RecoverDeletedBody = z.object({ reason: Reason, confirm: z.boolean() });
export const DeletedArticleRecovered = z.object({
  ...Ok,
  outcome: z.literal("recovered"),
  candidateId: z.string(),
  jobId: z.string(),
  dedupeKey: z.string(),
  processingVersion: z.number(),
});

// ---- historical backfill ----------------------------------------------------

const BackfillRun = z.object({
  id: z.string(),
  providerKey: z.string(),
  discoverySourceId: z.string().nullable(),
  actorId: z.string().nullable(),
  reason: z.string(),
  requestedWindowStart: IsoDateTime.nullable(),
  requestedWindowEnd: IsoDateTime.nullable(),
  requestedMaxItems: z.number(),
  windowStart: IsoDateTime.nullable(),
  windowEnd: IsoDateTime.nullable(),
  maxItems: z.number(),
  status: BackfillRunStatus,
  checkpointCursor: z.string().nullable(),
  matchedCount: z.number(),
  reactivatedCount: z.number(),
  skippedCount: z.number(),
  failedCount: z.number(),
  warnings: z.array(z.string()),
  startedAt: IsoDateTime.nullable(),
  completedAt: IsoDateTime.nullable(),
  cancelledAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export const BackfillRunsQuery = z.object({
  status: lenientEnumQuery(BACKFILL_RUN_STATUSES),
  providerKey: filterQuery(200),
  offset: OFFSET,
  limit: clampedIntQuery(1, 200, 50),
});
export const BackfillRunList = z.object({ runs: z.array(BackfillRun), total: z.number(), offset: z.number(), limit: z.number() });
export const BackfillRunEnvelope = z.object({ run: BackfillRun });
export const CreateBackfillBody = z.object({
  providerKey: z.string().trim().min(1).max(200),
  discoverySourceId: z.string().trim().min(1).max(200).optional(),
  reason: Reason,
  /** ISO date-times; open edges are bounded by policy. */
  windowStart: z.string().trim().min(1).max(40).optional(),
  windowEnd: z.string().trim().min(1).max(40).optional(),
  maxItems: z.number().int().min(1).max(1_000_000),
  /** Counts only: no run, no job, no fetch. */
  dryRun: z.boolean().optional(),
});
export const BackfillCreated = z.union([
  z.object({
    ...Ok,
    dryRun: z.literal(true),
    effective: z.object({ windowStart: IsoDateTime, windowEnd: IsoDateTime, maxItems: z.number() }),
    warnings: z.array(z.string()),
    preview: z.object({
      eligibleCount: z.number(),
      observedBaselineCount: z.number(),
      observedShadowCount: z.number(),
      skippedOutsideWindowCount: z.number(),
      knownWithArticleCount: z.number(),
      effectiveReactivationCount: z.number(),
    }),
  }),
  z.object({ ...Ok, dryRun: z.literal(false), run: BackfillRun.nullable() }),
]);
export const BACKFILL_CONTROL_ACTIONS = ["pause", "resume", "cancel"] as const;
export const BackfillControlBody = z.object({ action: z.enum(BACKFILL_CONTROL_ACTIONS), reason: Reason.optional() });
export const BackfillControlled = z.union([
  z.object({
    ...Ok,
    outcome: z.literal("applied"),
    action: z.enum(BACKFILL_CONTROL_ACTIONS),
    fromStatus: BackfillRunStatus,
    toStatus: BackfillRunStatus,
  }),
  z.object({
    ...Ok,
    outcome: z.literal("noop"),
    action: z.enum(BACKFILL_CONTROL_ACTIONS),
    reason: z.string(),
    status: BackfillRunStatus,
  }),
]);

// ---- processing jobs --------------------------------------------------------

const AdminJob = z.object({
  id: z.string(),
  type: z.string(),
  status: z.string(),
  attempts: z.number(),
  maxAttempts: z.number(),
  priority: z.number(),
  articleId: z.string().nullable(),
  feature: z.string().nullable(),
  dedupeKey: z.string().nullable(),
  /** The request that enqueued the job (its logs, AI calls, and errors share it). */
  originRequestId: z.string().nullable(),
  lastError: z.string().nullable(),
  runAfter: IsoDateTime,
  lockedBy: z.string().nullable(),
  lockedAt: IsoDateTime.nullable(),
  lockAgeMs: z.number().nullable(),
  startedAt: IsoDateTime.nullable(),
  completedAt: IsoDateTime.nullable(),
  failedAt: IsoDateTime.nullable(),
  deadLetteredAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export const AdminJobsQuery = z.object({
  status: filterQuery(200),
  type: filterQuery(200),
  articleId: filterQuery(200),
  /** Failure-reason filter. */
  reason: filterQuery(200),
  stuck: z
    .string()
    .optional()
    .transform((raw) => raw === "1" || raw === "true"),
  page: clampedIntQuery(1, 10_000, 1),
});
export const AdminJobList = z.object({
  jobs: z.array(AdminJob),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  totalPages: z.number(),
  status: z.string().nullable(),
  type: z.string().nullable(),
  articleId: z.string().nullable(),
  failureReason: z.string().nullable(),
  stuck: z.boolean(),
  dashboard: z.object({
    byStatus: z.record(z.string(), z.number()),
    byType: z.record(z.string(), z.number()),
    total: z.number(),
    stuck: z.number(),
    recentFailures: z.array(AdminJob),
    deadLetter: z.array(AdminJob),
  }),
});
export const JOB_ACTIONS = ["retry", "cancel", "archive"] as const;
export const JobActionBody = z.object({ action: z.enum(JOB_ACTIONS) });
export const JobActionApplied = z.object({
  ...Ok,
  action: z.enum(JOB_ACTIONS),
  job: z.object({ id: z.string(), status: z.string(), type: z.string() }),
});
export const PROCESSING_FEATURES = ["difficulty", "tags", "vocabulary", "quiz", "translation", "speech", "grammar"] as const;
export const ProcessingBackfillBody = z.object({
  features: z.array(z.enum(PROCESSING_FEATURES)).max(PROCESSING_FEATURES.length),
  mode: z.enum(["missing", "rebuild"]).optional(),
  reason: Reason,
  dryRun: z.boolean().optional(),
  batchCap: z.number().int().min(1).max(500).optional(),
  status: z.string().trim().max(40).optional(),
  category: z.string().trim().max(120).optional(),
  translateLangs: z.array(z.string().trim().min(1).max(10)).max(20).optional(),
  articleIds: z.array(Id).max(500).optional(),
});
export const ProcessingBackfillResult = z.object({
  dryRun: z.boolean(),
  mode: z.enum(["missing", "rebuild"]),
  features: z.array(z.string()),
  reason: z.string(),
  scanned: z.number(),
  matched: z.number(),
  cap: z.number(),
  enqueued: z.number(),
  skippedExisting: z.number(),
  cleared: z.number(),
  jobIds: z.array(z.string()),
  plan: z.array(z.object({ articleId: z.string(), feature: z.string(), dedupeKey: z.string() })),
});

// ---- members and invitations ------------------------------------------------

export const ACCOUNT_ROLES = ["Admin", "Reader", "Moderator", "ContentEditor", "SupportAgent"] as const;
export const MemberRoleBody = z.object({ role: z.enum(ACCOUNT_ROLES) });
export const MemberRoleChanged = z.object({ ...Ok, role: z.enum(ACCOUNT_ROLES) });
export const SUPPORT_ACTIONS = ["revoke_sessions", "export", "repair", "resend_help"] as const;
export const SupportActionBody = z.object({ action: z.enum(SUPPORT_ACTIONS) });
/** Shape depends on the action: sessions revoked, exported data, repair counts, or delivery. */
export const SupportActionResult = z.discriminatedUnion("action", [
  z.object({ ...Ok, action: z.literal("revoke_sessions"), revoked: z.number() }),
  z.object({ ...Ok, action: z.literal("export"), data: z.unknown() }),
  z.object({ ...Ok, action: z.literal("repair"), articleCount: z.number(), enqueued: z.number() }),
  z.object({ ...Ok, action: z.literal("resend_help"), delivered: z.boolean(), reason: z.string() }),
]);

const InvitationStatus = z.enum(["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"]);
const InvitationView = z.object({
  id: z.string(),
  email: z.string(),
  status: InvitationStatus,
  expiresAt: IsoDateTime,
  createdAt: IsoDateTime,
  acceptedAt: IsoDateTime.nullable(),
  revokedAt: IsoDateTime.nullable(),
});
const Actor = z.object({ id: z.string(), name: z.string().nullable() }).nullable();
export const InvitationList = z.object({
  invitations: z.array(InvitationView.extend({ invitedBy: Actor, acceptedBy: Actor })),
});
export const CreateInvitationBody = z.object({
  email: z.string().trim().min(3).max(320),
  expiresAt: z.string().trim().min(1).max(100).optional(),
});
export const RotateInvitationBody = z.object({ expiresAt: z.string().trim().min(1).max(100).optional() });
export const InvitationGranted = z.object({
  ...Ok,
  invitation: InvitationView,
  acceptUrl: z.string(),
  delivery: z.union([
    z.object({ queued: z.literal(true) }),
    z.object({ queued: z.literal(false), reason: z.enum(["email_not_configured", "invalid_app_url"]) }),
  ]),
});
export const InvitationRevoked = z.object({ ...Ok, invitation: InvitationView });

// ---- organizations ----------------------------------------------------------

export const AdminOrganizationsQuery = z.object({
  q: filterQuery(200),
  page: PAGE,
  sort: z.string().max(40).optional(),
  order: z.string().max(10).optional(),
});
export const AdminOrganizationList = z.object({
  organizations: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      slug: z.string(),
      createdAt: IsoDateTime,
      memberCount: z.number(),
      classroomCount: z.number(),
    }),
  ),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  totalPages: z.number(),
  query: z.string(),
  sort: z.enum(["name", "createdAt", "members", "classrooms"]),
  order: z.enum(["asc", "desc"]),
});
export const AdminOrganizationDetail = z.object({
  organization: z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    createdAt: IsoDateTime,
    updatedAt: IsoDateTime,
    memberCount: z.number(),
    classroomCount: z.number(),
    members: z.array(
      z.object({
        userId: z.string(),
        role: MembershipRole,
        name: z.string().nullable(),
        email: z.string().nullable(),
        image: z.string().nullable(),
        joinedAt: IsoDateTime,
      }),
    ),
    classrooms: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        createdAt: IsoDateTime,
        teacherName: z.string().nullable(),
        teacherEmail: z.string().nullable(),
        assignmentCount: z.number(),
      }),
    ),
  }),
});
export const CreateAdminOrganizationBody = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().min(1).max(120).optional(),
  ownerUserId: Id,
});
export const AdminOrganizationCreated = z.object({
  ...Ok,
  organization: z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    createdAt: IsoDateTime,
    updatedAt: IsoDateTime,
  }),
  membership: z.object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    role: MembershipRole,
    createdAt: IsoDateTime,
    updatedAt: IsoDateTime,
  }),
});

// ---- security and observability ---------------------------------------------

export const AuditLogsQuery = z.object({
  page: PAGE,
  pageSize: clampedIntQuery(1, 100, 50),
  action: filterQuery(120),
  actorId: filterQuery(120),
  targetType: filterQuery(120),
});
export const AuditLogList = z.object({
  logs: z.array(
    z.object({
      id: z.string(),
      action: z.string(),
      actorId: z.string().nullable(),
      actorRole: z.string().nullable(),
      targetType: z.string(),
      targetId: z.string().nullable(),
      metadata: z.record(z.string(), z.unknown()).nullable(),
      requestId: z.string().nullable(),
      ipAddress: z.string().nullable(),
      userAgent: z.string().nullable(),
      createdAt: IsoDateTime,
    }),
  ),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
  totalPages: z.number(),
});

export const SECURITY_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export const SecurityEventsQuery = z.object({
  limit: clampedIntQuery(1, 500, 100),
  type: filterQuery(120),
  severity: z
    .string()
    .optional()
    .transform((raw) => {
      const value = (raw ?? "").trim().toLowerCase();
      return (SECURITY_SEVERITIES as readonly string[]).includes(value)
        ? (value as (typeof SECURITY_SEVERITIES)[number])
        : undefined;
    }),
});
export const SecurityEventList = z.object({
  events: z.array(
    z.object({
      type: z.string(),
      severity: z.enum(SECURITY_SEVERITIES),
      route: z.string().optional(),
      status: z.number().optional(),
      actorId: z.string().optional(),
      ip: z.string().optional(),
      requestId: z.string().optional(),
      count: z.number(),
      alert: z.boolean(),
      meta: z.record(z.string(), z.unknown()).optional(),
      timestamp: z.string(),
    }),
  ),
  count: z.number(),
});

const SloKind = z.enum(["availability", "latency"]);
const SloCategory = z.enum(["interactive", "background"]);
export const SloStatus = z.object({
  catalog: z.array(
    z.object({
      key: z.string(),
      flow: z.string(),
      title: z.string(),
      description: z.string(),
      category: SloCategory,
      objective: z.number(),
      measurement: z.object({
        metric: z.enum(["api", "worker", "ai"]),
        kind: SloKind,
        routeExact: z.string().optional(),
        routePrefix: z.string().optional(),
        latencyThresholdMs: z.number().optional(),
      }),
    }),
  ),
  report: z.object({
    evaluatedAt: z.string(),
    total: z.number(),
    ok: z.number(),
    breaching: z.number(),
    noData: z.number(),
    slis: z.array(
      z.object({
        key: z.string(),
        flow: z.string(),
        title: z.string(),
        category: SloCategory,
        kind: SloKind,
        objective: z.number(),
        latencyThresholdMs: z.number().optional(),
        value: z.number().nullable(),
        sampleCount: z.number(),
        status: z.enum(["ok", "breaching", "no_data"]),
      }),
    ),
  }),
});

// ---- error tracking ---------------------------------------------------------

export const ERROR_GROUP_STATUSES = ["OPEN", "RESOLVED", "IGNORED"] as const;
export const ERROR_WINDOWS = ["24h", "7d", "30d"] as const;
export const ERROR_SOURCES = ["server", "worker", "client", "unknown"] as const;
export const ErrorGroupsQuery = z.object({
  /** Omitted (or `all`) lists every status. */
  status: z.enum(ERROR_GROUP_STATUSES).optional().catch(undefined),
  source: z.enum(ERROR_SOURCES).optional().catch(undefined),
  window: z.enum(ERROR_WINDOWS).catch("24h").default("24h"),
  /** Name, message, or fingerprint text, or the start of a request id (a support reference). */
  q: filterQuery(200),
  /** Only groups first seen in the running release. */
  newInRelease: z
    .string()
    .optional()
    .transform((raw) => raw === "1" || raw === "true"),
  page: PAGE,
});
const ErrorGroupFields = {
  id: z.string(),
  fingerprint: z.string(),
  name: z.string(),
  message: z.string(),
  source: z.string(),
  severity: z.string(),
  status: z.enum(ERROR_GROUP_STATUSES),
  count: z.number(),
  firstSeenAt: IsoDateTime,
  lastSeenAt: IsoDateTime,
  firstRelease: z.string(),
  lastRelease: z.string(),
  lastRoute: z.string().nullable(),
  regressedAt: IsoDateTime.nullable(),
};
export const ErrorGroupList = z.object({
  groups: z.array(z.object({ ...ErrorGroupFields, windowCount: z.number() })),
  total: z.number(),
  page: z.number(),
  pageCount: z.number(),
  /** The running release, for "new in this release". */
  release: z.string(),
});
export const ErrorGroupDetail = z.object({
  group: z.object({
    ...ErrorGroupFields,
    topFrame: z.string().nullable(),
    resolvedAt: IsoDateTime.nullable(),
    daily: z.array(z.object({ day: z.string(), count: z.number() })),
    occurrences: z.array(
      z.object({
        id: z.string(),
        occurredAt: IsoDateTime,
        requestId: z.string().nullable(),
        release: z.string(),
        route: z.string().nullable(),
        source: z.string(),
        severity: z.string(),
        client: z.string().nullable(),
        appVersion: z.string().nullable(),
        extra: z.record(z.string(), z.unknown()),
      }),
    ),
  }),
});
export const UpdateErrorGroupBody = z.object({ status: z.enum(ERROR_GROUP_STATUSES) });
export const ErrorGroupUpdated = z.object({ ...Ok, id: z.string(), status: z.enum(ERROR_GROUP_STATUSES) });
