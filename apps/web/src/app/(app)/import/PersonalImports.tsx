"use client";

import { useCallback, useRef } from "react";
import { endpoints } from "@readwise/contracts";
import type { ListingArticle } from "@/lib/article-library";
import type { ProgressSummary } from "@/lib/engagement";
import ArticleCardView from "@/components/library/ArticleCardView";
import ListingSync from "@/components/library/ListingSync";
import { Button } from "@/components/ui/Button";
import { useLoadMoreList } from "@/hooks/useLoadMoreList";
import { api } from "@/lib/api/web-client";
import { toListingPage, type ListingPage } from "@/lib/api/listing-page";

type PersonalImportsProps = {
  initialArticles: ListingArticle[];
  initialProgress: Record<string, ProgressSummary>;
  /** Cursor for the page after the SSR imports; null when there are no more. */
  initialCursor: string | null;
  /** Today Session v1.1 (#805): enable the "Set as today's article" card overlay. */
  setTodayEnabled?: boolean;
};

type LoadMoreControlsProps = {
  loading: boolean;
  loadError: string | null;
  loadMore: () => void;
};

function LoadMoreControls({
  loading,
  loadError,
  loadMore,
}: LoadMoreControlsProps) {
  return (
    <div className="mt-[var(--space-6)] flex flex-col items-center gap-[var(--space-3)]">
      {loadError ? (
        <p
          role="alert"
          className="text-[length:var(--text-sm)] text-danger-text m-0 text-center"
        >
          {loadError}
        </p>
      ) : null}
      <Button
        variant="secondary"
        size="md"
        loading={loading}
        onClick={() => loadMore()}
      >
        {loadError ? "Retry" : "Load more"}
      </Button>
    </div>
  );
}

/**
 * Client "My Imports" list with offset-based "Load more" pagination so older
 * imports beyond the first page stay reachable. Mirrors the CategoryBrowser
 * load-more pattern: an initial server-rendered page is hydrated here, then
 * subsequent pages are fetched from GET /api/v1/imports and appended.
 */
export default function PersonalImports({
  initialArticles,
  initialProgress,
  initialCursor,
  setTodayEnabled = false,
}: PersonalImportsProps) {
  const cursorRef = useRef(initialCursor);
  const fetchPage = useCallback(async (): Promise<ListingPage> => {
    const page = await api.call(endpoints.listImports, { query: { cursor: cursorRef.current ?? undefined } });
    cursorRef.current = page.nextCursor;
    return toListingPage(page);
  }, []);

  const { articles, progress, hasMore, loading, loadError, loadMore } =
    useLoadMoreList({
      initialArticles,
      initialProgress,
      initialHasMore: initialCursor !== null,
      initialOffset: initialArticles.length,
      fetchPage,
      errorMessage: "Couldn't load more imports — please try again.",
    });

  if (articles.length === 0) return null;

  return (
    <section className="mt-[var(--section-gap)]">
      <h2 className="font-semibold text-[length:var(--text-lg)] text-text mb-[var(--space-4)]">
        My Imports
      </h2>
      <div className="grid gap-[var(--space-4)]">
        {articles.map((article) => (
          <ArticleCardView
            key={article.id}
            article={article}
            progress={progress[article.id]}
            setTodayEnabled={setTodayEnabled}
          />
        ))}
      </div>

      {hasMore ? (
        <LoadMoreControls
          loading={loading}
          loadError={loadError}
          loadMore={loadMore}
        />
      ) : null}

      <ListingSync articleIds={articles.map((a) => a.id)} />
    </section>
  );
}
