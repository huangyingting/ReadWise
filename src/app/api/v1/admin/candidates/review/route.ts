import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { applyCandidateReview, type CandidateReviewOutcome } from "@/lib/scraper/incremental/candidate-review-commit";
import { auditAppliedReview, requireReviewReason } from "@/lib/admin/candidates/review-http";

function batchItem(outcome: CandidateReviewOutcome) {
  const candidateId = outcome.candidateId;
  if (outcome.ok) {
    return outcome.kind === "applied"
      ? {
          candidateId,
          ok: true as const,
          outcome: "applied" as const,
          fromStatus: outcome.fromStatus,
          toStatus: outcome.toStatus,
          enqueued: outcome.enqueued,
        }
      : { candidateId, ok: true as const, outcome: "noop" as const, reason: outcome.reason, status: outcome.status };
  }
  if (outcome.reason === "illegal") {
    return { candidateId, ok: false as const, reason: "illegal" as const, detail: outcome.illegal, status: outcome.status };
  }
  if (outcome.reason === "stale") {
    return { candidateId, ok: false as const, reason: "stale" as const, stale: true as const, status: outcome.status };
  }
  return { candidateId, ok: false as const, reason: "not-found" as const };
}

/**
 * Applies one review action to up to 100 candidates. Each is processed
 * independently and idempotently, so the result lists a per-item outcome plus
 * a summary; one failure never aborts the rest.
 */
export const POST = defineV1Route(endpoints.adminReviewCandidates, async ({ req, body, session, requestId }) => {
  requireReviewReason(body.action, body.reason, "candidates");
  const ids = [...new Set(body.ids)];
  if (ids.length === 0) throw new ApiError(400, "At least one candidate id is required");

  const results = [];
  const summary = { total: ids.length, applied: 0, noop: 0, failed: 0 };
  for (const candidateId of ids) {
    const outcome = await applyCandidateReview({ candidateId, action: body.action });
    results.push(batchItem(outcome));
    if (outcome.ok && outcome.kind === "applied") {
      summary.applied += 1;
      await auditAppliedReview({ req, session, requestId }, outcome, { reason: body.reason, batch: true });
    } else if (outcome.ok) {
      summary.noop += 1;
    } else {
      summary.failed += 1;
    }
  }
  return { ok: true as const, action: body.action, results, summary };
});
