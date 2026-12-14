import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import { applyBackfillControl } from "@/lib/scraper/incremental/backfill-commit";
import { getBackfillRun } from "@/lib/scraper/incremental/backfill-query";

const ILLEGAL_MESSAGE: Record<string, string> = {
  "not-active": "Only a running backfill can be paused",
  "not-paused": "Only a paused backfill can be resumed",
  "already-terminal": "Backfill has already finished and cannot be changed",
};

/** One backfill run's status and progress. */
export const GET = defineV1Route(endpoints.adminGetBackfillRun, async ({ params }) => {
  const run = await getBackfillRun(params.id);
  if (!run) throw new ApiError(404, "Backfill run not found");
  return { run };
});

/**
 * Pauses, resumes, or cancels a run. Never widens the approved range; repeats
 * are no-ops. Only a state change is audited.
 */
export const POST = defineV1Route(endpoints.adminControlBackfillRun, async ({ req, params, body, session, requestId }) => {
  const outcome = await applyBackfillControl({ runId: params.id, action: body.action });
  if (!outcome.ok) {
    if (outcome.reason === "not-found") throw new ApiError(404, "Backfill run not found");
    if (outcome.reason === "stale") {
      throw new ApiError(409, "Backfill run changed concurrently; refresh and retry", {
        code: "stale",
        details: { status: outcome.status },
      });
    }
    throw new ApiError(409, ILLEGAL_MESSAGE[outcome.illegal] ?? "Control action not allowed", {
      code: "illegal",
      details: { detail: outcome.illegal, status: outcome.status },
    });
  }
  if (outcome.kind === "noop") {
    return { ok: true as const, outcome: "noop" as const, action: outcome.action, reason: outcome.reason, status: outcome.status };
  }
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminBackfillControl,
    targetType: "backfill_run",
    targetId: params.id,
    metadata: {
      action: outcome.action,
      fromStatus: outcome.fromStatus,
      toStatus: outcome.toStatus,
      ...(body.reason ? { reason: body.reason } : {}),
    },
  });
  return {
    ok: true as const,
    outcome: "applied" as const,
    action: outcome.action,
    fromStatus: outcome.fromStatus,
    toStatus: outcome.toStatus,
  };
});
