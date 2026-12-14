import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import { recoverDeletedCandidate } from "@/lib/scraper/incremental/deleted-article-recovery";

/**
 * Re-admits one deleted identity for a fresh ingest (not a content restore):
 * clears the DELETED terminal, bumps the processing version, and enqueues one
 * ingest job. Needs a reason and `confirm: true`; a concurrent recovery is a 409.
 */
export const POST = defineV1Route(endpoints.adminRecoverDeletedArticle, async ({ req, params, body, session, requestId }) => {
  if (!body.confirm) throw new ApiError(400, "Confirmation is required to recover a deleted article identity");
  const outcome = await recoverDeletedCandidate(params.id);
  if (!outcome.ok) {
    if (outcome.reason === "not-found") throw new ApiError(404, "Deleted candidate not found");
    if (outcome.reason === "ineligible") {
      throw new ApiError(409, "Candidate is not a deleted identity and cannot be recovered", {
        code: "ineligible",
        details: { status: outcome.status },
      });
    }
    throw new ApiError(409, "Candidate changed concurrently; refresh and retry", { code: "conflict" });
  }
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminArticleRecover,
    targetType: "crawl_candidate",
    targetId: outcome.candidateId,
    metadata: { jobId: outcome.jobId, processingVersion: outcome.processingVersion, reason: body.reason },
  });
  return {
    ok: true as const,
    outcome: "recovered" as const,
    candidateId: outcome.candidateId,
    jobId: outcome.jobId,
    dedupeKey: outcome.dedupeKey,
    processingVersion: outcome.processingVersion,
  };
});
