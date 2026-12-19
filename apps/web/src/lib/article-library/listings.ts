/**
 * Article listing read models — public feeds, category pages, picks, and
 * personal imports (article-library subsystem, REF-040).
 *
 * All queries go through {@link publicListableArticleWhere} or
 * {@link ownedArticleWhere} from the policy module; no article listing bypasses
 * visibility.
 */
import { prisma } from "@/lib/database/prisma";
import { type Article, type Prisma } from "@prisma/client";
import { levelRank, levelsAtOrBelow } from "@/lib/leveling/cefr-primitives";
import { normalizeBrowseQuery } from "@/lib/search/browse-query";
import { articleTextWhere, buildSearchTerms } from "@/lib/search/query";
import {
  ensureArticleDifficulties,
  type DifficultyLevel,
} from "@/lib/difficulty";
import { createCachedListing } from "@/lib/cache";
import { maturityBandsSuitableFor, type MaturityBand } from "@/lib/article-library/maturity";
import type { ReadingSkill } from "@/lib/learning/reading-skills";
import { LISTING_KEYS, LISTING_TAGS } from "@/lib/cache/listing-cache";
import {
  getPublicListableArticleById,
  getReadableArticleById,
  ownedArticleWhere,
  publicListableArticleWhere,
} from "./policy";

/** Articles fetched per page in the browse/category listings. */
export const BROWSE_PAGE_SIZE = 6;

export function getArticleById(id: string): Promise<Article | null> {
  return getPublicListableArticleById(id);
}

/**
 * Returns the article if the requester is allowed to view it:
 *   - Admins may view any article (including drafts).
 *   - Owners may view their own personal articles (ownerId === userId).
 *   - All other users may only view published public articles.
 * Returns null when the article does not exist or is not viewable.
 */
export function getViewableArticleById(
  id: string,
  role?: string | null,
  userId?: string | null,
): Promise<Article | null> {
  return getReadableArticleById(id, { role, userId });
}

export function listPublishedArticles(limit = 12): Promise<Article[]> {
  return cachedListPublishedArticles(limit);
}

function listPublishedArticlesUncached(limit = 12): Promise<Article[]> {
  return prisma.article.findMany({
    where: publicListableArticleWhere(),
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    take: limit,
  });
}

const cachedListPublishedArticles = createCachedListing(
  listPublishedArticlesUncached,
  LISTING_KEYS.published,
  LISTING_TAGS.articles,
);

const PUBLISHED_ARTICLE_SITEMAP_SELECT = {
  id: true,
  publishedAt: true,
  updatedAt: true,
  createdAt: true,
} as const satisfies Prisma.ArticleSelect;

export type PublishedArticleSitemapEntry = Prisma.ArticleGetPayload<{
  select: typeof PUBLISHED_ARTICLE_SITEMAP_SELECT;
}>;

/**
 * Returns only the public article metadata needed by the sitemap. Keeping this
 * read model content-free prevents article bodies from entering Next's data
 * cache when a large sitemap is generated.
 */
export function listPublishedArticleSitemapEntries(
  limit = 1000,
): Promise<PublishedArticleSitemapEntry[]> {
  return cachedListPublishedArticleSitemapEntries(limit);
}

function listPublishedArticleSitemapEntriesUncached(
  limit = 1000,
): Promise<PublishedArticleSitemapEntry[]> {
  return prisma.article.findMany({
    where: publicListableArticleWhere(),
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    select: PUBLISHED_ARTICLE_SITEMAP_SELECT,
    take: limit,
  });
}

const cachedListPublishedArticleSitemapEntries = createCachedListing(
  listPublishedArticleSitemapEntriesUncached,
  LISTING_KEYS.publishedSitemap,
  LISTING_TAGS.articles,
);

/**
 * Filters articles to those at or below `maxLevel` (appropriate, not too hard)
 * and sorts them easiest-first by difficulty. Articles without an assessed
 * difficulty are treated as the hardest so they sort last but are not dropped.
 * Used to surface level-appropriate recommendations for a reader.
 */
export function filterAndSortByLevel(
  articles: Article[],
  maxLevel?: DifficultyLevel | null,
): Article[] {
  const max = maxLevel ? levelRank(maxLevel) : null;
  const rankOf = (a: Article): number => {
    const rank = a.difficulty ? levelRank(a.difficulty) : -1;
    return rank === -1 ? Number.POSITIVE_INFINITY : rank;
  };

  const filtered =
    max == null
      ? [...articles]
      : articles.filter((a) => {
          const rank = rankOf(a);
          return Number.isFinite(rank) && rank <= max;
        });

  return filtered.sort((a, b) => {
    const diff = rankOf(a) - rankOf(b);
    if (diff !== 0) {
      return diff;
    }
    return (a.difficultyScore ?? 0) - (b.difficultyScore ?? 0);
  });
}

export type ArticlePage = {
  articles: Article[];
  hasMore: boolean;
};

function pageFromRows(rows: Article[], limit: number): ArticlePage {
  return { articles: rows.slice(0, limit), hasMore: rows.length > limit };
}

function normalizeOffset(offset?: number): number {
  return Math.max(0, offset ?? 0);
}

/**
 * Fetches one page of published articles, optionally restricted to a category
 * slug. Pass `null` for the category to list across all categories. Returns
 * `hasMore` so callers can offer incremental ("load more") loading.
 *
 * When `maxLevel` is provided, articles are filtered to those at or below that
 * CEFR level and sorted easiest-first (in-memory, like the Picks feed).
 */
/**
 * Browse facets (#1302): content maturity ("suitable up to" a band, plus
 * general-audience content) and reading skill (the article's quiz has at least
 * one question for that skill).
 */
export type ArticleFacets = {
  maturityBand?: MaturityBand | null;
  skill?: ReadingSkill | null;
};

/** Prisma filters for the active facets (empty when none are set). */
export function articleFacetFilters(facets: ArticleFacets = {}): Prisma.ArticleWhereInput[] {
  const filters: Prisma.ArticleWhereInput[] = [];
  if (facets.maturityBand) {
    filters.push({ maturityBand: { in: maturityBandsSuitableFor(facets.maturityBand) } });
  }
  if (facets.skill) {
    filters.push({ quizQuestions: { some: { skillTag: facets.skill } } });
  }
  return filters;
}

export async function listCategoryPage(
  category: string | null,
  opts: {
    offset?: number;
    limit?: number;
    maxLevel?: DifficultyLevel | null;
    query?: string | null;
  } & ArticleFacets = {},
): Promise<ArticlePage> {
  const limit = opts.limit ?? BROWSE_PAGE_SIZE;
  const offset = normalizeOffset(opts.offset);
  const maxLevel = opts.maxLevel ?? null;
  const query = normalizeBrowseQuery(opts.query);
  // Primitive facet args keep the cached listing's key stable.
  const maturityBand = opts.maturityBand ?? null;
  const skill = opts.skill ?? null;
  if (query) {
    return listCategorySearchPageImpl(category, maxLevel, query, offset, limit, maturityBand, skill);
  }
  return cachedListCategoryPage(category, maxLevel, offset, limit, maturityBand, skill);
}

function categorySearchWhere(
  category: string | null,
  maxLevel: DifficultyLevel | null,
  terms: string[],
  facets: ArticleFacets,
): Prisma.ArticleWhereInput {
  const filters: Prisma.ArticleWhereInput[] = [articleTextWhere(terms)];
  if (category) {
    filters.push({ category });
  }
  if (maxLevel) {
    filters.push({ difficulty: { in: levelsAtOrBelow(maxLevel) } });
  }
  filters.push(...articleFacetFilters(facets));
  return publicListableArticleWhere(
    filters.length === 1 ? filters[0] : { AND: filters },
  );
}

async function listCategorySearchPageImpl(
  category: string | null,
  maxLevel: DifficultyLevel | null,
  query: string,
  offset: number,
  limit: number,
  maturityBand: MaturityBand | null,
  skill: ReadingSkill | null,
): Promise<ArticlePage> {
  const terms = buildSearchTerms(query);
  if (terms.length === 0) {
    return { articles: [], hasMore: false };
  }
  const rows = await prisma.article.findMany({
    where: categorySearchWhere(category, maxLevel, terms, { maturityBand, skill }),
    orderBy:
      maxLevel != null
        ? [
            { difficultyScore: "asc" },
            { publishedAt: "desc" },
            { createdAt: "desc" },
          ]
        : [{ publishedAt: "desc" }, { createdAt: "desc" }],
    skip: offset,
    take: limit + 1,
  });
  return pageFromRows(rows, limit);
}

async function listCategoryPageImpl(
  category: string | null,
  maxLevel: DifficultyLevel | null,
  offset: number,
  limit: number,
  maturityBand: MaturityBand | null = null,
  skill: ReadingSkill | null = null,
): Promise<ArticlePage> {
  const scopeFilters: Prisma.ArticleWhereInput[] = [
    ...(category ? [{ category }] : []),
    ...articleFacetFilters({ maturityBand, skill }),
  ];
  const baseWhere: Prisma.ArticleWhereInput = publicListableArticleWhere(
    scopeFilters.length === 0
      ? undefined
      : scopeFilters.length === 1
        ? scopeFilters[0]
        : { AND: scopeFilters },
  );

  if (maxLevel != null) {
    const levelWhere: Prisma.ArticleWhereInput = {
      ...baseWhere,
      difficulty: { in: levelsAtOrBelow(maxLevel) },
    };
    const rows = await prisma.article.findMany({
      where: levelWhere,
      orderBy: [
        { difficultyScore: "asc" },
        { publishedAt: "desc" },
        { createdAt: "desc" },
      ],
      skip: offset,
      take: limit + 1,
    });
    return pageFromRows(rows, limit);
  }
  const rows = await prisma.article.findMany({
    where: baseWhere,
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    skip: offset,
    take: limit + 1,
  });
  return pageFromRows(rows, limit);
}

const cachedListCategoryPage = createCachedListing(
  listCategoryPageImpl,
  LISTING_KEYS.categoryPage,
  LISTING_TAGS.articles,
);

/**
 * Ranks articles for a reader's personalized "Picks" feed. Articles are first
 * filtered/sorted to be level-appropriate (easiest-first, capped at `maxLevel`),
 * then articles whose category matches one of the reader's preferred `topics`
 * are surfaced ahead of the rest (preserving the level ordering within each
 * group). When the profile is sparse — no level and/or no topics — this
 * degrades sensibly: no topics means the plain level ranking, no level means
 * all articles are eligible, and no topic matches simply falls back to the
 * level-ranked remainder rather than returning nothing.
 */
export function rankPicks(
  articles: Article[],
  maxLevel: DifficultyLevel | null,
  topics: string[] = [],
): Article[] {
  const ranked = filterAndSortByLevel(articles, maxLevel);
  const topicSet = new Set(topics.filter(Boolean));
  if (topicSet.size === 0) {
    return ranked;
  }
  const matched: Article[] = [];
  const rest: Article[] = [];
  for (const article of ranked) {
    if (article.category && topicSet.has(article.category)) {
      matched.push(article);
    } else {
      rest.push(article);
    }
  }
  return [...matched, ...rest];
}

/**
 * Personalized "Picks": all published articles ranked to be both
 * level-appropriate and aligned with the reader's preferred topics (see
 * {@link rankPicks}), then paginated. Difficulty is ensured (heuristically)
 * for any unassessed articles so the ranking is meaningful.
 */
export async function listPicksPage(
  maxLevel: DifficultyLevel | null,
  topics: string[] = [],
  opts: { offset?: number; limit?: number } = {},
): Promise<ArticlePage> {
  const limit = opts.limit ?? BROWSE_PAGE_SIZE;
  const offset = normalizeOffset(opts.offset);
  return cachedListPicksPage(maxLevel, topics, offset, limit);
}

/** Maximum articles fetched from DB for in-memory picks ranking. */
const MAX_PICKS_FETCH = 500;

async function listPicksPageImpl(
  maxLevel: DifficultyLevel | null,
  topics: string[],
  offset: number,
  limit: number,
): Promise<ArticlePage> {
  const all = await prisma.article.findMany({
    where: publicListableArticleWhere(),
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    take: MAX_PICKS_FETCH,
  });
  await ensureArticleDifficulties(all);
  const ranked = rankPicks(all, maxLevel, topics);
  return {
    articles: ranked.slice(offset, offset + limit),
    hasMore: offset + limit < ranked.length,
  };
}

const cachedListPicksPage = createCachedListing(
  listPicksPageImpl,
  LISTING_KEYS.picksPage,
  LISTING_TAGS.articles,
);

/**
 * Returns personal (user-imported) articles for the given user, newest first.
 * Personal articles have `ownerId === userId` and are never shown to others.
 */
export function listPersonalArticles(
  userId: string,
  limit = 20,
): Promise<Article[]> {
  return prisma.article.findMany({
    where: ownedArticleWhere(userId),
    orderBy: [{ createdAt: "desc" }],
    take: limit,
  });
}

/** Default page size for the personal "My Imports" listing on /import. */
export const IMPORTS_PAGE_SIZE = 20;
export const IMPORTS_MAX_LIMIT = 50;

/**
 * Offset-paginated personal imports for `/import` "Load more". Fetches one extra
 * row beyond `limit` to compute `hasMore` without a separate count query.
 */
export async function listPersonalArticlesPage(
  userId: string,
  opts: { offset?: number; limit?: number } = {},
): Promise<ArticlePage> {
  const limit = Math.min(opts.limit ?? IMPORTS_PAGE_SIZE, IMPORTS_MAX_LIMIT);
  const offset = normalizeOffset(opts.offset);
  const rows = await prisma.article.findMany({
    where: ownedArticleWhere(userId),
    orderBy: [{ createdAt: "desc" }],
    skip: offset,
    take: limit + 1,
  });
  return pageFromRows(rows, limit);
}
