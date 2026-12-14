/**
 * AI Tutor commands — AI subsystem (ADR-0010 §6).
 *
 * Provides a per-user, per-article conversational tutor grounded in the
 * article text. Conversation turns are persisted in `TutorMessage` via an
 * explicit transaction boundary; fallback responses (AI unconfigured /
 * request failure) are NEVER persisted.
 *
 * Previously at `src/lib/tutor.ts` (flat helper). Moved here so the
 * multi-model write and AI-provider orchestration live in the AI subsystem
 * that owns them (Phase 3, #686).
 */

import { prisma } from "@/lib/database/prisma";
import { chatComplete, isAiConfigured } from "./facade";
import { articleHtmlToReaderText } from "@/lib/content-pipeline";
import { moderateText, MODERATION_FALLBACK_MESSAGE } from "./output/moderation";
import { renderPrompt, promptModelParams, activePromptVersion } from "./prompts";
import { getProfile } from "@/lib/profile";
import { buildTutorContext } from "@/lib/learning/coach-memory";
import { bestEffortMastery } from "@/lib/learning/primitives";
import { recordAiFallback } from "./ledger";
import type { AiFallbackReason } from "./fallback-reasons";
import {
  getAiProcessableArticleById,
  isArticleOperator,
  SYSTEM_ARTICLE_CONTEXT,
  type ArticleAccessContext,
} from "@/lib/article-library";
import { t } from "@/lib/i18n";

/** Max characters of article plain-text sent to the model as grounding. */
const MAX_ARTICLE_CHARS = 7000;

/** Max recent messages replayed into the prompt (10 user + 10 assistant). */
const MAX_PRIOR_MESSAGES = 20;

/** Max current-paragraph characters sent as a localized tutor hint. */
const MAX_PARA_CONTEXT = 500;

/** Default CEFR level used when the user has no profile. */
const DEFAULT_LEVEL = "B1";

type TutorChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type TutorMessageDto = {
  id: string;
  /** Only learner questions and tutor answers are stored. */
  role: "user" | "assistant";
  content: string;
  createdAt: Date;
};

export type AskTutorResult = {
  answer: string;
  fallback: boolean;
  fallbackReason?: AiFallbackReason;
  messages: TutorMessageDto[];
};

/** Returns the full conversation for a user+article, oldest first. */
export async function getTutorMessages(
  userId: string,
  articleId: string,
): Promise<TutorMessageDto[]> {
  const rows = await prisma.tutorMessage.findMany({
    where: { userId, articleId },
    select: { id: true, role: true, content: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  return rows.map((row) => ({ ...row, role: row.role === "user" ? "user" : "assistant" }));
}

async function fallbackResult(
  userId: string,
  articleId: string,
  answer: string,
  fallbackReason: AiFallbackReason,
): Promise<AskTutorResult> {
  return {
    answer,
    fallback: true,
    fallbackReason,
    messages: await getTutorMessages(userId, articleId),
  };
}

function buildArticleText(content: string): string {
  const plainText = articleHtmlToReaderText(content);
  if (plainText.length <= MAX_ARTICLE_CHARS) return plainText;

  return (
    plainText.slice(0, MAX_ARTICLE_CHARS) +
    "\n\n[Excerpt — the article continues beyond this point.]"
  );
}

function buildContextualQuestion(
  question: string,
  paragraphContext?: string,
): string {
  const trimmedContext = paragraphContext?.trim();
  if (!trimmedContext) return question;

  return `${question}\n\n[Current paragraph the user is reading: "${trimmedContext.slice(
    0,
    MAX_PARA_CONTEXT,
  )}"]`;
}

function buildChatMessages(
  systemMessage: TutorChatMessage,
  priorMessages: Array<{ role: string; content: string }>,
  userMessage: TutorChatMessage,
): TutorChatMessage[] {
  return [
    systemMessage,
    ...priorMessages.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    })),
    userMessage,
  ];
}

/**
 * Sends a question to the AI tutor, grounded in the article text.
 *
 * Returns null if the article doesn't exist (caller should 404).
 * On AI success: persists both messages, returns `{answer, fallback:false}`.
 * On AI unconfigured or failure: returns `{answer: <friendly text>, fallback:true}`
 * without persisting anything.
 *
 * @param paragraphContext — (#377) optional current reading paragraph. When
 *   provided, it is appended to the user message so the tutor can give a more
 *   localised answer. Privacy rule: ONLY the paragraph of the article the user
 *   is currently viewing is sent — never personal data or other article text.
 */
export async function askTutor(
  userId: string,
  articleId: string,
  question: string,
  context: ArticleAccessContext | null = SYSTEM_ARTICLE_CONTEXT,
  paragraphContext?: string,
): Promise<AskTutorResult | null> {
  // Load article and user profile in parallel.
  const [article, profile] = await Promise.all([
    isArticleOperator(context)
      ? prisma.article.findUnique({
          where: { id: articleId },
          select: { title: true, content: true },
        })
      : getAiProcessableArticleById(articleId, context, {
          select: { title: true, content: true },
        }),
    getProfile(userId),
  ]);

  if (!article) {
    return null;
  }

  // Safety: refuse obviously-unsafe questions up front (RW-024). Cheap heuristic
  // check; benign learning questions are unaffected. Persist nothing.
  if (moderateText(question).flagged) {
    await recordAiFallback({
      feature: "tutor",
      articleId,
      promptVersion: activePromptVersion("tutor"),
      reason: "content_filter",
    });
    return fallbackResult(userId, articleId, MODERATION_FALLBACK_MESSAGE, "content_filter");
  }

  // Fetch recent prior turns (most recent first, then reverse to chronological).
  const rawPrior = await prisma.tutorMessage.findMany({
    where: { userId, articleId },
    select: { role: true, content: true },
    orderBy: { createdAt: "desc" },
    take: MAX_PRIOR_MESSAGES,
  });
  const priorMessages = rawPrior.reverse();

  const englishLevel = profile?.englishLevel ?? DEFAULT_LEVEL;

  // Graceful fallback when AI is not configured.
  if (!isAiConfigured()) {
    await recordAiFallback({
      feature: "tutor",
      articleId,
      promptVersion: activePromptVersion("tutor"),
      reason: "provider_unconfigured",
      status: "unconfigured",
    });
    return fallbackResult(
      userId,
      articleId,
      t("ai.tutor.unavailable"),
      "provider_unconfigured",
    );
  }

  // Build grounding context from article plain text, capped for token safety.
  const articleText = buildArticleText(article.content);

  // The active prompt template renders the article-grounded system message and
  // the final user question; prior conversation turns are spliced between them.
  // #377: when a paragraph context is available, append it as a soft hint so
  // the tutor can give a more localised answer.  Only the current paragraph of
  // the article the user is reading is included — no other personal data.
  const contextualQuestion = buildContextualQuestion(question, paragraphContext);

  const [systemMessage, userMessage] = renderPrompt("tutor", {
    level: englishLevel,
    title: article.title,
    articleText,
    question: contextualQuestion,
  });

  // #810 — append a bounded, privacy-safe coach-memory summary so the Tutor can
  // reference broad learning patterns. ONLY the pre-formatted aggregate string
  // is ever sent — the raw LearnerCoachMemory rows are never exposed or logged.
  // Best-effort: a failure here must never break the tutor reply.
  const coachContext =
    (await bestEffortMastery("coach_memory.tutor_context", () =>
      buildTutorContext(userId),
    )) ?? "";
  const groundedSystemMessage = coachContext
    ? { ...systemMessage, content: `${systemMessage.content}\n\n${coachContext}` }
    : systemMessage;

  const chatMessages = buildChatMessages(
    groundedSystemMessage,
    priorMessages,
    userMessage,
  );

  const completion = await chatComplete(chatMessages, {
    maxOutputTokens: promptModelParams("tutor").maxOutputTokens,
    feature: "tutor",
    promptVersion: activePromptVersion("tutor"),
    articleId,
  });

  if (!completion) {
    // AI configured but request failed — graceful fallback, persist nothing.
    return fallbackResult(userId, articleId, t("ai.tutor.unavailable"), "provider_error");
  }

  // Safety: never show/persist an unsafe model answer (RW-024). Degrade to a
  // safe fallback and persist nothing.
  if (moderateText(completion).flagged) {
    await recordAiFallback({
      feature: "tutor",
      articleId,
      promptVersion: activePromptVersion("tutor"),
      reason: "content_filter",
    });
    return fallbackResult(userId, articleId, MODERATION_FALLBACK_MESSAGE, "content_filter");
  }

  // Persist user question then assistant answer atomically.
  await prisma.$transaction([
    prisma.tutorMessage.create({
      data: { userId, articleId, role: "user", content: question },
    }),
    prisma.tutorMessage.create({
      data: { userId, articleId, role: "assistant", content: completion },
    }),
  ]);

  return {
    answer: completion,
    fallback: false,
    messages: await getTutorMessages(userId, articleId),
  };
}

/** Deletes the entire conversation for a user+article ("clear chat"). */
export async function clearTutor(userId: string, articleId: string): Promise<void> {
  await prisma.tutorMessage.deleteMany({ where: { userId, articleId } });
}
