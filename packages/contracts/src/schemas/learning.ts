/**
 * Learning actions beyond the core loop: Today steps, cloze review, study-plan
 * history, and saved-word maintenance (journal, export, bulk removal).
 */
import { z } from "zod";
import { IsoDateTime, LocalTimeFields, Timezone, clampedIntQuery } from "./common.ts";

// ---- Today actions ----------------------------------------------------------

export const TodayStatus = z.enum(["active", "skipped", "completed"]);
export const TodayCompletionTier = z.enum(["none", "reading", "comprehension", "full"]);

/** No active Today session (or a no-candidate day): nothing changed. */
export const TodayNotUpdated = z.object({ updated: z.literal(false) });

export const TodayStepUpdate = z.object({
  updated: z.literal(true),
  status: TodayStatus,
  completionTier: TodayCompletionTier,
  completed: z.boolean(),
});
export const TodayStepResult = z.union([TodayStepUpdate, TodayNotUpdated]);
export type TodayStepResult = z.infer<typeof TodayStepResult>;

export const TodayLocalTimeBody = z.object(LocalTimeFields);

export const TodayTimezoneQuery = z.object({ timezone: Timezone.optional() });

export const TodayComprehensionCheck = z.object({
  available: z.boolean(),
  articleId: z.string().nullable(),
  /** The day's optional MCQ; never includes the correct answer. */
  question: z.object({ id: z.string(), question: z.string(), options: z.array(z.string()) }).nullable(),
  completed: z.boolean(),
  alreadySubmitted: z.boolean(),
});
export type TodayComprehensionCheck = z.infer<typeof TodayComprehensionCheck>;

export const COMPREHENSION_SELF_RATINGS = ["confident", "partial", "confused"] as const;
export const COMPREHENSION_SKILL_TAGS = ["main_idea", "detail", "inference", "vocabulary_in_context"] as const;

export const TodayComprehensionBody = z.object({
  selfRating: z.enum(COMPREHENSION_SELF_RATINGS),
  questionId: z.string().trim().max(200).nullish(),
  /** Clamped to 0–50 server-side. */
  selectedIndex: z.number().nullish(),
  skillTag: z.enum(COMPREHENSION_SKILL_TAGS).nullish(),
  remediationViewed: z.boolean().nullish(),
  ...LocalTimeFields,
});

export const TodayComprehensionResult = z.union([
  z.object({
    updated: z.boolean(),
    status: TodayStatus.nullable(),
    completionTier: TodayCompletionTier.nullable(),
    completed: z.boolean(),
    mcqCorrect: z.boolean().nullable(),
    remediation: z.object({ show: z.boolean(), articleHref: z.string().nullable() }),
  }),
  TodayNotUpdated,
]);
export type TodayComprehensionResult = z.infer<typeof TodayComprehensionResult>;

export const TODAY_SKIP_REASONS = ["not_interested", "too_busy", "too_hard", "too_easy", "other"] as const;
export const TodaySkipBody = z.object({ skipReason: z.enum(TODAY_SKIP_REASONS), ...LocalTimeFields });
export const TodaySkipResult = z.object({
  skipped: z.boolean(),
  /** The daily skip limit was reached; offer browsing instead. */
  limitReached: z.boolean(),
  browseFallback: z.boolean(),
  status: TodayStatus,
  completionTier: TodayCompletionTier,
  promotedBackupIds: z.array(z.string()),
});
export type TodaySkipResult = z.infer<typeof TodaySkipResult>;

export const TodayArticleBody = z.object({
  articleId: z.string().trim().min(1).max(200),
  timezone: Timezone.nullish(),
});

export const TodayReflectionBody = z.object({
  highlightId: z.string().trim().min(1).max(200),
  /** One sentence, stored as the highlight's note. */
  sentence: z.string().trim().min(1).max(2000),
});
export const TodayReflectionResult = z.object({ ok: z.literal(true), highlightId: z.string() });

// ---- study ------------------------------------------------------------------

export const ClozeQuery = z.object({
  limit: clampedIntQuery(1, 50, 20),
});
export const ClozeCard = z.object({
  id: z.string(),
  word: z.string(),
  explanation: z.string().nullable(),
  example: z.string().nullable(),
  contextSentence: z.string().nullable(),
  articleId: z.string().nullable(),
  /** Null when the example cannot be masked; review the definition instead. */
  cloze: z.object({ masked: z.string(), answerLength: z.number() }).nullable(),
});
export const ClozeDeck = z.object({ items: z.array(ClozeCard) });

export const STUDY_AREA_KINDS = ["vocabulary", "grammar", "reading", "listening", "pronunciation", "comprehension"] as const;
export const StudyPlanSnapshot = z.object({
  id: z.string(),
  sourceVersion: z.string(),
  generatedAt: IsoDateTime,
  weekStart: z.string().optional(),
  weekEnd: z.string().optional(),
  summary: z.string(),
  weakAreas: z.array(
    z.object({
      kind: z.enum(STUDY_AREA_KINDS),
      severity: z.number(),
      label: z.string(),
      detail: z.string(),
      evidence: z.array(z.string()),
    }),
  ),
  items: z.array(
    z.object({
      id: z.string(),
      kind: z.enum([...STUDY_AREA_KINDS, "reading-rec", "general"]),
      title: z.string(),
      description: z.string(),
      href: z.string(),
      cta: z.string(),
    }),
  ),
  isStarter: z.boolean(),
});
export const StudyPlanHistoryQuery = z.object({
  limit: clampedIntQuery(1, 52, 8),
});
export const StudyPlanHistory = z.object({ history: z.array(StudyPlanSnapshot) });

// ---- saved-word maintenance -------------------------------------------------

export const WordJournalQuery = z.object({
  q: z.string().max(200).optional(),
  articleId: z.string().max(200).optional(),
  filter: z.enum(["all", "due", "new"]).default("all"),
  page: clampedIntQuery(1, 9999, 1),
});
export const WordJournal = z.object({
  words: z.array(
    z.object({
      id: z.string(),
      word: z.string(),
      explanation: z.string().nullable(),
      example: z.string().nullable(),
      contextSentence: z.string().nullable(),
      articleId: z.string().nullable(),
      createdAt: IsoDateTime,
      dueAt: IsoDateTime.nullable(),
    }),
  ),
  /** Source article titles (readable articles only), keyed by article id. */
  articles: z.record(z.string(), z.string()),
  total: z.number(),
  page: z.number(),
  totalPages: z.number(),
  pageSize: z.number(),
});
export type WordJournal = z.infer<typeof WordJournal>;

export const WordListBody = z.object({ words: z.array(z.string().trim().min(1).max(200)).max(200) });
export const RemovedWords = z.object({ removed: z.number() });
export const EraseWordContextBody = z.object({ word: z.string().trim().min(1).max(200) });
export const ErasedWordContext = z.object({ erased: z.boolean() });
export const WordExportQuery = z.object({ format: z.enum(["csv", "anki"]).default("csv") });
