import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { enrollInSeries, unenrollFromSeries } from "@/lib/engagement/series";

/** Missing or non-public series are 404 (existence is never leaked). */
export const PUT = defineV1Route(endpoints.enrollInSeries, async ({ params, session }) => {
  const result = await enrollInSeries(session.user.id, params.id);
  if (!result.ok) throw new ApiError(404, "Not found");
  return { ok: true as const, status: result.status };
});

export const DELETE = defineV1Route(endpoints.leaveSeries, async ({ params, session }) => {
  const result = await unenrollFromSeries(session.user.id, params.id);
  if (!result.ok) throw new ApiError(404, "Not found");
  return { ok: true as const };
});
