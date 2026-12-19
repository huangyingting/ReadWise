import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { CAPABILITIES } from "@/lib/access/rbac";
import { getOrganization } from "@/lib/org";
import { requireOrgCapabilityApi } from "@/lib/api/tenant";

export const GET = defineV1Route(endpoints.getOrganization, async ({ params, session }) => {
  await requireOrgCapabilityApi(session, params.id, CAPABILITIES.articlesRead);
  const organization = await getOrganization(params.id);
  if (!organization) throw new ApiError(404, "Organization not found");
  return { organization };
});
