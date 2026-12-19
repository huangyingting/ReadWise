import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { enforceAccountAdmissionRateLimit, setPasswordForUser } from "@/lib/account-admission";
import { bearerToken } from "@/lib/auth/device-sessions";
import { sessionTokenFromRequest } from "@/lib/auth/route-policy";

export const PUT = defineV1Route(endpoints.setPassword, async ({ req, body, session }) => {
  await enforceAccountAdmissionRateLimit(req, session.user.email ?? undefined);
  const result = await setPasswordForUser({
    userId: session.user.id,
    currentPassword: body.currentPassword ?? undefined,
    password: body.password,
    // Changing a password signs out every other browser and device, not this one.
    keep: { sessionToken: sessionTokenFromRequest(req), deviceToken: bearerToken(req) },
  });
  return { ok: true as const, created: result.created };
});
