import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import { getSourceTrustSnapshot } from "@/lib/scraper/incremental/source-trust-query";
import { demoteSourceTrust, promoteSourceTrust } from "@/lib/scraper/incremental/source-trust-commit";

const FAILURE: Record<string, { status: number; message: string }> = {
  "source-not-found": { status: 404, message: "Discovery source not found" },
  "version-mismatch": { status: 409, message: "Definition version changed; refresh and retry" },
  busy: { status: 409, message: "Source is currently being processed by a worker" },
  ineligible: { status: 409, message: "Source does not meet the trust-promotion bar" },
  stale: { status: 409, message: "Source changed concurrently; refresh and retry" },
};

/** A source's trust policy, evidence summary, and reported promotion eligibility. */
export const GET = defineV1Route(endpoints.adminGetSourceTrust, async ({ params }) => {
  const source = await getSourceTrustSnapshot(params.id);
  if (!source) throw new ApiError(404, "Discovery source not found");
  return { source };
});

/**
 * Explicitly promotes or demotes a source's auto-publish trust. Version-scoped
 * (a re-versioned source is refused) and never automatic: promotion is refused
 * unless the eligibility report is clear. State changes are audited with the
 * before/after policy and an evidence summary.
 */
export const POST = defineV1Route(endpoints.adminChangeSourceTrust, async ({ req, params, body, session, requestId }) => {
  const input = { sourceId: params.id, definitionVersion: body.definitionVersion };
  const result = body.action === "promote" ? await promoteSourceTrust(input) : await demoteSourceTrust(input);
  if (!result.ok) {
    const failure = FAILURE[result.reason];
    throw new ApiError(failure.status, failure.message, {
      code: result.reason,
      ...(result.blockers ? { details: { blockers: result.blockers } } : {}),
    });
  }

  if (result.changed) {
    const evidence = result.evidence;
    await recordAuditFromRequest({
      req,
      session,
      requestId,
      action: AUDIT_ACTIONS.adminSourceTrustPromotion,
      targetType: "discovery_source",
      targetId: result.sourceId,
      metadata: {
        action: result.action,
        definitionVersion: result.definitionVersion,
        reason: body.reason,
        before: result.before,
        after: result.after,
        evidence: {
          sampleSize: evidence.sampleSize,
          approvalRate: evidence.approvalRate,
          oldItemFalsePositives: evidence.oldItemFalsePositives,
          oldItemFalsePositiveRate: evidence.oldItemFalsePositiveRate,
          zeroDiscoveryStreak: evidence.drift.zeroDiscoveryStreak,
          consecutiveFailures: evidence.drift.consecutiveFailures,
          volumeAnomaly: evidence.drift.volumeAnomaly,
          conflictRate: evidence.drift.conflictRate,
        },
        ...(result.toMode ? { toMode: result.toMode } : {}),
      },
    });
  }
  return {
    ok: true as const,
    action: result.action,
    changed: result.changed,
    definitionVersion: result.definitionVersion,
    before: result.before,
    after: result.after,
    ...(result.toMode ? { toMode: result.toMode } : {}),
  };
});
