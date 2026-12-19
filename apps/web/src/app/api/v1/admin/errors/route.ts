import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { listErrorGroups } from "@/lib/observability/error-groups";

/** Captured error groups for the admin Errors page, filtered and paginated. */
export const GET = defineV1Route(endpoints.adminListErrorGroups, async ({ query }) => {
  const result = await listErrorGroups(query);
  return {
    ...result,
    groups: result.groups.map((group) => ({
      ...group,
      firstSeenAt: group.firstSeenAt.toISOString(),
      lastSeenAt: group.lastSeenAt.toISOString(),
      regressedAt: group.regressedAt?.toISOString() ?? null,
    })),
  };
});
