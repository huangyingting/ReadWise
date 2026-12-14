import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getAdminOverview } from "@/lib/admin/overview";

export const GET = defineV1Route(endpoints.adminGetStats, async () => getAdminOverview());
