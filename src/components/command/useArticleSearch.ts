"use client";

import { useCallback, useState } from "react";
import { ApiError, endpoints } from "@readwise/contracts";
import type { ListingArticle } from "@/lib/article-library";
import { api } from "@/lib/api-v1/web-client";
import { toListingPage } from "@/lib/api-v1/listing-page";
import { useFilteredFetch } from "@/hooks/useFilteredFetch";

export type SearchStatus = "idle" | "loading" | "done" | "error";

export interface ArticleSearchState {
  status: SearchStatus;
  articles: ListingArticle[];
  /** Cursor for the next page of results, or null when there are no more. */
  nextCursor: string | null;
  error: string | null;
}

const INITIAL_STATE: ArticleSearchState = {
  status: "idle",
  articles: [],
  nextCursor: null,
  error: null,
};

const SEARCH_LIMIT = 7;
const DEBOUNCE_MS = 200;
const MIN_QUERY_LENGTH = 2;

type SearchResponse = { articles: ListingArticle[]; nextCursor: string | null };

function normalizeSearchQuery(query: string): string {
  return query.trim();
}

function isSearchableQuery(query: string): boolean {
  return query.length >= MIN_QUERY_LENGTH;
}

function markLoading(prev: ArticleSearchState): ArticleSearchState {
  return { ...prev, status: "loading" };
}

function formatSearchError(err: unknown, includeStatus: boolean): string {
  if (!(err instanceof ApiError)) return "Couldn't load articles.";
  return includeStatus ? `Search failed (${err.status})` : "Search failed.";
}

async function fetchSearch(query: string, signal: AbortSignal, cursor?: string): Promise<SearchResponse> {
  const page = await api.call(endpoints.searchArticles, { query: { q: query, limit: SEARCH_LIMIT, cursor } }, { signal });
  return { articles: toListingPage(page).articles, nextCursor: page.nextCursor };
}

export function useArticleSearch() {
  const [state, setState] = useState<ArticleSearchState>(INITIAL_STATE);
  // Debounce + abort + stale-response guarding is delegated to useFilteredFetch.
  const { run, cancel } = useFilteredFetch<SearchResponse>(DEBOUNCE_MS);

  const search = useCallback(
    (query: string) => {
      const trimmed = normalizeSearchQuery(query);

      if (!isSearchableQuery(trimmed)) {
        cancel();
        setState(INITIAL_STATE);
        return;
      }

      // Immediately switch to loading so the spinner + skeletons appear.
      // Keep existing articles so refinements don't flash empty.
      setState(markLoading);

      run({
        fetcher: (signal) => fetchSearch(trimmed, signal),
        onResult: (data) =>
          setState({
            status: "done",
            articles: data.articles,
            nextCursor: data.nextCursor,
            error: null,
          }),
        onError: (err) =>
          setState((prev) => ({
            ...prev,
            status: "error",
            error: formatSearchError(err, true),
          })),
      });
    },
    [run, cancel],
  );

  const loadMore = useCallback(
    (query: string, cursor: string) => {
      const trimmed = normalizeSearchQuery(query);
      if (!isSearchableQuery(trimmed)) return;

      setState(markLoading);

      run({
        immediate: true,
        fetcher: (signal) => fetchSearch(trimmed, signal, cursor),
        onResult: (data) =>
          setState((prev) => ({
            ...prev,
            status: "done",
            articles: [...prev.articles, ...data.articles],
            nextCursor: data.nextCursor,
            error: null,
          })),
        onError: (err) =>
          setState((prev) => ({
            ...prev,
            status: "error",
            error: formatSearchError(err, false),
          })),
      });
    },
    [run],
  );

  const reset = useCallback(() => {
    cancel();
    setState(INITIAL_STATE);
  }, [cancel]);

  return { ...state, search, loadMore, reset };
}
