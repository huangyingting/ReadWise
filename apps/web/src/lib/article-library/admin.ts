/**
 * Admin article commands — search/listing, detail view, delete, and AI rebuild
 * (article-library subsystem, REF-040).
 *
 * All queries go through {@link adminVisibleArticleWhere}; no admin query
 * bypasses operator-only visibility. Mutations record audit events and
 * invalidate derived state as side effects.
 */
import { prisma } from "@/lib/database/prisma";
import { ArticleStatus, type Article, type Prisma } from "@prisma/client";
import {
  deleteArticleMediaAssetRecords,
  prepareArticleMediaAssetRetirement,
} from "@/lib/media";
import { readingMinutesFor } from "./mapper";
import { recordAuditFromRequest, type AuditRequestInput } from "@/lib/security/audit";
import { markArticleCandidatesDeletedInTx } from "@/lib/scraper/incremental/candidate-deletion-stamp";
import {
  SYSTEM_ARTICLE_CONTEXT,
  adminVisibleArticleWhere,
  getAdminVisibleArticleById,
  type ArticleAccessContext,
} from "./policy";

type ProcessingStepRow = {
  id: string;
  articleId: string;
  step: string;
  status: string;
  attempts: number;
  startedAt: Date | null;
  completedAt: Date | null;
  modelName: string | null;
  promptVersion: string | null;
  fallbackReason: string | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Page size for the admin article listing. */
export const ADMIN_ARTICLES_PAGE_SIZE = 20;
export const ADMIN_ARTICLE_SORT_KEYS = [
  "createdAt",
  "title",
  "author",
  "status",
  "difficulty",
] as const;
export const SORT_ORDERS = ["asc", "desc"] as const;
export type AdminArticleSortKey = (typeof ADMIN_ARTICLE_SORT_KEYS)[number];
export type SortOrder = (typeof SORT_ORDERS)[number];

export type AdminArticleRow = {
  id: string;
  title: string;
  author: string | null;
  source: string | null;
  category: string | null;
  status: string;
  visibility: string;
  sourceType: string;
  difficulty: string | null;
  readingMinutes: number | null;
  createdAt: Date;
};

export type AdminArticleSearch = {
  articles: AdminArticleRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  query: string;
  status: string | null;
  sort: AdminArticleSortKey;
  order: SortOrder;
};

export type SearchArticlesOpts = {
  query?: string;
  status?: string | null;
  page?: number;
  pageSize?: number;
  context?: ArticleAccessContext | null;
  sort?: string | null;
  order?: string | null;
};

function normalizeStatusFilter(status?: string | null): ArticleStatus | null {
  const candidate = status?.trim().toUpperCase();
  if (!candidate || !(Object.values(ArticleStatus) as string[]).includes(candidate)) {
    return null;
  }
  return candidate as ArticleStatus;
}

function normalizeSort(value: string | null | undefined): AdminArticleSortKey {
  return (ADMIN_ARTICLE_SORT_KEYS as readonly string[]).includes(value ?? "")
    ? (value as AdminArticleSortKey)
    : "createdAt";
}

function normalizeOrder(value: string | null | undefined): SortOrder {
  return value === "asc" ? "asc" : "desc";
}

function articleOrderBy(
  sort: AdminArticleSortKey,
  order: SortOrder,
): Prisma.ArticleOrderByWithRelationInput[] {
  switch (sort) {
    case "title":
      return [{ title: order }, { createdAt: "desc" }];
    case "author":
      return [{ author: order }, { source: order }, { createdAt: "desc" }];
    case "status":
      return [{ status: order }, { visibility: order }, { createdAt: "desc" }];
    case "difficulty":
      return [{ difficulty: order }, { createdAt: "desc" }];
    case "createdAt":
    default:
      return [{ createdAt: order }];
  }
}

function mapAdminArticleRow(article: Article): AdminArticleRow {
  return {
    id: article.id,
    title: article.title,
    author: article.author,
    source: article.source,
    category: article.category,
    status: article.status,
    visibility: article.visibility,
    sourceType: article.sourceType,
    difficulty: article.difficulty,
    readingMinutes: readingMinutesFor(article),
    createdAt: article.createdAt,
  };
}

/**
 * Searches/filters articles for the admin listing. Matches the query (case
 * insensitively via SQLite LIKE) against title, author and source, and
 * optionally restricts to a single processing `status`. Paginated.
 */
export async function searchArticles(
  opts: SearchArticlesOpts = {},
): Promise<AdminArticleSearch> {
  const query = (opts.query ?? "").trim();
  const status = normalizeStatusFilter(opts.status);
  const pageSize = opts.pageSize ?? ADMIN_ARTICLES_PAGE_SIZE;
  const page = Math.max(1, opts.page ?? 1);
  const context = opts.context ?? SYSTEM_ARTICLE_CONTEXT;
  const sort = normalizeSort(opts.sort);
  const order = normalizeOrder(opts.order);

  const where = adminVisibleArticleWhere(context, {
    ...(status ? { status } : {}),
    ...(query
      ? {
          OR: [
            { title: { contains: query } },
            { author: { contains: query } },
            { source: { contains: query } },
          ],
        }
      : {}),
  });

  const [total, rows] = await Promise.all([
    prisma.article.count({ where }),
    prisma.article.findMany({
      where,
      orderBy: articleOrderBy(sort, order),
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    articles: rows.map(mapAdminArticleRow),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    query,
    status,
    sort,
    order,
  };
}

export type AdminArticleAiCounts = {
  translations: number;
  vocabulary: number;
  quizQuestions: number;
  tags: number;
  speech: number;
  readingProgress: number;
};

export type DifficultyFeedbackCounts = {
  tooEasy: number;
  justRight: number;
  tooHard: number;
  total: number;
};

export type AdminArticleDetail = {
  article: Article;
  counts: AdminArticleAiCounts;
  difficultyFeedback: DifficultyFeedbackCounts;
  processingSteps: ProcessingStepRow[];
};

async function listArticleProcessingSteps(articleId: string): Promise<ProcessingStepRow[]> {
  try {
    return (await prisma.articleProcessingStep.findMany({
      where: { articleId },
      orderBy: { step: "asc" },
    })) as ProcessingStepRow[];
  } catch {
    return [];
  }
}

function buildDifficultyFeedbackCounts(
  feedbackRows: Array<{ vote: string }>,
): DifficultyFeedbackCounts {
  const counts: DifficultyFeedbackCounts = {
    tooEasy: 0,
    justRight: 0,
    tooHard: 0,
    total: feedbackRows.length,
  };

  for (const row of feedbackRows) {
    if (row.vote === "too_easy") counts.tooEasy++;
    else if (row.vote === "just_right") counts.justRight++;
    else if (row.vote === "too_hard") counts.tooHard++;
  }

  return counts;
}

/**
 * Loads a single article with the counts of its derived AI content, reader
 * progress, difficulty feedback distribution, and the durable step-level
 * processing state (RW-016) for the admin inspection view. Returns `null` for
 * unknown ids.
 */
export async function getAdminArticleDetail(
  id: string,
  context: ArticleAccessContext | null = SYSTEM_ARTICLE_CONTEXT,
): Promise<AdminArticleDetail | null> {
  const article = await getAdminVisibleArticleById(id, context);
  if (!article) {
    return null;
  }

  const [
    translations,
    vocabulary,
    quizQuestions,
    tags,
    speech,
    readingProgress,
    feedbackRows,
    processingSteps,
  ] = await Promise.all([
    prisma.translation.count({ where: { articleId: id } }),
    prisma.vocabularyItem.count({ where: { articleId: id } }),
    prisma.quizQuestion.count({ where: { articleId: id } }),
    prisma.articleTag.count({ where: { articleId: id } }),
    prisma.articleSpeech.count({ where: { articleId: id } }),
    prisma.readingProgress.count({ where: { articleId: id } }),
    prisma.articleDifficultyFeedback.findMany({
      where: { articleId: id },
      select: { vote: true },
    }),
    listArticleProcessingSteps(id),
  ]);

  return {
    article,
    counts: { translations, vocabulary, quizQuestions, tags, speech, readingProgress },
    difficultyFeedback: buildDifficultyFeedbackCounts(feedbackRows),
    processingSteps,
  };
}

/**
 * Deletes an article. Related AI content (translations, vocabulary, quiz
 * questions, speech, tag links) and reading progress are removed by the
 * schema's cascade rules. Returns false if the article does not exist.
 */
export async function deleteArticle(
  id: string,
  context: ArticleAccessContext | null = SYSTEM_ARTICLE_CONTEXT,
  audit?: AuditRequestInput,
): Promise<boolean> {
  const outcome = await prisma.$transaction(async (tx) => {
    const existing = await tx.article.findFirst({
      where: adminVisibleArticleWhere(context, { id }),
      select: { id: true },
    });
    if (!existing) {
      return null;
    }
    const mediaRetirement = await prepareArticleMediaAssetRetirement(tx, {
      articleId: id,
    });
    // Stamp the permanent DELETED outcome on the producing candidate(s) BEFORE the
    // delete (while `articleId` still links; the FK is SetNull) so the discovery
    // ledger atomically records the deletion and never auto-recreates the identity
    // (#1104, AC2). Recovery is an explicit, audited operator action.
    await markArticleCandidatesDeletedInTx(tx, id, new Date());
    await tx.article.delete({ where: { id } });
    if (audit) {
      await recordAuditFromRequest(audit, tx);
    }
    return { mediaRetirement };
  });
  if (!outcome) return false;

  await outcome.mediaRetirement.retire("article-delete");
  return true;
}

/**
 * Returns the distinct processing-status values visible to the given access
 * context, sorted alphabetically. Used to populate the status filter dropdown
 * on the admin articles listing page.
 */
export async function getAdminArticleStatuses(
  context: ArticleAccessContext | null = SYSTEM_ARTICLE_CONTEXT,
): Promise<string[]> {
  const rows = await prisma.article.findMany({
    where: adminVisibleArticleWhere(context),
    distinct: ["status"],
    select: { status: true },
    orderBy: { status: "asc" },
  });
  return rows.map((r) => r.status);
}

export type RebuildResult = {
  cleared: AdminArticleAiCounts;
};
type RebuildAuditFactory = (result: RebuildResult) => AuditRequestInput;
type RebuildTransaction = Pick<
  typeof prisma,
  | "translation"
  | "vocabularyItem"
  | "quizQuestion"
  | "articleTag"
  | "articleSpeech"
  | "mediaAsset"
  | "articleProcessingStep"
>;

async function clearArticleAiDerivatives(
  tx: RebuildTransaction,
  articleId: string,
): Promise<AdminArticleAiCounts> {
  const translations = await tx.translation.deleteMany({ where: { articleId } });
  const vocabulary = await tx.vocabularyItem.deleteMany({ where: { articleId } });
  const quizQuestions = await tx.quizQuestion.deleteMany({ where: { articleId } });
  const tags = await tx.articleTag.deleteMany({ where: { articleId } });
  const speech = await tx.articleSpeech.deleteMany({ where: { articleId } });

  await deleteArticleMediaAssetRecords(tx, { articleId, kind: "speech" });

  // Reset the durable step state for the cleared features (RW-016) so the admin
  // timeline reflects the post-rebuild reality. Difficulty is NOT cleared by a
  // rebuild, so its step row is preserved.
  await tx.articleProcessingStep.deleteMany({
    where: { articleId, step: { not: "difficulty" } },
  });

  return {
    translations: translations.count,
    vocabulary: vocabulary.count,
    quizQuestions: quizQuestions.count,
    tags: tags.count,
    speech: speech.count,
    readingProgress: 0,
  };
}

/**
 * Triggers a rebuild of an article's AI-derived content by clearing the cached
 * translations, vocabulary, quiz questions, speech and tag links. These are
 * regenerated lazily (and gracefully, when AI is configured) the next time a
 * reader opens the article. Reader progress is preserved. Returns null for an
 * unknown article id.
 */
export async function rebuildArticleAi(
  id: string,
  context: ArticleAccessContext | null = SYSTEM_ARTICLE_CONTEXT,
  audit?: RebuildAuditFactory,
): Promise<RebuildResult | null> {
  const outcome = await prisma.$transaction(async (tx) => {
    const existing = await tx.article.findFirst({
      where: adminVisibleArticleWhere(context, { id }),
      select: { id: true },
    });
    if (!existing) {
      return null;
    }

    const mediaRetirement = await prepareArticleMediaAssetRetirement(tx, {
      articleId: id,
      kind: "speech",
    });
    const result = { cleared: await clearArticleAiDerivatives(tx, id) };
    if (audit) {
      await recordAuditFromRequest(audit(result), tx);
    }
    return { result, mediaRetirement };
  });
  if (!outcome) return null;

  await outcome.mediaRetirement.retire("article-rebuild");
  return outcome.result;
}
