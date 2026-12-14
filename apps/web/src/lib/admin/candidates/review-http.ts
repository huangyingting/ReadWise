/**
 * Shared HTTP mapping for candidate review outcomes: errors and the audit entry
 * (single and batch review use the same rules).
 */
import { ApiError } from "@/lib/api/handler";
import { AUDIT_ACTIONS, recordAuditFromRequest, type AuditRequestInput } from "@/lib/security/audit";
import { REASON_REQUIRED_ACTIONS, type CandidateReviewAction } from "@/lib/scraper/incremental/candidate-review-policy";
import type { CandidateReviewOutcome } from "@/lib/scraper/incremental/candidate-review-commit";

const ILLEGAL_MESSAGE: Record<string, string> = {
  "has-article": "Candidate is linked to a public article and cannot be reviewed",
  "not-reviewable": "Candidate is not in a reviewable state for this action",
  "not-rejected": "Candidate is not rejected; only a rejected candidate can be reactivated",
};

/** `reject` and `reactivate` are policy-sensitive and need an audit reason. */
export function requireReviewReason(action: CandidateReviewAction, reason: string | undefined, noun: string): void {
  if (REASON_REQUIRED_ACTIONS.includes(action) && !reason) {
    throw new ApiError(400, `A reason is required to ${action} ${noun}`);
  }
}

/** Throws the client-safe error for a failed outcome (404 not found, 409 stale or illegal). */
export function throwReviewFailure(outcome: Extract<CandidateReviewOutcome, { ok: false }>): never {
  if (outcome.reason === "not-found") throw new ApiError(404, "Candidate not found");
  if (outcome.reason === "stale") {
    throw new ApiError(409, "Candidate changed concurrently; refresh and retry", {
      code: "stale",
      details: { status: outcome.status },
    });
  }
  throw new ApiError(409, ILLEGAL_MESSAGE[outcome.illegal] ?? "Review action not allowed", {
    code: "illegal",
    details: { detail: outcome.illegal, status: outcome.status },
  });
}

/** Audits a state-changing review (ids, statuses, reason category). */
export async function auditAppliedReview(
  request: Pick<AuditRequestInput, "req" | "session" | "requestId">,
  outcome: Extract<CandidateReviewOutcome, { ok: true; kind: "applied" }>,
  extra: { reason?: string; batch?: boolean },
): Promise<void> {
  await recordAuditFromRequest({
    ...request,
    action: outcome.action === "reactivate" ? AUDIT_ACTIONS.adminCandidateReactivate : AUDIT_ACTIONS.adminCandidateReview,
    targetType: "crawl_candidate",
    targetId: outcome.candidateId,
    metadata: {
      action: outcome.action,
      fromStatus: outcome.fromStatus,
      toStatus: outcome.toStatus,
      enqueued: outcome.enqueued,
      ...(extra.batch ? { batch: true } : {}),
      ...(extra.reason ? { reason: extra.reason } : {}),
    },
  });
}
