/** Hooks for reading lists, curated series, and highlights. */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { endpoints, type ArticleHighlight, type EndpointOutput, type Highlight, type ReadingLevelKey } from "@readwise/contracts";
import type { HighlightAnchor } from "@/reader/reader-messages";
import type { HighlightColor } from "@/ui/theme";
import { useApi } from "@/auth/AuthProvider";
import { ARTICLE_STALE_MS, queryKeys } from "./queries";

type ArticleListMembership = EndpointOutput<typeof endpoints.getArticleListMembership>;
/** An article's list membership: `queryKeys.articleLists`. */
const isMembershipKey = ({ queryKey }: { queryKey: readonly unknown[] }) => queryKey[0] === "article" && queryKey[2] === "lists";
type ArticleHighlightList = EndpointOutput<typeof endpoints.listArticleHighlights>;
type HighlightPage = EndpointOutput<typeof endpoints.listHighlights>;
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
    onSuccess: ({ list }) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.lists });
      // A new list holds no article yet: add it to every cached membership, so a
      // lists sheet shows it (and can check it) without refetching.
      queryClient.setQueriesData<ArticleListMembership>(
        { predicate: isMembershipKey },
        (membership) => (membership ? { lists: [...membership.lists, { ...list, hasArticle: false }] } : membership),
      );
    },
  });
}

export function useDeleteList() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call(endpoints.deleteReadingList, { params: { id } }),
    onSuccess: (_result, id) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.lists });
      // Take the list out of every cached membership; an article it alone held is no longer saved.
      for (const [queryKey, membership] of queryClient.getQueriesData<ArticleListMembership>({ predicate: isMembershipKey })) {
        if (!membership?.lists.some((list) => list.id === id)) continue;
        const lists = membership.lists.filter((list) => list.id !== id);
        queryClient.setQueryData<ArticleListMembership>(queryKey, { lists });
        const articleId = String(queryKey[1]);
        const bookmarked = lists.some((list) => list.hasArticle);
        queryClient.setQueriesData<ArticleText>({ queryKey: [...queryKeys.article(articleId), "text"] }, (article) =>
          article ? { ...article, bookmarked } : article,
        );
      }
    },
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
      const cached = queryClient.getQueryData<ArticleListMembership>(queryKeys.articleLists(articleId));
      const membership = cached?.lists.some((list) => list.id === listId)
        ? queryClient.setQueryData<ArticleListMembership>(queryKeys.articleLists(articleId), {
            lists: cached.lists.map((list) => (list.id === listId ? { ...list, hasArticle: member } : list)),
          })
        : undefined;
      if (membership) {
        const bookmarked = membership.lists.some((list) => list.hasArticle);
        queryClient.setQueriesData<ArticleText>({ queryKey: [...queryKeys.article(articleId), "text"] }, (article) =>
          article ? { ...article, bookmarked } : article,
        );
      } else {
        // A list the cache does not know: refetch the membership. Adding the
        // article to any list saves it; removing needs the server's answer.
        void queryClient.invalidateQueries({ queryKey: queryKeys.articleLists(articleId) });
        if (member) {
          queryClient.setQueriesData<ArticleText>({ queryKey: [...queryKeys.article(articleId), "text"] }, (article) =>
            article ? { ...article, bookmarked: true } : article,
          );
        } else {
          void queryClient.invalidateQueries({ queryKey: [...queryKeys.article(articleId), "text"] });
        }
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
    onSuccess: ({ highlight }) => {
      // Made on the text on screen, so its anchor is valid: add it instead of refetching the list.
      const updated = queryClient.setQueryData<ArticleHighlightList>(queryKeys.articleHighlights(articleId, level), (list) =>
        list ? { highlights: [...list.highlights, { ...highlight, stale: false, anchorStatus: "valid" }] } : list,
      );
      if (!updated) void queryClient.invalidateQueries({ queryKey: queryKeys.articleHighlights(articleId, level) });
      // The Words tab's list refreshes when it is next shown.
      void queryClient.invalidateQueries({ queryKey: queryKeys.highlights, exact: true, refetchType: "none" });
    },
  });
}

/**
 * Applies a change to one highlight in every cached list that holds it (the
 * articles' lists and the Words tab's pages): `change` returns the updated
 * fields, or null to remove it.
 */
function patchCachedHighlight(queryClient: QueryClient, id: string, change: Partial<Highlight & ArticleHighlight> | null) {
  queryClient.setQueriesData<ArticleHighlightList>({ queryKey: ["highlights", "article"] }, (list) =>
    list
      ? {
          highlights: change
            ? list.highlights.map((highlight) => (highlight.id === id ? { ...highlight, ...change } : highlight))
            : list.highlights.filter((highlight) => highlight.id !== id),
        }
      : list,
  );
  queryClient.setQueryData<InfiniteData<HighlightPage>>(queryKeys.highlights, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => {
            const held = page.items.some((item) => item.id === id);
            if (!held) return page;
            return change
              ? { ...page, items: page.items.map((item) => (item.id === id ? { ...item, ...("note" in change ? { note: change.note ?? null } : {}), ...("color" in change ? { color: change.color ?? null } : {}) } : item)) }
              : { ...page, items: page.items.filter((item) => item.id !== id), total: page.total - 1 };
          }),
        }
      : data,
  );
}

/** Changes a highlight's note or colour; `baseUpdatedAt` lets the server merge concurrent note edits. */
export function useUpdateHighlight() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; note?: string | null; color?: HighlightColor; baseUpdatedAt?: string }) =>
      api.call(endpoints.updateHighlight, { params: { id }, body }),
    // The response is the merged highlight (a concurrent note edit included), with its new updatedAt.
    onSuccess: ({ highlight }) =>
      patchCachedHighlight(queryClient, highlight.id, { note: highlight.note, color: highlight.color, updatedAt: highlight.updatedAt }),
  });
}

export function useDeleteHighlight() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.call(endpoints.deleteHighlight, { params: { id } }),
    onSuccess: (_result, id) => patchCachedHighlight(queryClient, id, null),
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
