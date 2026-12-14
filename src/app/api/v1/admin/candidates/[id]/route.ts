import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getReviewCandidate } from "@/lib/scraper/incremental/candidate-review-query";

/** One candidate's provenance and conflict history. */
export const GET = defineV1Route(endpoints.adminGetCandidate, async ({ params }) => {
  const candidate = await getReviewCandidate(params.id);
  if (!candidate) throw new ApiError(404, "Candidate not found");
  return { candidate };
});
