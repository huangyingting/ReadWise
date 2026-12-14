import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enforceAccountAdmissionRateLimit, inspectAccountInvitation } from "@/lib/account-admission";

/** An invitation's status and masked email, looked up by its token. */
export const POST = defineV1Route(endpoints.inspectInvitation, async ({ req, body }) => {
  await enforceAccountAdmissionRateLimit(req);
  return { invitation: await inspectAccountInvitation(body.token) };
});
