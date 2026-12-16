/** Hooks for reading lists, curated series, and highlights. */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { endpoints, type EndpointOutput, type ReadingLevelKey } from "@readwise/contracts";
import type { HighlightAnchor } from "@/reader/reader-messages";
import type { HighlightColor } from "@/ui/theme";
import { useApi } from "@/auth/AuthProvider";
import { ARTICLE_STALE_MS, queryKeys } from "./queries";

type ArticleListMembership = EndpointOutput<typeof endpoints.getArticleListMembership>;
type ArticleText = EndpointOutput<typeof endpoints.getArticle>;

export function useReadingLists(enabled = true) {
  const api = useApi();
  return useQuery({ enabled, queryKey: queryKeys.lists, queryFn: () => api.call(endpoints.listReadingLists, {}) });
}

export function useReadingList(id: string) {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.list(id), queryFn: () => api.call(endpoints.getReadingList, { params: { id } }) });
}

export function useCreateList() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.call(endpoints.createReadingList, { body: { name } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.lists }),
  });
}

export function useDeleteList() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call(endpoints.deleteReadingList, { params: { id } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.lists }),
  });
}

/** Which of the caller's lists contain the article. */
export function useArticleLists(articleId: string) {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.articleLists(articleId),
    queryFn: () => api.call(endpoints.getArticleListMembership, { params: { id: articleId } }),
    // Changes only through this sheet and the reader's bookmark, which keep it current.
    staleTime: ARTICLE_STALE_MS,
    gcTime: ARTICLE_STALE_MS,
  });
}

export function useToggleListItem(articleId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ listId, member }: { listId: string; member: boolean }) =>
      member
        ? api.call(endpoints.addListItem, { params: { id: listId, articleId } })
        : api.call(endpoints.removeListItem, { params: { id: listId, articleId } }),
    onSuccess: (_result, { listId, member }) => {
      // Apply the change to the cached membership, and set the article's
      // "saved" flag (in any list) from it, rather than invalidating everything
      // cached for the article: that re-downloaded the open article's text and
      // marked its generated key words and quiz for regeneration.
      const membership = queryClient.setQueryData<ArticleListMembership>(queryKeys.articleLists(articleId), (current) =>
        current ? { lists: current.lists.map((list) => (list.id === listId ? { ...list, hasArticle: member } : list)) } : current,
      );
      if (membership) {
        const bookmarked = membership.lists.some((list) => list.hasArticle);
        queryClient.setQueriesData<ArticleText>({ queryKey: [...queryKeys.article(articleId), "text"] }, (article) =>
          article ? { ...article, bookmarked } : article,
        );
      } else {
        void queryClient.invalidateQueries({ queryKey: queryKeys.articleLists(articleId) });
        void queryClient.invalidateQueries({ queryKey: [...queryKeys.article(articleId), "text"] });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.lists });
      void queryClient.invalidateQueries({ queryKey: queryKeys.list(listId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bookmarks });
    },
  });
}

export function useSeries(enabled = true) {
  const api = useApi();
  return useQuery({ enabled, queryKey: queryKeys.series, queryFn: () => api.call(endpoints.listSeries, {}) });
}

export function useSetEnrollment() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enrolled }: { id: string; enrolled: boolean }) =>
      enrolled
        ? api.call(endpoints.enrollInSeries, { params: { id } })
        : api.call(endpoints.leaveSeries, { params: { id } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.series }),
  });
}

export function useHighlights(enabled = true) {
  const api = useApi();
  return useInfiniteQuery({
    enabled,
    queryKey: queryKeys.highlights,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.call(endpoints.listHighlights, { query: { cursor: pageParam } }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

/** The caller's highlights on one reading level of the article (highlights never cross levels). */
export function useArticleHighlights(articleId: string, level: ReadingLevelKey = "original") {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.articleHighlights(articleId, level),
    queryFn: () => api.call(endpoints.listArticleHighlights, { params: { id: articleId }, query: { level } }),
    // Kept with the article text, so reopening an article makes no request at
    // all; highlight changes made here invalidate it.
    staleTime: ARTICLE_STALE_MS,
    gcTime: ARTICLE_STALE_MS,
  });
}

export function useCreateHighlight(articleId: string, level: ReadingLevelKey) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: HighlightAnchor & { color: HighlightColor }) =>
      api.call(endpoints.createArticleHighlight, { params: { id: articleId }, query: { level }, body: input }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.highlights }),
  });
}

/** Changes a highlight's note or colour; `baseUpdatedAt` lets the server merge concurrent note edits. */
export function useUpdateHighlight() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; note?: string | null; color?: HighlightColor; baseUpdatedAt?: string }) =>
      api.call(endpoints.updateHighlight, { params: { id }, body }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.highlights }),
  });
}

export function useDeleteHighlight() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call(endpoints.deleteHighlight, { params: { id } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.highlights }),
  });
}

/** Turns a highlight into a flashcard; `created` is false when the passage already had one. */
export function useAddHighlightToFlashcards() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call(endpoints.createHighlightReviewCard, { params: { id } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["words"] }),
  });
}

/** Saves the optional Today reflection as the note of one of the learner's highlights. */
export function useSaveReflection() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ highlightId, sentence }: { highlightId: string; sentence: string }) =>
      api.call(endpoints.recordTodayReflection, { body: { highlightId, sentence } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.highlights }),
  });
}
