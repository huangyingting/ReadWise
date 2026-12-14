import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import { scraperBackfillMaxItemsCeiling, scraperBackfillMaxWindowDays } from "@/lib/runtime-config/scraper";
import { resolveEffectiveBackfillBounds } from "@/lib/scraper/incremental/backfill-policy";
import { getBackfillRun, listBackfillRuns, previewBackfill } from "@/lib/scraper/incremental/backfill-query";
import { createBackfillRun } from "@/lib/scraper/incremental/backfill-commit";

const BOUNDS_ERROR: Record<string, string> = {
  "invalid-max-items": "maxItems must be a positive integer",
  "invalid-window-order": "windowStart must be on or before windowEnd",
  "invalid-window-start": "windowStart is not a valid date",
  "invalid-window-end": "windowEnd is not a valid date",
};

/** An optional ISO date edge; malformed values are a 400. */
function windowEdge(raw: string | undefined, reason: "invalid-window-start" | "invalid-window-end"): Date | null {
  if (raw === undefined) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) throw new ApiError(400, BOUNDS_ERROR[reason], { code: reason });
  return parsed;
}

/** Historical backfill runs, newest first. */
export const GET = defineV1Route(endpoints.adminListBackfillRuns, async ({ query }) => listBackfillRuns(query));

/**
 * Starts a bounded, low-priority historical backfill — or, with `dryRun`,
 * returns counts only (no run, no job, no fetch). Bounds are clamped to the
 * configured ceilings; a real run is audited with requested and effective
 * bounds.
 */
export const POST = defineV1Route(endpoints.adminCreateBackfillRun, async ({ req, body, session, requestId }) => {
  const requested = {
    windowStart: windowEdge(body.windowStart, "invalid-window-start"),
    windowEnd: windowEdge(body.windowEnd, "invalid-window-end"),
    maxItems: body.maxItems,
  };
  const resolved = resolveEffectiveBackfillBounds(
    requested,
    { maxItemsCeiling: scraperBackfillMaxItemsCeiling(), maxWindowDays: scraperBackfillMaxWindowDays() },
    new Date(),
  );
  if (!resolved.ok) {
    throw new ApiError(400, BOUNDS_ERROR[resolved.reason] ?? "Invalid backfill bounds", { code: resolved.reason });
  }

  const discoverySourceId = body.discoverySourceId ?? null;
  if (body.dryRun) {
    const preview = await previewBackfill({ providerKey: body.providerKey, discoverySourceId }, resolved.effective);
    return { ok: true as const, dryRun: true as const, effective: resolved.effective, warnings: resolved.warnings, preview };
  }

  const created = await createBackfillRun({
    providerKey: body.providerKey,
    discoverySourceId,
    actorId: session.user.id,
    reason: body.reason,
    requested,
    effective: resolved.effective,
    warnings: resolved.warnings,
  });
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminBackfillCreate,
    targetType: "backfill_run",
    targetId: created.id,
    metadata: {
      providerKey: body.providerKey,
      ...(discoverySourceId ? { discoverySourceId } : {}),
      reason: body.reason,
      requestedMaxItems: body.maxItems,
      effectiveMaxItems: resolved.effective.maxItems,
      effectiveWindowStart: resolved.effective.windowStart.toISOString(),
      effectiveWindowEnd: resolved.effective.windowEnd.toISOString(),
      warnings: resolved.warnings,
    },
  });
  return { ok: true as const, dryRun: false as const, run: await getBackfillRun(created.id) };
});
