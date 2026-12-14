import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceAccountAdmissionRateLimit, setPasswordForUser } from "@/lib/account-admission";

export const PUT = defineV1Route(endpoints.setPassword, async ({ req, body, session }) => {
  await enforceAccountAdmissionRateLimit(req, session.user.email ?? undefined);
  const result = await setPasswordForUser({
    userId: session.user.id,
    currentPassword: body.currentPassword ?? undefined,
    password: body.password,
  });
  return { ok: true as const, created: result.created };
});
