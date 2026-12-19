/**
 * Prisma full-text search provider (ARCH-15).
 *
 * `PrismaArticleSearchProvider` — portable Prisma `contains` provider
 * (SQLite-safe; PostgreSQL falls back to this when semantic/FTS fails).
 * `postgresTextMatches` — PostgreSQL FTS via `plainto_tsquery`/`ts_rank_cd`;
 * silently returns `[]` on SQLite or on any query error.
 *
 * Register this provider via `registerSearchProvider` from `@/lib/search/providers`
 * when the runtime configuration requires it.
 *
 * The PostgreSQL path consumes `readableArticleSqlPredicate` from the Article
 * Library policy module. Its SQL and Prisma adapters render the same canonical
 * access expression, so FTS cannot drift from ordinary article reads.
 */
import { prisma } from "@/lib/database/prisma";
import { isPostgresDatabase } from "@/lib/database/db-utils";
import { Prisma, type Article } from "@prisma/client";
import {
  readableArticleWhere,
  readableArticleSqlPredicate,
  type ArticleAccessContext,
  type ArticlePage,
} from "@/lib/article-library";
import {
  SEARCH_PAGE_SIZE,
  SEARCH_MAX_LIMIT,
  SEARCH_CANDIDATE_LIMIT,
  type SearchOptions,
  type SearchContext,
  buildSearchTerms,
  candidateTake,
  priorityTake,
  articleTextWhere,
  articleFieldsWhere,
  articleExactWhere,
  TITLE_ARTICLE_SEARCH_FIELDS,
  BYLINE_ARTICLE_SEARCH_FIELDS,
  ARTICLE_SEARCH_FIELDS,
} from "@/lib/search/query";
import { putCandidate, sortCandidates, type SearchCandidate } from "@/lib/search/ranking";
import { userAnnotationArticleIds } from "@/lib/search/annotations";
import type { ArticleSearchProvider } from "./providers";

function accessContext(context?: SearchContext | null): ArticleAccessContext | null {
  if (
    !context?.userId &&
    !context?.role &&
    !context?.orgId &&
    !context?.tenantId &&
    !context?.orgIds?.length
  ) {
    return null;
  }
  return {
    userId: context.userId ?? null,
    role: context.role ?? null,
    ...(context.orgId ? { orgId: context.orgId } : {}),
    ...(context.tenantId ? { tenantId: context.tenantId } : {}),
    ...(context.orgIds?.length ? { orgIds: context.orgIds } : {}),
  };
}

function recentArticleOrder() {
  return [{ publishedAt: "desc" as const }, { createdAt: "desc" as const }];
}

function findReadableArticles(where: Prisma.ArticleWhereInput, take: number): Promise<Article[]> {
  return prisma.article.findMany({
    where,
    orderBy: recentArticleOrder(),
    take,
  });
}

function putArticleCandidates(candidates: Map<string, SearchCandidate>, articles: Article[]): void {
  for (const article of articles) putCandidate(candidates, article, "article");
}

async function postgresTextMatches(
  query: string,
  access: ArticleAccessContext | null,
  take: number,
): Promise<Article[]> {
  if (!isPostgresDatabase()) return [];
  try {
    const visibility = readableArticleSqlPredicate(access);
    return await prisma.$queryRaw<Article[]>`
      WITH ranked AS (
        SELECT
          a.*,
          ts_rank_cd(
            to_tsvector('english', coalesce(a.title, '') || ' ' || coalesce(a.excerpt, '') || ' ' || coalesce(a.content, '')),
            plainto_tsquery('english', ${query})
          ) AS "_searchRank"
        FROM "Article" a
        WHERE ${visibility}
          AND to_tsvector('english', coalesce(a.title, '') || ' ' || coalesce(a.excerpt, '') || ' ' || coalesce(a.content, ''))
              @@ plainto_tsquery('english', ${query})
      )
      SELECT *
      FROM ranked
      ORDER BY "_searchRank" DESC, "publishedAt" DESC NULLS LAST, "createdAt" DESC
      LIMIT ${take}
    `;
  } catch {
    return [];
  }
}

export class PrismaArticleSearchProvider implements ArticleSearchProvider {
  name = "prisma-like";

  async search(query: string, opts: SearchOptions = {}, context?: SearchContext | null): Promise<ArticlePage> {
    const q = query.trim().toLowerCase();
    const terms = buildSearchTerms(q);
    if (terms.length === 0) {
      return { articles: [], hasMore: false };
    }

    const limit = Math.min(opts.limit ?? SEARCH_PAGE_SIZE, SEARCH_MAX_LIMIT);
    const offset = Math.max(0, opts.offset ?? 0);
    const broadTake = candidateTake(offset, limit);
    const highPriorityTake = priorityTake(offset, limit);
    const access = accessContext(context);
    const readableTextWhere = readableArticleWhere(access, articleTextWhere(terms));

    const [
      textMatchCount,
      exactTitleMatches,
      titleMatches,
      exactBylineMatches,
      bylineMatches,
      exactTextMatches,
      postgresMatches,
      textMatches,
      annotations,
    ] = await Promise.all([
      prisma.article.count({ where: readableTextWhere }),
      findReadableArticles(
        readableArticleWhere(access, articleExactWhere(TITLE_ARTICLE_SEARCH_FIELDS, q)),
        highPriorityTake,
      ),
      findReadableArticles(
        readableArticleWhere(access, articleFieldsWhere(TITLE_ARTICLE_SEARCH_FIELDS, terms)),
        highPriorityTake,
      ),
      findReadableArticles(
        readableArticleWhere(access, articleExactWhere(BYLINE_ARTICLE_SEARCH_FIELDS, q)),
        highPriorityTake,
      ),
      findReadableArticles(
        readableArticleWhere(access, articleFieldsWhere(BYLINE_ARTICLE_SEARCH_FIELDS, terms)),
        highPriorityTake,
      ),
      findReadableArticles(
        readableArticleWhere(access, articleExactWhere(ARTICLE_SEARCH_FIELDS, q)),
        highPriorityTake,
      ),
      postgresTextMatches(q, access, broadTake),
      findReadableArticles(readableTextWhere, broadTake),
      userAnnotationArticleIds(context?.userId, terms, broadTake),
    ]);

    const candidates = new Map<string, SearchCandidate>();
    for (const matches of [
      exactTitleMatches,
      titleMatches,
      exactBylineMatches,
      bylineMatches,
      exactTextMatches,
      postgresMatches,
      textMatches,
    ]) {
      putArticleCandidates(candidates, matches);
    }

    const annotationIds = new Set([...annotations.highlightIds, ...annotations.savedWordIds]);
    const missingAnnotationIds = [...annotationIds].filter((id) => !candidates.has(id));
    if (missingAnnotationIds.length > 0) {
      const annotationArticles = await prisma.article.findMany({
        where: readableArticleWhere(access, { id: { in: missingAnnotationIds } }),
        take: missingAnnotationIds.length,
      });
      putArticleCandidates(candidates, annotationArticles);
    }

    for (const id of annotations.highlightIds) candidates.get(id)?.sources.add("highlight");
    for (const id of annotations.savedWordIds) candidates.get(id)?.sources.add("savedWord");

    const ranked = sortCandidates([...candidates.values()], q, terms);
    const page = ranked.slice(offset, offset + limit);
    const reachableTextMatchCount = Math.min(textMatchCount, SEARCH_CANDIDATE_LIMIT);
    return {
      articles: page.map((candidate) => candidate.article),
      hasMore: ranked.length > offset + limit || reachableTextMatchCount > offset + limit,
    };
  }
}
