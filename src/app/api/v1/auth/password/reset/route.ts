import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceAccountAdmissionRateLimit, resetPassword } from "@/lib/account-admission";

export const POST = defineV1Route(endpoints.resetPassword, async ({ req, body }) => {
  await enforceAccountAdmissionRateLimit(req);
  await resetPassword(body);
  return { ok: true as const };
});
