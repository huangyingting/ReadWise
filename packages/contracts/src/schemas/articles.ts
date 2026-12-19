import { z } from "zod";
import { Cursor, IsoDateTime, Level, LocalDate, ReadingLevelKey, Timezone, page } from "./common.ts";

export const ArticleProgress = z.object({
  /** Furthest scroll position reached, 0–100. */
  percent: z.number().int().min(0).max(100),
  completed: z.boolean(),
});
export type ArticleProgress = z.infer<typeof ArticleProgress>;

/** Card-sized article data for lists. */
export const ArticleSummary = z.object({
  id: z.string(),
  title: z.string(),
  author: z.string().nullable(),
  source: z.string().nullable(),
  category: z.string().nullable(),
  level: Level.nullable(),
  readingMinutes: z.number().int().nullable(),
  publishedAt: IsoDateTime.nullable(),
  heroImage: z.string().nullable(),
  /** The caller's reading progress, or null when not started. */
  progress: ArticleProgress.nullable(),
  /** Why the article was recommended (feed only). */
  reason: z.string().nullable(),
});
export type ArticleSummary = z.infer<typeof ArticleSummary>;

export const ArticlePage = page(ArticleSummary);
export type ArticlePage = z.infer<typeof ArticlePage>;

/** One reading level an article can be read at. */
export const ReadingLevelOption = z.object({
  key: ReadingLevelKey,
  /** Display label, e.g. "A2 · ~600L" or "Original". */
  label: z.string(),
  /** Matches the caller's English level. */
  recommended: z.boolean(),
});
export type ReadingLevelOption = z.infer<typeof ReadingLevelOption>;

/** The reading level shown and the levels the article offers. */
export const ArticleReadingLevel = z.object({
  /** The level the returned HTML is at. */
  key: ReadingLevelKey,
  /** A teacher's assignment fixes the level; other choices are ignored. */
  locked: z.boolean(),
  /** Easiest first, then "original"; empty for single-level articles. */
  options: z.array(ReadingLevelOption),
});
export type ArticleReadingLevel = z.infer<typeof ArticleReadingLevel>;

/** `?level=` for an article: absent shows the caller's default (an assignment's level, else the original). */
export const ArticleQuery = z.object({ level: ReadingLevelKey.optional() });

/** An article ready to read: sanitized HTML plus the caller's state. */
export const ArticleDetail = ArticleSummary.omit({ reason: true }).extend({
  sourceUrl: z.string().nullable(),
  /** Sanitized article HTML at `readingLevel.key` (safe to render). */
  html: z.string(),
  /** Headline at the shown level (the article title for the original). */
  headline: z.string(),
  readingLevel: ArticleReadingLevel,
  bookmarked: z.boolean(),
});
export type ArticleDetail = z.infer<typeof ArticleDetail>;

export const FeedQuery = z.object({
  cursor: Cursor.optional(),
  limit: z.coerce.number<number>().int().min(1).max(24).optional(),
  /** Only articles at or below this level. */
  level: Level.optional(),
});

/** Topic categories articles are filed under (also the learner's topic interests). */
export const TOPIC_CATEGORIES = [
  { slug: "world", label: "World" },
  { slug: "politics", label: "Politics" },
  { slug: "business", label: "Business" },
  { slug: "health", label: "Health" },
  { slug: "science", label: "Science" },
  { slug: "environment", label: "Environment" },
  { slug: "animals", label: "Animals" },
  { slug: "tech", label: "Tech" },
  { slug: "sports", label: "Sports" },
  { slug: "culture", label: "Culture" },
  { slug: "history", label: "History" },
  { slug: "travel", label: "Travel" },
  { slug: "ideas", label: "Ideas" },
  { slug: "entertainment", label: "Entertainment" },
] as const;

export const MATURITY_BANDS = ["elementary", "middle_school", "high_school"] as const;
export const READING_SKILLS = [
  "textual_evidence",
  "main_idea",
  "cause_effect",
  "vocabulary_in_context",
  "point_of_view",
  "argument",
] as const;

/** Browse the library: a category (or all), or personalized picks, with filters. */
export const ArticlesQuery = z.object({
  /** `picks` ranks for the caller (overrides `category`). */
  view: z.enum(["picks"]).optional(),
  category: z.string().max(80).optional(),
  /** Only articles at or below this level. */
  level: Level.optional(),
  /** Filter within the listing (title/summary match). */
  q: z.string().trim().max(200).optional(),
  /** Content suitable at or below this maturity band (plus general). */
  maturity: z.enum(MATURITY_BANDS).optional(),
  /** Articles whose quiz checks this reading skill. */
  skill: z.enum(READING_SKILLS).optional(),
  cursor: Cursor.optional(),
  limit: z.coerce.number<number>().int().min(1).max(24).optional(),
});

/** Full-text article search across everything the caller can read. */
export const SearchQuery = z.object({
  /** Blank returns no results (not an error). */
  q: z.string().max(200).default(""),
  cursor: Cursor.optional(),
  limit: z.coerce.number<number>().int().min(1).max(50).optional(),
});

export const ImportsQuery = z.object({
  cursor: Cursor.optional(),
  limit: z.coerce.number<number>().int().min(1).max(50).optional(),
});

/** Either a URL to fetch, or pasted text (with an optional title). */
export const ImportBody = z.object({
  url: z.string().trim().min(1).max(2000).nullish(),
  title: z.string().trim().min(1).max(500).nullish(),
  text: z.string().max(200_000).nullish(),
});
export const ImportedArticle = z.object({
  id: z.string(),
  /** True when the caller had already imported this URL (no quota used). */
  duplicate: z.boolean(),
});

export const BookmarksQuery = z.object({
  cursor: Cursor.optional(),
});

export const ProgressBody = z.object({
  percent: z.number().min(0).max(100),
  /** Device timezone, used to attribute the reading to the learner's local day. */
  timezone: Timezone.optional(),
  /** Local date the reading happened (offline replays); activity is credited only for today. */
  localDate: LocalDate.optional(),
});

export const BookmarkState = z.object({ bookmarked: z.boolean() });
