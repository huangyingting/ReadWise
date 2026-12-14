import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { getReaderAnnotationContext } from "@/lib/classroom/annotations";

/**
 * Classroom annotations for the reader (#1307): the viewer's teaching and
 * learning assignments of the article, guided prompts, and their own replies.
 */
export const GET = defineV1Route(endpoints.getArticleAnnotations, async ({ params, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  return getReaderAnnotationContext(session.user, article.id);
});
