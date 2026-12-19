/**
 * React Query hooks over the `/api/v1` contract. Query keys are centralised
 * here so mutations can invalidate exactly what they change.
 */
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import {
  endpoints,
  type ArticleProgress,
  type ArticleSummary,
  type EndpointOutput,
  type FlashcardGrade,
  type Level,
  type ReadingLevelKey,
} from "@readwise/contracts";
import { useApi } from "@/auth/AuthProvider";
import { deviceTimezone, localDate } from "@/lib/local-date";
import { markLearningChanged } from "./refresh";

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

/**
 * How long fetched data counts as fresh (the query client default). Mutations
 * invalidate or update exactly what they change, so data the learner changes is
 * never stale for this long; it bounds how late server-side changes (a new
 * assignment, new feed articles) appear without a pull to refresh.
 */
export const DEFAULT_STALE_MS = 5 * 60_000;
/** Article text rarely changes once published; its progress is kept current locally. */
export const ARTICLE_STALE_MS = 30 * 60_000;

type ArticleText = EndpointOutput<typeof endpoints.getArticle>;
type Stats = EndpointOutput<typeof endpoints.getStats>;
type SavedWordPage = EndpointOutput<typeof endpoints.listWords>;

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

/**
 * Feed pages after the first are the largest the contract allows: scrolling then
 * fetches (and wakes the radio) less than half as often. The first page keeps
 * the server's default size so the library appears quickly.
 */
const FEED_NEXT_PAGE_LIMIT = 24;

export function useFeed(level: Level | null, enabled = true) {
  const api = useApi();
  return useInfiniteQuery({
    enabled,
    queryKey: queryKeys.feed(level),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.call(endpoints.getFeed, {
        query: { cursor: pageParam, limit: pageParam ? FEED_NEXT_PAGE_LIMIT : undefined, level: level ?? undefined },
      }),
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

export function useBookmarks(enabled = true) {
  const api = useApi();
  return useInfiniteQuery({
    enabled,
    queryKey: queryKeys.bookmarks,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.call(endpoints.listBookmarks, { query: { cursor: pageParam } }),
    getNextPageParam: nextPage,
  });
}

/**
 * Articles the learner started but has not finished, most recent first.
 * Progress saves mark it stale; screens refetch it when they regain focus.
 */
export function useInProgress(enabled = true) {
  const api = useApi();
  return useQuery({ enabled, queryKey: queryKeys.inProgress, queryFn: () => api.call(endpoints.listInProgress, { query: {} }) });
}

/** The article at a reading level; null asks for the caller's default (an assignment's level, else the original). */
export function useArticle(id: string, level: ReadingLevelKey | null = null) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.articleText(id, level),
    queryFn: () => api.call(endpoints.getArticle, { params: { id }, query: level ? { level } : {} }),
    // Switching levels keeps the current text on screen until the new level arrives.
    placeholderData: keepPreviousData,
    // The full HTML is the largest download in the app: reopening an article or
    // returning to the app reuses it. Saves keep its progress and bookmark current.
    // Kept as long as it stays fresh; the default drops it five minutes after the
    // reader closes, so reopening the article later downloaded it again.
    staleTime: ARTICLE_STALE_MS,
    gcTime: ARTICLE_STALE_MS,
  });
}

export function useWords(filter: "all" | "due" | "new", q: string, enabled = true) {
  const api = useApi();
  return useInfiniteQuery({
    enabled,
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

/** Lists whose cards show an article's progress, patched in place after a save. */
const CARD_LISTS: readonly QueryKey[] = [["feed"], ["articles"], queryKeys.bookmarks, queryKeys.lists, queryKeys.inProgress, queryKeys.today];
/** What finishing an article changes beyond its cards: the streak, assignments, series, and the in-progress list it leaves. */
const COMPLETION_SHOWN_IN = [queryKeys.today, queryKeys.inProgress, queryKeys.stats, queryKeys.assignments, queryKeys.series];

/** `value` with the progress of every card for `articleId` replaced (unchanged parts keep their identity). */
function withCardProgress(value: unknown, articleId: string, progress: ArticleProgress): unknown {
  if (Array.isArray(value)) {
    const next = value.map((item) => withCardProgress(item, articleId, progress));
    return next.some((item, index) => item !== value[index]) ? next : value;
  }
  if (value === null || typeof value !== "object") return value;
  const object = value as Record<string, unknown>;
  if (object.id === articleId && "progress" in object && "title" in object) return { ...object, progress };
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(object)) {
    next[key] = withCardProgress(child, articleId, progress);
    if (next[key] !== child) changed = true;
  }
  return changed ? next : value;
}

/** Whether the cached in-progress list already shows the article (a first save adds it). */
function inProgressHolds(queryClient: QueryClient, articleId: string): boolean {
  return withCardProgress(queryClient.getQueryData(queryKeys.inProgress), articleId, { percent: 0, completed: false }) !==
    queryClient.getQueryData(queryKeys.inProgress);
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
      const newlyInProgress = !progress.completed && !inProgressHolds(queryClient, articleId);
      // The cards everywhere show the new position at once, without refetching those lists
      // (a paged feed would be downloaded again page by page).
      // A patch is not a fetch: each list keeps its fetch time, so what it cannot show still refreshes.
      for (const queryKey of CARD_LISTS) {
        for (const query of queryClient.getQueryCache().findAll({ queryKey })) {
          queryClient.setQueryData(query.queryKey, (data: unknown) => withCardProgress(data, articleId, progress), {
            updatedAt: query.state.dataUpdatedAt,
          });
        }
      }
      // Keep the cached text's position current, so reopening the article starts where the learner left off.
      queryClient.setQueriesData<ArticleText>({ queryKey: [...queryKeys.article(articleId), "text"] }, (article) =>
        article ? { ...article, progress } : article,
      );
      // What the cards cannot show refreshes when its tab is next shown (see
      // ./refresh.ts): Today's plan, a newly started or finished article's place
      // in the in-progress list, and on finishing the streak, assignments, and series.
      markLearningChanged(
        progress.completed ? COMPLETION_SHOWN_IN : newlyInProgress ? [queryKeys.today, queryKeys.inProgress] : [queryKeys.today],
      );
      // Except the first article finished today: it cancels today's reading reminder now.
      if (progress.completed && queryClient.getQueryData<Stats>(queryKeys.stats)?.todayProgress === 0) {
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
    onSuccess: (_result, bookmarked) => {
      // Only the flag changed: update the cached text instead of downloading it again.
      queryClient.setQueriesData<ArticleText>({ queryKey: [...queryKeys.article(articleId), "text"] }, (article) =>
        article ? { ...article, bookmarked } : article,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.bookmarks });
      // Saving puts the article in the default list: the lists sheet refreshes when next opened.
      void queryClient.invalidateQueries({ queryKey: queryKeys.articleLists(articleId), refetchType: "none" });
    },
  });
}

export function useLookupWord() {
  const api = useApi();
  return useMutation({ mutationFn: (word: string) => api.call(endpoints.lookupWord, { body: { word } }) });
}

/** Every article's key words show which words are saved: they refresh when next shown. */
function invalidateKeyWords(queryClient: QueryClient) {
  void queryClient.invalidateQueries({
    predicate: ({ queryKey }) => queryKey[0] === "article" && queryKey[2] === "vocabulary",
    refetchType: "none",
  });
}

export function useSaveWord() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { word: string; explanation?: string; example?: string; contextSentence?: string; articleId?: string }) =>
      api.call(endpoints.saveWord, { body: input }),
    onSuccess: () => {
      // Saved from the reader: the word list and flashcards refresh when their tabs are shown.
      void queryClient.invalidateQueries({ queryKey: ["words"], refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: queryKeys.flashcards, refetchType: "none" });
      invalidateKeyWords(queryClient);
    },
  });
}

export function useUnsaveWord() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (word: string) => api.call(endpoints.unsaveWord, { body: { word } }),
    onSuccess: (_result, word) => {
      // Take it out of every cached list (each filter and search) instead of refetching them.
      const removed = word.toLowerCase();
      queryClient.setQueriesData<InfiniteData<SavedWordPage>>({ queryKey: ["words"] }, (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((page) => {
                const items = page.items.filter((item) => item.word.toLowerCase() !== removed);
                return items.length === page.items.length ? page : { ...page, items, total: page.total - 1 };
              }),
            }
          : data,
      );
      // Its flashcard goes too: the Study tab refreshes when it is next shown.
      void queryClient.invalidateQueries({ queryKey: queryKeys.flashcards, refetchType: "none" });
      invalidateKeyWords(queryClient);
    },
  });
}

export function useGradeFlashcard() {
  const api = useApi();
  return useMutation({
    mutationFn: ({ id, grade }: { id: string; grade: FlashcardGrade }) =>
      api.call(endpoints.gradeFlashcard, { params: { id }, body: { grade } }),
    // Today's review step and the streak refresh when they are next shown, not after every card.
    onSuccess: () => markLearningChanged([queryKeys.today, queryKeys.stats]),
  });
}
