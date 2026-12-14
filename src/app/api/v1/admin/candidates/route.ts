import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listReviewCandidates } from "@/lib/scraper/incremental/candidate-review-query";

/**
 * Crawl candidates awaiting (status defaults to NEEDS_REVIEW) or rejected by
 * review. Fields are ids, identity hashes, statuses, counts, and timestamps —
 * never a URL or content.
 */
export const GET = defineV1Route(endpoints.adminListCandidates, async ({ query }) => listReviewCandidates(query));
