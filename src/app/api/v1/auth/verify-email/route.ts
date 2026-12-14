import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { completePublicRegistration, enforceAccountAdmissionRateLimit } from "@/lib/account-admission";
import { setDatabaseSessionCookie } from "@/lib/auth/session-cookie";

/** Completes a public registration from its email link and signs the new account in. */
export const POST = defineV1Route(endpoints.verifyEmail, async ({ req, body, onResponse }) => {
  await enforceAccountAdmissionRateLimit(req);
  const result = await completePublicRegistration(body.token);
  onResponse((response) => setDatabaseSessionCookie(response, result.session));
  return { ok: true as const };
});
