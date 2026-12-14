import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { authenticatePassword, enforceAccountAdmissionRateLimit } from "@/lib/account-admission";
import { setDatabaseSessionCookie } from "@/lib/auth/session-cookie";

/** Email/password sign-in for the web; the session travels as an httpOnly cookie. */
export const POST = defineV1Route(endpoints.signInWithPassword, async ({ req, body, onResponse }) => {
  await enforceAccountAdmissionRateLimit(req, body.email);
  const result = await authenticatePassword(body);
  if (!result) throw new ApiError(401, "Email or password is incorrect.");
  onResponse((response) => setDatabaseSessionCookie(response, result.session));
  return { ok: true as const };
});
