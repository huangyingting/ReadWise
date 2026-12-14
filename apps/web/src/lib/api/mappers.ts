/**
 * Maps domain read models to `/api/v1` DTOs. Mappers copy only the fields the
 * contract declares and normalize dates to ISO strings; the route then parses
 * the result through the contract.
 */
import type {
  ArticlePage,
  ArticleSummary,
  DictionaryEntry,
  Highlight,
  Level,
  SavedWord,
  Today,
  UserSummary,
} from "@readwise/contracts";
import type { ListingArticle } from "@/lib/article-library";
import { getProgressSummaries, type ProgressSummary } from "@/lib/engagement/progress";
import type { SavedWordView } from "@/lib/lexical/saved-words";
import type { DictionaryResult } from "@/lib/lexical/provider";
import type { TodayViewModel } from "@/lib/engagement/today-session";
import { isDifficultyLevel } from "@/lib/leveling/cefr-primitives";
import { nextCursor } from "./cursor";

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function isoOrNull(value: Date | string | null | undefined): string | null {
  return value ? iso(value) : null;
}

/** A CEFR level, or null for missing or unrecognized values. */
export function toLevel(value: string | null | undefined): Level | null {
  return value && isDifficultyLevel(value) ? value : null;
}

export function toUserSummary(user: {
  id: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
  role: string;
}): UserSummary {
  return { id: user.id, name: user.name ?? null, email: user.email ?? null, image: user.image ?? null, role: user.role };
}

export function toArticleSummary(
  article: ListingArticle,
  progress: ProgressSummary | null = null,
  reason: string | null = null,
): ArticleSummary {
  return {
    id: article.id,
    title: article.title,
    author: article.author,
    source: article.source,
    category: article.category,
    level: toLevel(article.difficulty),
    readingMinutes: article.readingMinutes,
    publishedAt: isoOrNull(article.publishedAt),
    heroImage: article.heroImage,
    progress: progress ? { percent: Math.round(progress.percent), completed: progress.completed } : null,
    reason,
  };
}

/** One page of article cards with the caller's progress attached. */
export async function toArticlePage(
  userId: string,
  articles: ListingArticle[],
  page: { offset: number; hasMore: boolean; reasons?: Record<string, string> },
): Promise<ArticlePage> {
  const progress = await getProgressSummaries(
    userId,
    articles.map((article) => article.id),
  );
  return {
    items: articles.map((article) =>
      toArticleSummary(article, progress[article.id] ?? null, page.reasons?.[article.id] ?? null),
    ),
    nextCursor: nextCursor(page.hasMore, page.offset + articles.length),
  };
}

export function toSavedWord(view: SavedWordView): SavedWord {
  return {
    id: view.id,
    word: view.word,
    explanation: view.explanation,
    example: view.example,
    contextSentence: view.contextSentence,
    articleId: view.articleId,
    createdAt: iso(view.createdAt),
    dueAt: isoOrNull(view.dueAt),
  };
}

export function toHighlight(row: {
  id: string;
  quote: string;
  note: string | null;
  color: string | null;
  createdAt: Date;
  article: { id: string; title: string };
}): Highlight {
  return {
    id: row.id,
    quote: row.quote,
    note: row.note,
    color: row.color,
    createdAt: iso(row.createdAt),
    article: { id: row.article.id, title: row.article.title },
  };
}

export function toDictionaryEntry(result: DictionaryResult): DictionaryEntry {
  return {
    word: result.word,
    found: result.found,
    lookedUp: result.lookedUp ?? null,
    phonetic: result.phonetic ?? null,
    audioUrl: result.audio ?? null,
    meanings: result.meanings.map((meaning) => ({
      partOfSpeech: meaning.partOfSpeech,
      definitions: meaning.definitions.map((d) => ({ definition: d.definition, example: d.example ?? null })),
    })),
    frequencyTier: result.frequencyTier ?? null,
  };
}

export function toToday(view: TodayViewModel): Today {
  return {
    localDate: view.localDate,
    status: view.status,
    heading: view.goalPathCopy.heading,
    completionMessage: view.goalPathCopy.completion,
    primaryArticle: view.primaryArticle ? toArticleSummary(view.primaryArticle) : null,
    backups: view.backups.map((article) => toArticleSummary(article)),
    steps: {
      reading: { state: view.steps.reading.state, completedAt: isoOrNull(view.steps.reading.completedAt) },
      comprehension: {
        state: view.steps.comprehension.state,
        completedAt: isoOrNull(view.steps.comprehension.completedAt),
      },
      wordReview: {
        state: view.steps.wordReview.state,
        targetCount: view.steps.wordReview.targetCount,
        completedAt: isoOrNull(view.steps.wordReview.completedAt),
      },
    },
    completedSteps: view.progress.completedSteps,
    totalSteps: view.progress.totalSteps,
    next: view.cta.kind,
  };
}
