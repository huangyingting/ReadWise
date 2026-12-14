import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { AUDIT_ACTIONS, recordAuditFromRequest } from "@/lib/security/audit";
import { applyLifecycleAction, type LifecycleActionFailure } from "@/lib/scraper/incremental/lifecycle-actions";

const FAILURE: Record<LifecycleActionFailure, { status: number; message: string }> = {
  "source-not-found": { status: 404, message: "Discovery source not found" },
  busy: { status: 409, message: "Source is currently being processed by a worker" },
  "invalid-transition": { status: 409, message: "Lifecycle transition not allowed from the current mode" },
  "lease-lost": { status: 409, message: "Source changed concurrently; retry" },
  "baseline-incomplete": { status: 409, message: "Baseline is not complete" },
  "exit-gates-failed": { status: 409, message: "Phase 1 exit gates are not all passing; source remains shadowed" },
  "auth-identity-ineligible": {
    status: 409,
    message: "Authenticated source needs a stable, secret-free identity and credential reference before activation",
  },
};

/** Applies a lifecycle action to a discovery source; each successful mutation is audited. */
export const POST = defineV1Route(endpoints.adminApplySourceLifecycle, async ({ req, params, body, session, requestId }) => {
  const result = await applyLifecycleAction(params.id, body.action);
  if (!result.ok) {
    const failure = FAILURE[result.reason];
    throw new ApiError(failure.status, failure.message, { code: result.reason });
  }
  const applied = {
    action: result.action,
    fromMode: result.fromMode,
    toMode: result.toMode,
    ...(result.queuedCount !== undefined ? { queuedCount: result.queuedCount } : {}),
    ...(result.deferredCount !== undefined ? { deferredCount: result.deferredCount } : {}),
    ...(result.cancelledJobCount !== undefined ? { cancelledJobCount: result.cancelledJobCount } : {}),
    ...(result.activationGeneration !== undefined ? { activationGeneration: result.activationGeneration } : {}),
  };
  await recordAuditFromRequest({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminDiscoverySourceLifecycle,
    targetType: "discovery_source",
    targetId: params.id,
    metadata: applied,
  });
  return { ok: true as const, ...applied };
});
