import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getCanonicalConflict } from "@/lib/scraper/incremental/canonical-conflict-query";

/** One conflict's contested articles and per-article dependent-data counts. */
export const GET = defineV1Route(endpoints.adminGetConflict, async ({ params }) => {
  const detail = await getCanonicalConflict(params.id);
  if (!detail) throw new ApiError(404, "Canonical conflict not found");
  return detail;
});
