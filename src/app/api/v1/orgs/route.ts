import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { createOrganization, listUserOrganizations } from "@/lib/org";

export const GET = defineV1Route(endpoints.listMyOrganizations, async ({ session }) => ({
  memberships: await listUserOrganizations(session.user.id),
}));

/**
 * Any signed-in user may create an organization and becomes its first
 * OrgAdmin; users without an organization keep the single-user experience.
 */
export const POST = defineV1Route(endpoints.createOrganization, async ({ body, session }) =>
  createOrganization({ name: body.name, slug: body.slug ?? undefined }, session.user.id),
);
