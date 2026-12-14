import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { getArticleTitlesForWords, getFilteredSavedWords, WORDS_PAGE_SIZE } from "@/lib/lexical/saved-words";
import { articleAccessContextForUser } from "@/lib/article-library";

/** Numbered pages of saved words plus readable source-article titles. */
export const GET = defineV1Route(endpoints.getWordJournal, async ({ query, session }) => {
  const result = await getFilteredSavedWords(session.user.id, {
    search: query.q || undefined,
    articleId: query.articleId || undefined,
    filter: query.filter,
    page: query.page,
  });
  const articleIds = [...new Set(result.words.map((word) => word.articleId).filter((id): id is string => Boolean(id)))];
  const articles = await getArticleTitlesForWords(articleIds, await articleAccessContextForUser(session.user));
  return {
    words: result.words,
    articles,
    total: result.total,
    page: result.page,
    totalPages: result.totalPages,
    pageSize: WORDS_PAGE_SIZE,
  };
});
