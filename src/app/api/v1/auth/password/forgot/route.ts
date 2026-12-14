import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceAccountAdmissionRateLimit, requestPasswordReset } from "@/lib/account-admission";

/** Emails a reset link when a password account exists; the reply is the same either way. */
export const POST = defineV1Route(endpoints.requestPasswordReset, async ({ req, body }) => {
  await enforceAccountAdmissionRateLimit(req, body.email);
  await requestPasswordReset(body.email);
  return {
    ok: true as const,
    message: "If a password account exists for this email, a reset link has been sent.",
  };
});
