import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listDeletedCandidates } from "@/lib/scraper/incremental/deleted-article-recovery";

/** Deleted identities eligible for explicit recovery, most recently deleted first. */
export const GET = defineV1Route(endpoints.adminListDeletedArticles, async ({ query }) => listDeletedCandidates(query));
