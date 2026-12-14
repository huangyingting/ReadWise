import { endpoints, type TokenRequest } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { toUserSummary } from "@/lib/api-v1/mappers";
import { enforceAccountAdmissionRateLimit, verifyPasswordLogin } from "@/lib/account-admission";
import {
  bearerToken,
  consumeDeviceAuthCode,
  revokeDeviceToken,
  signInDevice,
} from "@/lib/auth/device-sessions";

/** Resolves the grant to a user id (rate-limited like web sign-in). */
async function grantUserId(grant: TokenRequest, req: Request): Promise<string> {
  if (grant.grantType === "password") {
    await enforceAccountAdmissionRateLimit(req, grant.email);
    const user = await verifyPasswordLogin(grant);
    if (!user) throw new ApiError(401, "Email or password is incorrect.");
    return user.id;
  }
  await enforceAccountAdmissionRateLimit(req);
  const userId = await consumeDeviceAuthCode(grant);
  if (!userId) throw new ApiError(400, "The sign-in link is invalid or has expired.");
  return userId;
}

export const POST = defineV1Route(endpoints.createToken, async ({ body, req }) => {
  const signedIn = await signInDevice(await grantUserId(body, req), body.device);
  if (!signedIn) throw new ApiError(401, "Account not found.");
  return {
    accessToken: signedIn.token,
    tokenType: "Bearer" as const,
    expiresAt: signedIn.expiresAt.toISOString(),
    user: toUserSummary(signedIn.user),
  };
});

/** Revokes the bearer token that made the request (a cookie session is unaffected). */
export const DELETE = defineV1Route(endpoints.revokeToken, async ({ req }) => {
  const token = bearerToken(req);
  if (token) await revokeDeviceToken(token);
  return { ok: true as const };
});
