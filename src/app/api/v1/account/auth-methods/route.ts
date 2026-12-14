import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listAuthenticationMethods } from "@/lib/account-admission";

export const GET = defineV1Route(endpoints.getAuthMethods, async ({ session }) =>
  listAuthenticationMethods(session.user.id),
);
