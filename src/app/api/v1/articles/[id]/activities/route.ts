import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { isEducator } from "@/lib/classroom/educator";
import { getReaderActivities } from "@/lib/classroom/activities";

/**
 * Polls and Checks for Understanding for the reader (#1304). `?preview=1`
 * lets educators preview activities as a student; ignored for everyone else.
 */
export const GET = defineV1Route(endpoints.getArticleActivities, async ({ params, query, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const preview = query.preview === "1" && (await isEducator(session.user));
  return getReaderActivities(session.user, article.id, { preview });
});
