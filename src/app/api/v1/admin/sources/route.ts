import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { listContentSources, summarizeSourceHealth } from "@/lib/scraper/sources";

/** Content sources with their operational health. */
export const GET = defineV1Route(endpoints.adminListSources, async () => {
  const sources = await listContentSources();
  return { sources: sources.map((source) => ({ ...source, health: summarizeSourceHealth(source) })) };
});
