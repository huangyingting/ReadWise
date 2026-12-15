/**
 * Reading lists, batch lookups for listing pages, curated series, and practice
 * history (quiz mastery, pronunciation).
 */
import { z } from "zod";
import { ArticleProgress, ArticleSummary } from "./articles.ts";
import { IsoDateTime, clampedIntQuery } from "./common.ts";

// ---- reading lists ----------------------------------------------------------

export const ReadingList = z.object({
  id: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  /** Number of articles in the list. */
  count: z.number(),
});
export type ReadingList = z.infer<typeof ReadingList>;
export const ReadingLists = z.object({ lists: z.array(ReadingList) });

/** One list with its articles, newest additions first. */
export const ReadingListDetail = z.object({
  list: z.object({ id: z.string(), name: z.string(), isDefault: z.boolean() }),
  articles: z.array(ArticleSummary),
});
export type ReadingListDetail = z.infer<typeof ReadingListDetail>;

export const ListNameBody = z.object({ name: z.string().trim().min(1).max(200) });
export const CreatedReadingList = z.object({
  list: z.object({ id: z.string(), name: z.string(), isDefault: z.boolean() }),
});
export const RenamedReadingList = z.object({ list: z.object({ id: z.string(), name: z.string() }) });

export const ListItemParams = z.object({
  id: z.string().trim().min(1).max(200),
  articleId: z.string().trim().min(1).max(200),
});

export const ArticleListMembership = z.object({
  lists: z.array(z.object({ id: z.string(), name: z.string(), isDefault: z.boolean(), hasArticle: z.boolean() })),
});

// ---- listing-page lookups ---------------------------------------------------

export const ArticleIdsBody = z.object({ ids: z.array(z.string().trim().min(1).max(200)).max(200) });
export const BookmarkedIds = z.object({
  /** The subset of the requested ids saved in any of the caller's lists. */
  bookmarked: z.array(z.string()),
});
export const ProgressLookup = z.object({ progress: z.record(z.string(), ArticleProgress) });

/** How many in-progress articles to return (1–20, default 10). */
export const InProgressQuery = z.object({ limit: clampedIntQuery(1, 20, 10) });
/** Articles the caller started but has not finished, most recently read first, each with its progress. */
export const InProgressArticles = z.object({ items: z.array(ArticleSummary) });

// ---- series -----------------------------------------------------------------

export const SeriesEnrollmentStatus = z.enum(["active", "paused", "completed"]);
export const ReadingSeries = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  topic: z.string().nullable(),
  targetLevelMin: z.string().nullable(),
  targetLevelMax: z.string().nullable(),
  articleCount: z.number(),
  enrollment: z
    .object({
      status: SeriesEnrollmentStatus,
      /** Index of the next article to read. */
      nextIndex: z.number(),
      startedAt: IsoDateTime,
      completedAt: IsoDateTime.nullable(),
    })
    .nullable(),
});
export type ReadingSeries = z.infer<typeof ReadingSeries>;
export const ReadingSeriesList = z.object({ series: z.array(ReadingSeries) });
export const SeriesEnrollment = z.object({ ok: z.literal(true), status: SeriesEnrollmentStatus });

// ---- practice history -------------------------------------------------------

export const QuizMastery = z.object({
  totalAttempts: z.number(),
  articlesQuizzed: z.number(),
  averageScore: z.number().nullable(),
  /** Last ≤10 attempts, oldest first. */
  recentTrend: z.array(z.object({ completedAt: IsoDateTime, scorePct: z.number() })),
});

/** Scores come from on-device assessment; the server clamps them to 0–100. */
const Score = z.number().transform((value) => Math.min(100, Math.max(0, Math.round(value))));
export const PronunciationAttemptBody = z.object({
  referenceText: z.string().trim().min(1).max(2000),
  accuracyScore: Score,
  fluencyScore: Score,
  completenessScore: Score,
  pronScore: Score,
  articleId: z.string().trim().min(1).max(200).nullish(),
});

export const PronunciationAttempt = z.object({
  id: z.string(),
  referenceText: z.string(),
  accuracyScore: z.number(),
  fluencyScore: z.number(),
  completenessScore: z.number(),
  pronScore: z.number(),
  articleId: z.string().nullable(),
  createdAt: IsoDateTime,
});
export const RecordedPronunciation = z.object({ attempt: PronunciationAttempt, best: z.number().nullable() });

const PronunciationTrend = z.object({
  key: z.string(),
  articleId: z.string().nullable(),
  referenceText: z.string(),
  attempts: z.number(),
  firstScore: z.number(),
  latestScore: z.number(),
  bestScore: z.number(),
  averageScore: z.number(),
  trendDelta: z.number(),
  lastPracticedAt: IsoDateTime,
  scores: z.array(z.number()),
});
export const PronunciationHistoryQuery = z.object({ limit: clampedIntQuery(1, 100, 20) });
export const PronunciationHistory = z.object({
  attempts: z.array(PronunciationAttempt),
  attemptCount: z.number(),
  bestPronScore: z.number().nullable(),
  averageScore: z.number().nullable(),
  trends: z.array(PronunciationTrend),
  weakSentences: z.array(PronunciationTrend),
});
export type PronunciationHistory = z.infer<typeof PronunciationHistory>;
