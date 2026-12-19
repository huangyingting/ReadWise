import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { toArticleSummary } from "@/lib/api/mappers";
import { listInProgressArticles } from "@/lib/engagement/progress";

/** Articles the caller started but has not finished (the dashboard's "Continue reading"). */
export const GET = defineV1Route(endpoints.listInProgress, async ({ query, session }) => {
  const entries = await listInProgressArticles(session.user.id, query.limit);
  return { items: entries.map((entry) => toArticleSummary(entry.article, entry.progress)) };
});
