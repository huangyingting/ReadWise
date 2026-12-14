/**
 * Contract-shaped admin fixtures for `/api/v1/admin/*` route tests. v1 routes
 * parse their responses against `@readwise/contracts`, so mocked domain
 * results must carry every field the contract requires; tests override only
 * what they assert on.
 */
const AT = new Date("2026-01-01T00:00:00.000Z");

type Row = Record<string, unknown>;

export function backfillRun(overrides: Row = {}): Row {
  return {
    id: "run-1",
    providerKey: "undark",
    discoverySourceId: null,
    actorId: null,
    reason: "gap remediation",
    requestedWindowStart: null,
    requestedWindowEnd: null,
    requestedMaxItems: 100,
    windowStart: null,
    windowEnd: null,
    maxItems: 100,
    status: "RUNNING",
    checkpointCursor: null,
    matchedCount: 0,
    reactivatedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    warnings: [],
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function backfillPreview(overrides: Row = {}): Row {
  return {
    eligibleCount: 0,
    observedBaselineCount: 0,
    observedShadowCount: 0,
    skippedOutsideWindowCount: 0,
    knownWithArticleCount: 0,
    effectiveReactivationCount: 0,
    ...overrides,
  };
}

export function reviewCandidate(overrides: Row = {}): Row {
  return {
    id: "cand-1",
    providerKey: "undark",
    discoverySourceId: null,
    identityVersion: 1,
    provisionalKey: "hash-1",
    canonicalKey: null,
    status: "NEEDS_REVIEW",
    observedInBaseline: false,
    firstObservedAt: AT,
    lastObservedAt: AT,
    observationCount: 1,
    reviewReason: null,
    terminalAt: null,
    dateProvenance: "UNKNOWN",
    trustedPublishedAt: null,
    lastFailureReason: null,
    ingestAttemptCount: 0,
    hasArticle: false,
    ...overrides,
  };
}

export function dependentData(overrides: Row = {}): Row {
  return {
    highlights: 0,
    readingProgress: 0,
    readingListItems: 0,
    articleMastery: 0,
    quizAttempts: 0,
    pronunciationAttempts: 0,
    tutorMessages: 0,
    difficultyFeedback: 0,
    ...overrides,
  };
}

export function canonicalConflict(overrides: Row = {}): Row {
  return {
    id: "conf-1",
    providerKey: "undark",
    identityVersion: 1,
    canonicalKey: "canon-1",
    challengerKey: "chal-1",
    incumbentCandidateId: null,
    status: "OPEN",
    reason: null,
    detectedAt: AT,
    resolvedAt: null,
    resolvedBy: null,
    conflictingArticleIds: [],
    dependentData: dependentData(),
    ...overrides,
  };
}

export function deletedCandidate(overrides: Row = {}): Row {
  return {
    id: "cand-1",
    providerKey: "undark",
    discoverySourceId: null,
    identityVersion: 1,
    provisionalKey: "hash-1",
    canonicalKey: null,
    status: "INGESTED",
    terminalReason: null,
    articleDeletedAt: AT,
    ingestedAt: AT,
    firstObservedAt: AT,
    lastObservedAt: AT,
    observationCount: 1,
    ...overrides,
  };
}

export function discoverySourceMetrics(overrides: Row = {}, metrics: Row = {}): Row {
  return {
    id: "src-1",
    providerKey: "undark",
    sourceKey: "feed",
    definitionVersion: 1,
    metrics: {
      status: "healthy-caught-up",
      role: "PRIMARY_FEED",
      lifecycleMode: "ACTIVE",
      automationPolicy: "SCHEDULED",
      health: "HEALTHY",
      gapState: "NONE",
      zeroDiscoveryStreak: 0,
      consecutiveFailures: 0,
      backoffLevel: 0,
      backoffActive: false,
      watermarkAt: null,
      watermarkStallSeconds: null,
      lastRunAt: null,
      lastRunAgeSeconds: null,
      nextRunAt: null,
      baselineCompletedAt: null,
      baselineObservedCount: 0,
      activatedAt: null,
      gapDetectedAt: null,
      gapAgeSeconds: null,
      candidateCounts: {},
      totalCandidates: 0,
      backlogCount: 0,
      discoveredCount: 0,
      ingestedCount: 0,
      rejectedCount: 0,
      failedCount: 0,
      conflictCount: 0,
      conflictRate: null,
      publicationToDiscoveryDelay: null,
      volumeAnomaly: "none",
      discoveryBudgetPerRun: null,
      validatorFailures: 0,
      hostPausedUntil: null,
      hostPauseActive: false,
      hostPauseSeconds: null,
      hostConsecutiveErrors: 0,
      hostLastFailureReason: null,
      discoveryBudgetExhausted: false,
      bodyBudgetExhausted: false,
      aiBudgetExhausted: false,
      backlogThrottleActive: false,
      backlogAlert: false,
      backlogUtilization: null,
      ...metrics,
    },
    ...overrides,
  };
}

export function trustPolicy(overrides: Row = {}): Row {
  return { autoPublishTrusted: false, canRepublishPublicly: false, canFetchAuthenticated: false, ...overrides };
}

export function trustEvidence(overrides: Row = {}): Row {
  return {
    sampleSize: 0,
    acceptedCount: 0,
    reviewRejectedCount: 0,
    decidedCount: 0,
    approvalRate: null,
    oldItemFalsePositives: 0,
    oldItemFalsePositiveRate: null,
    drift: {
      zeroDiscoveryStreak: 0,
      consecutiveFailures: 0,
      volumeAnomaly: "none",
      conflictRate: null,
      oldItemFalsePositives: 0,
    },
    ...overrides,
  };
}

export function trustSnapshot(overrides: Row = {}): Row {
  return {
    id: "src-1",
    providerKey: "undark",
    sourceKey: "feed",
    definitionVersion: 1,
    lifecycleMode: "ACTIVE",
    policy: trustPolicy(),
    evidence: trustEvidence(),
    eligibility: { eligible: false, blockers: [], warnings: [], evidence: trustEvidence() },
    ...overrides,
  };
}

export function contentVersion(overrides: Row = {}): Row {
  return {
    id: "ver-1",
    status: "ACTIVE",
    isActive: true,
    isPending: false,
    fingerprint: null,
    fingerprintVersion: null,
    extractorVersion: null,
    requestedById: null,
    reason: "initial",
    failureReason: null,
    wordCount: null,
    readingMinutes: null,
    derivedRegenerationRequestedAt: null,
    unresolvedAnchorCount: null,
    unresolvedAnchorIds: null,
    createdAt: AT,
    activatedAt: null,
    supersededAt: null,
    updatedAt: AT,
    ...overrides,
  };
}

export function adminJob(overrides: Row = {}): Row {
  return {
    id: "job-1",
    type: "ARTICLE_PROCESS",
    status: "PENDING",
    attempts: 0,
    maxAttempts: 3,
    priority: 0,
    articleId: null,
    feature: null,
    dedupeKey: null,
    lastError: null,
    runAfter: AT,
    lockedBy: null,
    lockedAt: null,
    lockAgeMs: null,
    startedAt: null,
    completedAt: null,
    failedAt: null,
    deadLetteredAt: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function seriesSummary(overrides: Row = {}): Row {
  return {
    id: "series-1",
    slug: "series",
    title: "Series",
    description: null,
    topic: null,
    targetLevelMin: null,
    targetLevelMax: null,
    status: "draft",
    public: false,
    articleCount: 0,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function seriesWithItems(overrides: Row = {}): Row {
  return { ...seriesSummary(), articleIds: [], ...overrides };
}

export function contentSource(overrides: Row = {}): Row {
  return {
    id: "cs-1",
    providerKey: "undark",
    displayName: "Undark",
    baseUrl: null,
    enabled: true,
    crawlPolicy: null,
    healthStatus: "unknown",
    lastError: null,
    lastCrawledAt: null,
    lastDiscoveryCount: 0,
    totalDiscovered: 0,
    totalScraped: 0,
    totalFailed: 0,
    totalDuplicates: 0,
    totalRejected: 0,
    consecutiveFailures: 0,
    consecutiveZeroDiscovery: 0,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function invitationRow(overrides: Row = {}): Row {
  return {
    id: "inv-1",
    email: "invitee@example.test",
    status: "PENDING",
    expiresAt: AT,
    createdAt: AT,
    acceptedAt: null,
    revokedAt: null,
    ...overrides,
  };
}

/** The machine-readable part of a v1 error body. */
export type V1ErrorBody = {
  error: string;
  code?: string;
  details?: Record<string, unknown>;
};
