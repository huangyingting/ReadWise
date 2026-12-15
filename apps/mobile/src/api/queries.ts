/**
 * React Query hooks over the `/api/v1` contract. Query keys are centralised
 * here so mutations can invalidate exactly what they change.
 */
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { endpoints, type ArticleSummary, type FlashcardGrade, type Level, type ReadingLevelKey } from "@readwise/contracts";
import { useApi } from "@/auth/AuthProvider";
import { deviceTimezone, localDate } from "@/lib/local-date";

export const queryKeys = {
  me: ["me"] as const,
  today: ["today"] as const,
  stats: ["stats"] as const,
  feed: (level: Level | null) => ["feed", level] as const,
  search: (q: string) => ["articles", q] as const,
  bookmarks: ["bookmarks"] as const,
  inProgress: ["progress", "in-progress"] as const,
  article: (id: string) => ["article", id] as const,
  /** Under `article`, so invalidating that key refreshes every level. */
  articleText: (id: string, level: ReadingLevelKey | null) => ["article", id, "text", level ?? "default"] as const,
  words: (filter: "all" | "due" | "new", q: string) => ["words", filter, q] as const,
  flashcards: ["flashcards"] as const,
  highlights: ["highlights"] as const,
  /** Under `highlights`, so invalidating that key refreshes the reader too. */
  articleHighlights: (articleId: string, level: ReadingLevelKey) => ["highlights", "article", articleId, level] as const,
  lists: ["lists"] as const,
  list: (id: string) => ["lists", id] as const,
  articleLists: (articleId: string) => ["article", articleId, "lists"] as const,
  series: ["series"] as const,
  assignments: ["assignments"] as const,
  quiz: (articleId: string) => ["article", articleId, "quiz"] as const,
  quizHistory: (articleId: string) => ["article", articleId, "quiz-history"] as const,
  translation: (articleId: string, lang: string) => ["article", articleId, "translation", lang] as const,
  tutor: (articleId: string) => ["article", articleId, "tutor"] as const,
  narration: (articleId: string) => ["article", articleId, "narration"] as const,
  vocabulary: (articleId: string) => ["article", articleId, "vocabulary"] as const,
  reminders: ["reminders"] as const,
  placement: (seedLevel: string) => ["placement", seedLevel] as const,
};

const nextPage = (page: { nextCursor: string | null }) => page.nextCursor ?? undefined;

export function useMe() {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.me, queryFn: () => api.call(endpoints.getMe, {}) });
}

export function useToday() {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.today,
    queryFn: () => api.call(endpoints.getToday, { query: { timezone: deviceTimezone() } }),
  });
}

export function useStats() {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.stats, queryFn: () => api.call(endpoints.getStats, {}) });
}

export function useFeed(level: Level | null, enabled = true) {
  const api = useApi();
  return useInfiniteQuery({
    enabled,
    queryKey: queryKeys.feed(level),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.call(endpoints.getFeed, { query: { cursor: pageParam, level: level ?? undefined } }),
    getNextPageParam: nextPage,
  });
}

/** The learner's next unfinished feed article after this one (loaded only when asked for). */
export function useNextArticle(currentId: string, enabled: boolean): ArticleSummary | null {
  const feed = useFeed(null, enabled);
  const items = feed.data?.pages.flatMap((page) => page.items) ?? [];
  return items.find((item) => item.id !== currentId && !item.progress?.completed) ?? null;
}

export function useArticleSearch(q: string) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: queryKeys.search(q),
    enabled: q.length > 0,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.call(endpoints.searchArticles, { query: { q, cursor: pageParam } }),
    getNextPageParam: nextPage,
  });
}

/** Imports an article from a URL into the caller's personal library. */
export function useImportArticle() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (url: string) => api.call(endpoints.importArticle, { body: { url } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["imports"] }),
  });
}

export function useBookmarks() {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: queryKeys.bookmarks,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.call(endpoints.listBookmarks, { query: { cursor: pageParam } }),
    getNextPageParam: nextPage,
  });
}

/**
 * Articles the learner started but has not finished, most recent first.
 * Screens refetch it when they gain focus instead of after every progress save.
 */
export function useInProgress() {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.inProgress, queryFn: () => api.call(endpoints.listInProgress, { query: {} }) });
}

/** The article at a reading level; null asks for the caller's default (an assignment's level, else the original). */
export function useArticle(id: string, level: ReadingLevelKey | null = null) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.articleText(id, level),
    queryFn: () => api.call(endpoints.getArticle, { params: { id }, query: level ? { level } : {} }),
    // Switching levels keeps the current text on screen until the new level arrives.
    placeholderData: keepPreviousData,
  });
}

export function useWords(filter: "all" | "due" | "new", q: string) {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: queryKeys.words(filter, q),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.call(endpoints.listWords, { query: { filter, q: q || undefined, cursor: pageParam } }),
    getNextPageParam: nextPage,
  });
}

export function useFlashcards() {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.flashcards, queryFn: () => api.call(endpoints.getFlashcards, {}) });
}

export function useSaveProgress(articleId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (percent: number) =>
      api.call(endpoints.saveProgress, {
        params: { id: articleId },
        body: { percent, timezone: deviceTimezone(), localDate: localDate() },
      }),
    onSuccess: (progress) => {
      if (progress.completed) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.today });
        void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      }
    },
  });
}

export function useSetBookmark(articleId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (bookmarked: boolean) =>
      bookmarked
        ? api.call(endpoints.bookmarkArticle, { params: { id: articleId } })
        : api.call(endpoints.unbookmarkArticle, { params: { id: articleId } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.article(articleId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bookmarks });
    },
  });
}

export function useLookupWord() {
  const api = useApi();
  return useMutation({ mutationFn: (word: string) => api.call(endpoints.lookupWord, { body: { word } }) });
}

export function useSaveWord() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { word: string; explanation?: string; example?: string; contextSentence?: string; articleId?: string }) =>
      api.call(endpoints.saveWord, { body: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["words"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.flashcards });
    },
  });
}

export function useUnsaveWord() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (word: string) => api.call(endpoints.unsaveWord, { body: { word } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["words"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.flashcards });
    },
  });
}

export function useGradeFlashcard() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, grade }: { id: string; grade: FlashcardGrade }) =>
      api.call(endpoints.gradeFlashcard, { params: { id }, body: { grade } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      void queryClient.invalidateQueries({ queryKey: queryKeys.today });
    },
  });
}
