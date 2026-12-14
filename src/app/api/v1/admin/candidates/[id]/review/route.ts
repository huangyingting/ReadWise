import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { applyCandidateReview } from "@/lib/scraper/incremental/candidate-review-commit";
import { auditAppliedReview, requireReviewReason, throwReviewFailure } from "@/lib/admin/candidates/review-http";

/**
 * Approves, rejects, or reactivates one candidate. Approval goes through the
 * normal ingest pipeline (idempotent); rejection is never rediscovered.
 * `applied` and `noop` succeed; stale or illegal transitions are 409s.
 */
export const POST = defineV1Route(endpoints.adminReviewCandidate, async ({ req, params, body, session, requestId }) => {
  requireReviewReason(body.action, body.reason, "a candidate");
  const outcome = await applyCandidateReview({ candidateId: params.id, action: body.action });
  if (!outcome.ok) throwReviewFailure(outcome);
  if (outcome.kind === "applied") {
    await auditAppliedReview({ req, session, requestId }, outcome, { reason: body.reason });
    return {
      ok: true as const,
      outcome: "applied" as const,
      action: outcome.action,
      candidateId: outcome.candidateId,
      fromStatus: outcome.fromStatus,
      toStatus: outcome.toStatus,
      enqueued: outcome.enqueued,
    };
  }
  return {
    ok: true as const,
    outcome: "noop" as const,
    action: outcome.action,
    candidateId: outcome.candidateId,
    reason: outcome.reason,
    status: outcome.status,
  };
});
