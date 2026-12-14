import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { toToday } from "@/lib/api-v1/mappers";
import { loadTodayViewModel } from "@/lib/engagement/today-session";
import { isTodaySessionFeatureEnabled } from "@/lib/runtime-config/feature-flags";

export const GET = defineV1Route(endpoints.getToday, async ({ query, session }) => {
  if (!isTodaySessionFeatureEnabled()) throw new ApiError(404, "Not found");
  const view = await loadTodayViewModel({
    user: { id: session.user.id, role: session.user.role },
    requestTimezone: query.timezone ?? null,
  });
  return toToday(view);
});
