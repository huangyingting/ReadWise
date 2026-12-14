import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { levelKeysForArticles } from "@/lib/article-levels/variants";

/** Reading levels the article can be read at, easiest first then "original". */
export const GET = defineV1Route(endpoints.getArticleLevels, async ({ params, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const levels = await levelKeysForArticles([article.id]);
  return { levels: levels.get(article.id) ?? [] };
});
