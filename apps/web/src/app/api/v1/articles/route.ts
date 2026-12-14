import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { decodeCursor } from "@/lib/api/cursor";
import { toArticlePage } from "@/lib/api/mappers";
import { listCategoryPage, toListingArticle } from "@/lib/article-library";
import { listScoredPicksPage } from "@/lib/recommendations";
import { getProfile } from "@/lib/profile/repository";
import { parseTopics } from "@/lib/profile/schema";
import { isValidCategorySlug } from "@/lib/taxonomy/categories";
import { isDifficultyLevel } from "@/lib/leveling/cefr-primitives";
import { normalizeBrowseQuery } from "@/lib/search/browse-query";
import { parseBrowseFacets } from "@/lib/search/browse-facets";

const DEFAULT_LIMIT = 6;

function categoryFilter(category: string | undefined): string | null {
  return category && category !== "all" && isValidCategorySlug(category) ? category : null;
}

/**
 * The browse listing: `view=picks` ranks for the caller (profile level and
 * topics unless `level` overrides); otherwise one category or all, newest
 * first. `q`, `maturity`, and `skill` narrow either view.
 */
export const GET = defineV1Route(endpoints.listArticles, async ({ query, session }) => {
  const offset = decodeCursor(query.cursor);
  const limit = query.limit ?? DEFAULT_LIMIT;
  const facets = parseBrowseFacets({ maturity: query.maturity, skill: query.skill });
  const filter = normalizeBrowseQuery(query.q ?? "");
  const level = query.level ?? null;

  if (query.view === "picks") {
    const profile = await getProfile(session.user.id);
    const profileLevel = isDifficultyLevel(profile?.englishLevel) ? profile.englishLevel : null;
    const picks = await listScoredPicksPage(session.user.id, {
      maxLevel: level ?? profileLevel,
      topics: parseTopics(profile?.topics),
      query: filter,
      offset,
      limit,
      ...facets,
    });
    return toArticlePage(session.user.id, picks.articles, { offset, hasMore: picks.hasMore });
  }

  const page = await listCategoryPage(categoryFilter(query.category), {
    offset,
    limit,
    maxLevel: level,
    query: filter,
    ...facets,
  });
  return toArticlePage(session.user.id, page.articles.map(toListingArticle), { offset, hasMore: page.hasMore });
});
