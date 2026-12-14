import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import {
  accountAdmissionMode,
  beginPublicRegistration,
  enforceAccountAdmissionRateLimit,
  registerWithInvitation,
} from "@/lib/account-admission";
import { AccountAdmissionError } from "@/lib/account-admission/errors";
import { accountMailWorkflowConfig } from "@/lib/runtime-config/account-admission";
import { setDatabaseSessionCookie } from "@/lib/auth/session-cookie";

/**
 * Invitation-only admission creates the account and signs in at once; public
 * admission emails a verification link (the response never reveals whether
 * the email is already registered).
 */
export const POST = defineV1Route(endpoints.register, async ({ req, body, onResponse }) => {
  await enforceAccountAdmissionRateLimit(req, body.email);

  if (accountAdmissionMode() === "invitation-only") {
    if (!body.token) {
      throw new AccountAdmissionError(403, "invitation_required", "A valid invitation is required to create an account.");
    }
    const result = await registerWithInvitation({
      email: body.email,
      password: body.password,
      name: body.name,
      token: body.token,
    });
    onResponse((response) => setDatabaseSessionCookie(response, result.session));
    return { ok: true as const, outcome: "signed_in" as const };
  }

  if (!accountMailWorkflowConfig.isConfigured()) {
    throw new AccountAdmissionError(503, "email_unavailable", "Registration email delivery is unavailable.");
  }
  await beginPublicRegistration({ email: body.email, password: body.password, name: body.name });
  return { ok: true as const, outcome: "verification_sent" as const };
});
