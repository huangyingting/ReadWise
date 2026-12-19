import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import { scraperForceRescrapeEnabled } from "@/lib/runtime-config/scraper";
import { isScraperFeatureEnabled } from "@/lib/runtime-config/feature-flags";
import { articleHtmlToReaderText } from "@/lib/content-pipeline";
import { requestForceRescrape } from "@/lib/scraper/incremental/force-rescrape-runner";
import { createAnnotationMigrator } from "@/lib/scraper/incremental/annotation-migrator";
import { createProductionRescrapePreparer } from "@/lib/scraper/incremental/rescrape-preparer";
import { getForceRescrapeStatus } from "@/lib/scraper/incremental/force-rescrape-query";

/**
 * Production seams. The Reader derives highlight offsets with
 * `articleHtmlToReaderText`, so re-anchoring and moderation must derive the
 * proposed version's text the same way; the scraper module takes it injected
 * to keep its one-way boundary.
 */
const productionAnnotationMigrator = createAnnotationMigrator({ deriveReaderText: articleHtmlToReaderText });
const productionRescrapePreparer = createProductionRescrapePreparer({ deriveReaderText: articleHtmlToReaderText });

/** Client-safe message for each ineligible target (never leaks internals). */
const INELIGIBLE_MESSAGE: Record<string, string> = {
  "not-found": "Article not found",
  "not-public": "Only a public library article can be force-rescraped",
  "missing-source-url": "Article has no source URL to refetch",
  "taken-down": "A taken-down or unpublished article cannot be force-rescraped",
};

/**
 * The only sanctioned path to refresh one known public article. A `reason` is
 * mandatory; `dryRun` returns a metadata-only preview. A real request fetches
 * and validates a replacement into a pending version and activates it only
 * after every gate passes; otherwise it records a controlled failure and keeps
 * the current version. `SCRAPER_FORCE_RESCRAPE=false` or
 * `FEATURE_SCRAPER_ENABLED=false` disables it (503).
 */
export const POST = defineV1Route(endpoints.adminForceRescrape, async ({ req, params, body, session, requestId }) => {
  if (!scraperForceRescrapeEnabled() || !isScraperFeatureEnabled()) {
    throw new ApiError(503, "Force-rescrape is disabled", { code: "disabled" });
  }
  const outcome = await requestForceRescrape(
    { articleId: params.id, reason: body.reason, requestedById: session.user.id, dryRun: body.dryRun ?? false },
    { annotationMigrator: productionAnnotationMigrator, prepareDraft: productionRescrapePreparer },
  );

  if (!outcome.ok) {
    if (outcome.kind === "conflict") {
      throw new ApiError(409, "A force-rescrape is already in progress for this article", { code: "conflict" });
    }
    throw new ApiError(
      outcome.reason === "not-found" ? 404 : 409,
      INELIGIBLE_MESSAGE[outcome.reason] ?? "Article cannot be force-rescraped",
      { code: outcome.reason },
    );
  }
  if (outcome.kind === "dry-run") return { ok: true as const, dryRun: true as const, preview: outcome.preview };

  const audit = { req, session, requestId, targetType: "article", targetId: outcome.articleId } as const;
  if (outcome.kind === "activated") {
    await recordAuditFromRequest({
      ...audit,
      action: AUDIT_ACTIONS.adminForceRescrapeActivate,
      metadata: {
        reason: body.reason,
        versionId: outcome.versionId,
        ...(outcome.supersededVersionId ? { supersededVersionId: outcome.supersededVersionId } : {}),
        outcome: "activated",
      },
    });
    return {
      ok: true as const,
      dryRun: false as const,
      outcome: "activated" as const,
      articleId: outcome.articleId,
      versionId: outcome.versionId,
      supersededVersionId: outcome.supersededVersionId,
    };
  }
  // Controlled failure: the active version and all reader access are retained.
  await recordAuditFromRequest({
    ...audit,
    action: AUDIT_ACTIONS.adminForceRescrapeFail,
    metadata: { reason: body.reason, versionId: outcome.versionId, failureReason: outcome.reason, outcome: "failed" },
  });
  return {
    ok: true as const,
    dryRun: false as const,
    outcome: "failed" as const,
    articleId: outcome.articleId,
    versionId: outcome.versionId,
    reason: outcome.reason,
  };
});

/** An article's active and pending versions, history, and the annotation count gating activation. */
export const GET = defineV1Route(endpoints.adminGetForceRescrape, async ({ params }) => {
  const status = await getForceRescrapeStatus(params.id);
  if (!status) throw new ApiError(404, "Article not found");
  return { status };
});
