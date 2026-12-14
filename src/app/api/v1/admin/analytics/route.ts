import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getAdminAnalytics } from "@/lib/analytics/admin";

export const GET = defineV1Route(endpoints.adminGetAnalytics, async () => getAdminAnalytics());
