import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceRateLimitPolicy, sessionUserRateLimitPolicy } from "@/lib/security/rate-limit/index";
import { unsubscribePush } from "@/lib/push/commands";

const PUSH_UNSUBSCRIBE_RATE_LIMIT = sessionUserRateLimitPolicy("lookup");

/**
 * Removes a subscription (idempotent). Works even when push delivery is not
 * configured, so subscriptions can be cleaned up during outages or rotation.
 */
export const POST = defineV1Route(endpoints.unsubscribePush, async ({ body, session, log }) => {
  await enforceRateLimitPolicy(PUSH_UNSUBSCRIBE_RATE_LIMIT, { session });
  const result = await unsubscribePush(session.user.id, body.endpoint);
  if (!result.ok) throw new ApiError(result.status, result.error);
  log.info("push subscription removed", { endpointLen: body.endpoint.length });
  return { ok: true as const };
});
