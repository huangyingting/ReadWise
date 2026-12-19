/**
 * Today Session — lightweight comprehension feedback & remediation (#807).
 *
 * @server-only — the orchestration imports Prisma (via the repository, the
 * `TodayComprehensionFeedback` delegate, and the existing mastery paths). The
 * controlled-value constants + validators at the top are pure and unit-tested
 * in isolation.
 *
 * v1.1 replaces the heavyweight "full article quiz / difficulty feedback"
 * comprehension signal with a low-pressure post-reading self-check:
 *
 *   1. A single self-rating (`confident` | `partial` | `confused`).
 *   2. ZERO or ONE lightweight MCQ drawn from the article's existing
 *      `QuizQuestion` rows (most recently added when present; self-rating only
 *      when none exist — graceful degradation).
 *
 * Self-rating ALONE advances `comprehensionCompletedAt` — no forced quiz. A
 * wrong MCQ answer surfaces a low-pressure remediation step (a deep-link back to
 * the article reader; no AI). Structured weakness signals feed the EXISTING
 * mastery paths (`updateArticleMastery` + Learner evidence) without
 * requiring a full quiz attempt.
 *
 * Privacy invariant: this module persists/logs IDS, ENUMS, and BOOLEANS ONLY —
 * the self-rating, an optional question id, a boolean MCQ outcome, a controlled
 * skill tag, and the remediation-viewed flag. It NEVER stores or emits article
 * text, question text, answer/option text, definitions, or explanations.
 */

import { Prisma } from "@prisma/client";
import {
  articleAccessContextForUser,
  getReadableArticleById,
} from "@/lib/article-library";
import { prisma } from "@/lib/database/prisma";
import { bestEffortMastery } from "@/lib/learning/primitives";
import { updateArticleMastery } from "@/lib/learning/article-mastery";
import { recordLearnerEvidence } from "@/lib/learning/learner-evidence";
import { getTodaySession } from "./repository";
import { resolveLocalDate } from "./local-date";
import { markTodayComprehensionComplete } from "./completion";
import { emitTodayComprehensionSubmitted } from "./analytics";
import type { TodayCompletionTier, TodaySessionStatus } from "./types";

// ---------------------------------------------------------------------------
// Controlled values (pure)
// ---------------------------------------------------------------------------

/** Low-pressure self-rating answers. Controlled — never free text. */
export const COMPREHENSION_SELF_RATINGS = [
  "confident",
  "partial",
  "confused",
] as const;

export type ComprehensionSelfRating =
  (typeof COMPREHENSION_SELF_RATINGS)[number];

export function isComprehensionSelfRating(
  value: unknown,
): value is ComprehensionSelfRating {
  return (
    typeof value === "string" &&
    (COMPREHENSION_SELF_RATINGS as readonly string[]).includes(value)
  );
}

/**
 * Controlled skill tags a comprehension MCQ can carry. Lets weakness signals
 * distinguish the four reading sub-skills "where available" (#807 AC). Stored as
 * a controlled string — never the question text behind the tag.
 */
export const COMPREHENSION_SKILL_TAGS = [
  "main_idea",
  "detail",
  "inference",
  "vocabulary_in_context",
] as const;

export type ComprehensionSkillTag =
  (typeof COMPREHENSION_SKILL_TAGS)[number];

export function isComprehensionSkillTag(
  value: unknown,
): value is ComprehensionSkillTag {
  return (
    typeof value === "string" &&
    (COMPREHENSION_SKILL_TAGS as readonly string[]).includes(value)
  );
}

// ---------------------------------------------------------------------------
// MCQ selection (server-only) — ids/options for DISPLAY, never the answer
// ---------------------------------------------------------------------------

/**
 * A single comprehension MCQ shaped for DISPLAY. Deliberately omits
 * `correctIndex` so the answer is never leaked to the client — grading happens
 * server-side in {@link submitTodayComprehension}.
 */
export type TodayComprehensionQuestion = {
  id: string;
  question: string;
  options: string[];
};

/** Parse a stored `options` JSON column into a clean `string[]`. */
function parseOptions(raw: Prisma.JsonValue | null | undefined): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((o): o is string => typeof o === "string");
  }
  return [];
}

/**
 * Select ONE lightweight comprehension MCQ for an article from its existing
 * cached `QuizQuestion` rows, or `null` when none exist (graceful degradation to
 * self-rating only). Picks the most recently added question — the question
 * selection policy is intentionally simple and tag-agnostic because the current
 * `QuizQuestion` schema carries no per-question skill tag. Returns the id +
 * display text + options ONLY (never `correctIndex`).
 */
export async function selectTodayComprehensionQuestion(
  articleId: string,
): Promise<TodayComprehensionQuestion | null> {
  const row = await prisma.quizQuestion.findFirst({
    where: { articleId },
    orderBy: { createdAt: "desc" },
    select: { id: true, question: true, options: true },
  });
  if (!row) return null;
  return {
    id: row.id,
    question: row.question,
    options: parseOptions(row.options),
  };
}

// ---------------------------------------------------------------------------
// Comprehension check — GET (selection for the UI)
// ---------------------------------------------------------------------------

/** Privacy-safe payload describing today's comprehension self-check. */
export type TodayComprehensionCheck = {
  /** True when there is an active Today session with a primary article. */
  available: boolean;
  /** The day's primary article id (deep-link anchor), or null. */
  articleId: string | null;
  /** The optional MCQ to present, or null (self-rating only). */
  question: TodayComprehensionQuestion | null;
  /** True once the comprehension step has already completed today. */
  completed: boolean;
  /** True once a feedback row has already been recorded today (idempotent UI). */
  alreadySubmitted: boolean;
};

function unavailableComprehensionCheck(): TodayComprehensionCheck {
  return {
    available: false,
    articleId: null,
    question: null,
    completed: false,
    alreadySubmitted: false,
  };
}

async function isReadablePrimaryArticle(
  userId: string,
  articleId: string,
): Promise<boolean> {
  const access = await articleAccessContextForUser({ id: userId });
  const article = await getReadableArticleById(articleId, access, {
    select: { id: true },
  });
  return article !== null;
}

/**
 * Load the comprehension self-check for an authenticated learner's local day.
 * Resolves the day's primary article, selects an optional MCQ, and reports
 * whether the step is already complete / already submitted so the UI degrades
 * gracefully (self-rating only when no question exists; hidden once done).
 */
export async function loadTodayComprehensionCheck(args: {
  userId: string;
  requestTimezone?: string | null;
  now?: Date;
}): Promise<TodayComprehensionCheck> {
  const now = args.now ?? new Date();
  const { localDate } = await resolveLocalDate({
    userId: args.userId,
    requestTimezone: args.requestTimezone,
    now,
  });
  const session = await getTodaySession(args.userId, localDate);
  if (!session || !session.primaryArticleId) {
    return unavailableComprehensionCheck();
  }
  if (!(await isReadablePrimaryArticle(args.userId, session.primaryArticleId))) {
    return unavailableComprehensionCheck();
  }

  const [question, existing] = await Promise.all([
    selectTodayComprehensionQuestion(session.primaryArticleId),
    prisma.todayComprehensionFeedback.findFirst({
      where: { userId: args.userId, todaySessionId: session.id },
      select: { id: true },
    }),
  ]);

  return {
    available: session.status === "active",
    articleId: session.primaryArticleId,
    question,
    completed: session.comprehensionCompletedAt != null,
    alreadySubmitted: existing != null,
  };
}

// ---------------------------------------------------------------------------
// Comprehension check — POST (submit + mastery + remediation)
// ---------------------------------------------------------------------------

export type SubmitTodayComprehensionArgs = {
  userId: string;
  requestTimezone?: string | null;
  localDate?: string | null;
  now?: Date;
  /** Required controlled self-rating. */
  selfRating: ComprehensionSelfRating;
  /** Optional id of the MCQ that was shown. */
  questionId?: string | null;
  /** Optional chosen option index — graded server-side against `correctIndex`. */
  selectedIndex?: number | null;
  /** Optional controlled skill tag for the MCQ (weakness-signal dimension). */
  skillTag?: ComprehensionSkillTag | null;
  /** True when the learner opened the remediation card (sticky once true). */
  remediationViewed?: boolean;
};

/** Privacy-safe result of a comprehension submission. */
export type TodayComprehensionResult = {
  /** False when there was no active Today session / primary article to attach to. */
  updated: boolean;
  status: TodaySessionStatus | null;
  completionTier: TodayCompletionTier | null;
  completed: boolean;
  /** True/false when an MCQ was graded; null when no MCQ was answered. */
  mcqCorrect: boolean | null;
  /** Low-pressure remediation guidance (shown on a wrong answer). */
  remediation: {
    /** True when remediation should be shown (wrong MCQ answer). */
    show: boolean;
    /** Deep-link back to the article reader, or null. Never embeds content. */
    articleHref: string | null;
  };
};

type GradedSubmittedQuestion = {
  effectiveQuestionId: string | null;
  mcqCorrect: boolean | null;
};

/**
 * Upsert (idempotently) the single `TodayComprehensionFeedback` row for a Today
 * session. Persists IDS / ENUMS / BOOLEANS ONLY. `remediationViewed` is sticky:
 * once true it never flips back to false on a re-submit.
 */
async function upsertComprehensionFeedback(args: {
  userId: string;
  todaySessionId: string;
  articleId: string;
  selfRating: ComprehensionSelfRating;
  questionId: string | null;
  mcqCorrect: boolean | null;
  skillTag: ComprehensionSkillTag | null;
  remediationViewed: boolean;
}): Promise<boolean> {
  const existing = await prisma.todayComprehensionFeedback.findFirst({
    where: { userId: args.userId, todaySessionId: args.todaySessionId },
    select: { id: true, remediationViewed: true },
  });

  const remediationViewed =
    args.remediationViewed || (existing?.remediationViewed ?? false);
  const data = {
    selfRating: args.selfRating,
    questionId: args.questionId,
    mcqCorrect: args.mcqCorrect,
    skillTag: args.skillTag,
    remediationViewed,
  };

  if (existing) {
    await prisma.todayComprehensionFeedback.update({
      where: { id: existing.id },
      data,
    });
    return false;
  }

  try {
    await prisma.todayComprehensionFeedback.create({
      data: {
        userId: args.userId,
        todaySessionId: args.todaySessionId,
        articleId: args.articleId,
        ...data,
      },
    });
    return true;
  } catch (error) {
    if (
      !(error instanceof Prisma.PrismaClientKnownRequestError) ||
      error.code !== "P2002"
    ) {
      throw error;
    }

    const winner = await prisma.todayComprehensionFeedback.findFirst({
      where: { userId: args.userId, todaySessionId: args.todaySessionId },
      select: { id: true, remediationViewed: true },
    });
    if (!winner) throw error;

    await prisma.todayComprehensionFeedback.update({
      where: { id: winner.id },
      data: {
        ...data,
        remediationViewed:
          winner.remediationViewed || args.remediationViewed,
      },
    });
    return false;
  }
}

function answerableQuestionId(args: SubmitTodayComprehensionArgs): string | null {
  const { questionId, selectedIndex } = args;
  if (
    !questionId ||
    typeof selectedIndex !== "number" ||
    !Number.isInteger(selectedIndex)
  ) {
    return null;
  }
  return questionId;
}

async function gradeSubmittedQuestion(
  args: SubmitTodayComprehensionArgs,
  articleId: string,
): Promise<GradedSubmittedQuestion> {
  const questionId = answerableQuestionId(args);
  if (!questionId) {
    return { effectiveQuestionId: null, mcqCorrect: null };
  }

  const question = await prisma.quizQuestion.findFirst({
    where: { id: questionId, articleId },
    select: { correctIndex: true },
  });
  if (!question) {
    return { effectiveQuestionId: null, mcqCorrect: null };
  }

  return {
    effectiveQuestionId: questionId,
    mcqCorrect: args.selectedIndex === question.correctIndex,
  };
}

function remediationWasViewed(
  args: SubmitTodayComprehensionArgs,
  remediationShow: boolean,
): boolean {
  return args.remediationViewed === true || remediationShow;
}

function remediationFor(
  articleId: string,
  show: boolean,
): TodayComprehensionResult["remediation"] {
  return {
    show,
    articleHref: show ? `/reader/${articleId}` : null,
  };
}

function masteryUpdates(args: {
  userId: string;
  articleId: string;
  selfRating: ComprehensionSelfRating;
  skillTag: ComprehensionSkillTag | null;
  mcqCorrect: boolean | null;
}): Array<Promise<unknown>> {
  return [
    bestEffortMastery("today.comprehension_article_mastery", () =>
      updateArticleMastery(args.userId, args.articleId),
    ),
    recordLearnerEvidence(args.userId, {
      activity: "today-comprehension",
      selfRating: args.selfRating,
      skillTag: args.skillTag,
      mcqCorrect: args.mcqCorrect,
    }),
  ];
}

/**
 * Submit a learner's comprehension self-check for their local day.
 *
 *   - Advances the Today comprehension step from the self-rating ALONE
 *     (idempotent via {@link markTodayComprehensionComplete}).
 *   - Grades the optional MCQ SERVER-SIDE against the cached
 *     `QuizQuestion.correctIndex` (the client never receives the answer); a
 *     question that is missing or not part of today's primary article is
 *     ignored (`mcqCorrect = null`).
 *   - Persists the controlled feedback row (ids/enums/booleans only).
 *   - Feeds weakness signals into the EXISTING mastery paths
 *     (`updateArticleMastery` + Learner evidence) best-effort — a mastery
 *     failure NEVER breaks comprehension completion.
 *   - Returns a wrong-answer remediation deep-link (no AI, no embedded content).
 *
 * Returns `null` (caller maps to a no-op response) when there is no active Today
 * session or primary article to attach the check to.
 */
export async function submitTodayComprehension(
  args: SubmitTodayComprehensionArgs,
): Promise<TodayComprehensionResult | null> {
  const now = args.now ?? new Date();
  const localDate =
    args.localDate ??
    (
      await resolveLocalDate({
        userId: args.userId,
        requestTimezone: args.requestTimezone,
        now,
      })
    ).localDate;
  const session = await getTodaySession(args.userId, localDate);
  if (!session || !session.primaryArticleId) return null;
  const articleId = session.primaryArticleId;
  if (!(await isReadablePrimaryArticle(args.userId, articleId))) return null;

  // ── Grade the optional MCQ server-side (never trust a client outcome) ──────
  const skillTag = isComprehensionSkillTag(args.skillTag) ? args.skillTag : null;
  const { effectiveQuestionId, mcqCorrect } = await gradeSubmittedQuestion(args, articleId);
  const remediationShow = mcqCorrect === false;
  const remediationViewed = remediationWasViewed(args, remediationShow);

  // ── Advance the comprehension step from the self-rating alone ──────────────
  const view = await markTodayComprehensionComplete({
    userId: args.userId,
    articleId,
    now,
    requestTimezone: args.requestTimezone,
    localDate,
    selfRating: args.selfRating,
  });

  // ── Persist the controlled feedback row (ids/enums/booleans only) ──────────
  const feedbackCreated = await bestEffortMastery(
    "today.comprehension_feedback",
    () =>
      upsertComprehensionFeedback({
        userId: args.userId,
        todaySessionId: session.id,
        articleId,
        selfRating: args.selfRating,
        questionId: effectiveQuestionId,
        mcqCorrect,
        skillTag,
        remediationViewed,
      }),
  );

  // ── Feed weakness signals into the EXISTING mastery paths (best-effort) ────
  if (feedbackCreated === true) {
    await Promise.all(
      masteryUpdates({
        userId: args.userId,
        articleId,
        selfRating: args.selfRating,
        skillTag,
        mcqCorrect,
      }),
    );
  }

  // ── Product analytics (metadata only — enums/booleans, never content) ──────
  if (view && feedbackCreated === true) {
    await emitTodayComprehensionSubmitted(view, {
      selfRating: args.selfRating,
      skillTag,
      mcqCorrect,
      remediationViewed,
    });
  }

  return {
    updated: view != null,
    status: view?.status ?? null,
    completionTier: view?.completionTier ?? null,
    completed: view?.completedAt != null,
    mcqCorrect,
    remediation: remediationFor(articleId, remediationShow),
  };
}
