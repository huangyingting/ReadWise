import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { isPushConfigured } from "@/lib/push/provider";
import { enforceRateLimitPolicy, sessionUserRateLimitPolicy } from "@/lib/security/rate-limit/index";
import { subscribePush } from "@/lib/push/commands";

const PUSH_SUBSCRIBE_RATE_LIMIT = sessionUserRateLimitPolicy("lookup");

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** Saves the browser push subscription; re-subscribing is idempotent by endpoint. */
export const POST = defineV1Route(endpoints.subscribePush, async ({ body, session, log }) => {
  if (!isPushConfigured()) throw new ApiError(503, "Push notifications are not configured on this server.");
  if (!isHttpsUrl(body.endpoint)) throw new ApiError(400, "Endpoint must be an HTTPS URL");
  await enforceRateLimitPolicy(PUSH_SUBSCRIBE_RATE_LIMIT, { session });
  const result = await subscribePush(session.user.id, body.endpoint, body.p256dh, body.auth);
  if (!result.ok) throw new ApiError(result.status, result.error);
  // The endpoint is a capability URL: log only its length.
  log.info("push subscription saved", { endpointLen: body.endpoint.length });
  return { ok: true as const };
});
