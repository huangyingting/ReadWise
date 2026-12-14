import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { runBackfill, BackfillError } from "@/lib/processing/backfill";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";

async function runBackfillOrApiError(input: Parameters<typeof runBackfill>[0]) {
  try {
    return await runBackfill(input);
  } catch (err) {
    if (err instanceof BackfillError) throw new ApiError(err.status, err.message);
    throw err;
  }
}

/** Enqueues enrichment for articles missing (or rebuilding) features; audited with counts. */
export const POST = defineV1Route(endpoints.adminRunProcessingBackfill, async ({ req, body, session, requestId }) => {
  const result = await runBackfillOrApiError({
    features: body.features,
    mode: body.mode,
    reason: body.reason,
    operatorId: session.user.id,
    dryRun: body.dryRun,
    batchCap: body.batchCap,
    translateLangs: body.translateLangs,
    filter: { status: body.status, category: body.category, articleIds: body.articleIds },
  });
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminJobBackfill,
    targetType: "job_backfill",
    targetId: null,
    metadata: {
      mode: result.mode,
      features: result.features,
      reason: result.reason,
      dryRun: result.dryRun,
      scanned: result.scanned,
      matched: result.matched,
      cap: result.cap,
      enqueued: result.enqueued,
      skippedExisting: result.skippedExisting,
      cleared: result.cleared,
    },
  });
  return result;
});
