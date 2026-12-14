import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listAdminTagMergeTargets } from "@/lib/article-library/admin-tags";

/** Tags for the merge-target picker (capped at 500). */
export const GET = defineV1Route(endpoints.adminListTags, async () => ({ tags: await listAdminTagMergeTargets() }));
