import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { isSpeechConfigured } from "@/lib/speech";
import { speechConfig } from "@/lib/runtime-config/speech";
import { enforceRateLimitPolicy, sessionUserRateLimitPolicy } from "@/lib/security/rate-limit/index";
import { issueSpeechAuthorizationToken } from "@/lib/speech/authorization-token";

// Azure Speech SDK has Node-only native bindings.
export const runtime = "nodejs";

const SPEECH_TOKEN_RATE_LIMIT = sessionUserRateLimitPolicy("lookup");

/**
 * Exchanges the server-held speech credential for a ~10-minute token scoped to
 * the speech service. The key (or Entra token) never reaches the client.
 * `configured: false` lets clients hide pronunciation features.
 */
export const GET = defineV1Route(endpoints.getSpeechToken, async ({ session }) => {
  await enforceRateLimitPolicy(SPEECH_TOKEN_RATE_LIMIT, { session });
  const cfg = isSpeechConfigured() ? speechConfig.get() : null;
  if (!cfg) return { configured: false as const };
  try {
    return { configured: true as const, token: await issueSpeechAuthorizationToken(cfg), region: cfg.region };
  } catch {
    throw new ApiError(502, "Speech service unavailable");
  }
});
