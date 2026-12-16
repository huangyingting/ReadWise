/**
 * Hooks for the reader's tools: comprehension quiz, translation, the AI tutor,
 * and narration. AI-backed responses carry `fallback` when the deterministic
 * fallback answered instead of the model. Also reporting a problem with the
 * article.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { endpoints, type DIFFICULTY_VOTES, type EndpointOutput, type REPORT_REASONS } from "@readwise/contracts";
import { useApi } from "@/auth/AuthProvider";
import { deviceTimezone, localDate } from "@/lib/local-date";
import { ARTICLE_STALE_MS, queryKeys } from "./queries";
import { markLearningChanged } from "./refresh";

type QuizHistory = EndpointOutput<typeof endpoints.getQuizHistory>;

export type ReportReason = (typeof REPORT_REASONS)[number];
export type DifficultyVote = (typeof DIFFICULTY_VOTES)[number];

/**
 * An article's quiz, translations, and narration never change once made: they
 * stay cached as long as its text (the default drops them five minutes after
 * their screen closes, so reopening one asked the server, and its AI, again).
 */
const ARTICLE_TOOL_CACHE = { staleTime: Infinity, gcTime: ARTICLE_STALE_MS } as const;

export function useArticleQuiz(articleId: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.quiz(articleId),
    queryFn: () => api.call(endpoints.getArticleQuiz, { params: { id: articleId } }),
    ...ARTICLE_TOOL_CACHE,
  });
}

export function useQuizHistory(articleId: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.quizHistory(articleId),
    queryFn: () => api.call(endpoints.getQuizHistory, { params: { id: articleId } }),
    // Changes only when the learner submits, which invalidates it.
    staleTime: ARTICLE_STALE_MS,
    gcTime: ARTICLE_STALE_MS,
  });
}

export function useSubmitQuiz(articleId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (answers: { index: number; selectedIndex: number }[]) =>
      api.call(endpoints.submitQuizAttempt, {
        params: { id: articleId },
        body: { answers, timezone: deviceTimezone(), localDate: localDate() },
      }),
    onSuccess: ({ attempt, best }) => {
      // The answer holds the saved attempt: put it first (the history is newest first).
      const updated = queryClient.setQueryData<QuizHistory>(queryKeys.quizHistory(articleId), (history) =>
        history
          ? { attempts: [attempt, ...history.attempts], best, lastScore: attempt.scorePct, attemptCount: history.attemptCount + 1 }
          : history,
      );
      if (!updated) void queryClient.invalidateQueries({ queryKey: queryKeys.quizHistory(articleId) });
      // It completes today's comprehension step and any assignment's quiz: Today refreshes when shown.
      markLearningChanged([queryKeys.today, queryKeys.assignments]);
    },
  });
}

export function useTranslation(articleId: string, lang: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.translation(articleId, lang ?? ""),
    enabled: lang !== null,
    queryFn: () => api.call(endpoints.translateArticle, { params: { id: articleId }, body: { lang: lang ?? "" } }),
    ...ARTICLE_TOOL_CACHE,
  });
}

export function useTutorConversation(articleId: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.tutor(articleId),
    queryFn: () => api.call(endpoints.getTutorConversation, { params: { id: articleId } }),
    // Changes only when the learner asks or clears, which write it into the cache.
    staleTime: ARTICLE_STALE_MS,
    gcTime: ARTICLE_STALE_MS,
  });
}

export function useAskTutor(articleId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (question: string) => api.call(endpoints.askTutor, { params: { id: articleId }, body: { question } }),
    onSuccess: (answer) => queryClient.setQueryData(queryKeys.tutor(articleId), { messages: answer.messages }),
  });
}

export function useClearTutor(articleId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.call(endpoints.clearTutorConversation, { params: { id: articleId } }),
    onSuccess: () => queryClient.setQueryData(queryKeys.tutor(articleId), { messages: [] }),
  });
}

/** Key words for the article with explanations and the caller's saved state. */
export function useArticleVocabulary(articleId: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.vocabulary(articleId),
    queryFn: () => api.call(endpoints.getArticleVocabulary, { params: { id: articleId } }),
    // The words are fixed; their saved marks change when a word is saved or
    // removed, which marks every article's key words stale.
    staleTime: ARTICLE_STALE_MS,
    gcTime: ARTICLE_STALE_MS,
  });
}

/** Prepares (or reuses) narration; `audioUrl` is null when narration is unavailable. */
export function useNarration(articleId: string, enabled: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.narration(articleId),
    enabled,
    queryFn: () => api.call(endpoints.prepareNarration, { params: { id: articleId } }),
    ...ARTICLE_TOOL_CACHE,
  });
}

/** Reports a problem with the article to the admin Reports queue. */
export function useReportArticle(articleId: string) {
  const api = useApi();
  return useMutation({
    mutationFn: ({ reason, note }: { reason: ReportReason; note: string }) =>
      api.call(endpoints.reportContent, {
        body: { articleId, reason, ...(note.trim() ? { note: note.trim() } : {}) },
      }),
  });
}

/** "How was the difficulty?"; also completes Today's comprehension step for today's article. */
export function useVoteDifficulty(articleId: string) {
  const api = useApi();
  return useMutation({
    mutationFn: (vote: DifficultyVote) => api.call(endpoints.voteArticleDifficulty, { params: { id: articleId }, body: { vote } }),
    // It completes today's comprehension step: Today refreshes when it is next shown.
    onSuccess: () => markLearningChanged([queryKeys.today]),
  });
}
