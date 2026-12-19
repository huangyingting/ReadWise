"use client";

import Link from "next/link";
import { Compass, CheckCircle2 } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { endpoints, type Level } from "@readwise/contracts";
import type { ListingArticle } from "@/lib/article-library";
import type { ProgressSummary } from "@/lib/engagement";
import { buttonVariants } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui";
import { api } from "@/lib/api/web-client";
import { toListingPage, type ListingPage } from "@/lib/api/listing-page";
import ArticleListingGrid from "@/components/library/ArticleListingGrid";
import { useLoadMoreList } from "@/hooks/useLoadMoreList";

type ForYouFeedProps = {
  initialArticles: ListingArticle[];
  initialProgress: Record<string, ProgressSummary>;
  /** Cursor for the page after the SSR articles; null when there are no more. */
  initialCursor: string | null;
  /** SSR saved article ids — bookmark overlay initial state. */
  initialSavedIds?: string[];
  /** SSR personalisation reasons keyed by articleId. */
  initialReasons?: Record<string, string>;
  /** Active CEFR level cap — threaded to the feed API so Load more stays filtered. */
  level?: Level | null;
};

const FEED_PAGE_SIZE = 6;

function loadedAnnouncement(count: number): string {
  return `${count} more article${count === 1 ? "" : "s"} loaded`;
}

function EndOfFeedCap() {
  return (
    <p
      role="status"
      className="text-center text-text-muted text-[length:var(--text-sm)] mt-[var(--space-7)]"
    >
      <CheckCircle2
        size={14}
        aria-hidden
        className="inline -mt-px mr-[var(--space-1)] text-text-subtle"
      />
      {"You're all caught up. "}
      <Link href="/browse" className={buttonVariants({ variant: "ghost", size: "sm" })}>
        Browse by topic <span aria-hidden="true">→</span>
      </Link>
    </p>
  );
}

/**
 * M15 "For You" feed client component.
 *
 * Thin wrapper over {@link useLoadMoreList} + {@link ArticleListingGrid} that
 * targets GET /api/v1/feed (personalized ranking) instead of /api/articles
 * (category browse). The shared grid preserves the M4 card DOM contract
 * (data-article-id + js-progress-* + .js-bookmark hooks) verbatim; the only
 * feed-specific additions are the per-card `reason` chip, the screen-reader
 * live region, and the "you're all caught up" end-cap.
 *
 * @see CategoryBrowser for the sibling feed
 */
export default function ForYouFeed({
  initialArticles,
  initialProgress,
  initialCursor,
  initialSavedIds,
  initialReasons,
  level,
}: ForYouFeedProps) {
  const [savedIds] = useState<Set<string>>(() => new Set(initialSavedIds ?? []));
  const [reasons, setReasons] = useState<Record<string, string>>(initialReasons ?? {});
  // live-region text for a11y ("N more articles loaded")
  const [announcement, setAnnouncement] = useState<string>("");

  // The feed pages by opaque cursor; the shared hook's offset is unused.
  const cursorRef = useRef(initialCursor);

  const fetchPage = useCallback(async (): Promise<ListingPage> => {
    const page = await api.call(endpoints.getFeed, {
      query: { cursor: cursorRef.current ?? undefined, limit: FEED_PAGE_SIZE, level: level ?? undefined },
    });
    cursorRef.current = page.nextCursor;
    return toListingPage(page);
  }, [level]);

  const { articles, progress, hasMore, loading, loadError, loadMore } =
    useLoadMoreList({
      initialArticles,
      initialProgress,
      initialHasMore: initialCursor !== null,
      initialOffset: initialArticles.length,
      fetchPage,
      onPageLoaded: useCallback(
        (page: ListingPage, newArticles: ListingArticle[]) => {
          setReasons((prev) => ({ ...prev, ...page.reasons }));
          if (newArticles.length > 0) {
            setAnnouncement(loadedAnnouncement(newArticles.length));
          }
        },
        [],
      ),
    });

  if (articles.length === 0) {
    // Cold-start: no articles — parent handles this via EmptyState before
    // mounting ForYouFeed when topics are empty. This branch handles the case
    // where topics exist but nothing matched (everything read / no level match).
    return (
      <EmptyState
        icon={Compass}
        title="Nothing new for you right now"
        description="You're all caught up on your topics. Explore other categories while we find more."
        action={{ label: "Browse categories", href: "/browse" }}
      />
    );
  }

  return (
    <div>
      <ArticleListingGrid
        articles={articles}
        progress={progress}
        savedIds={savedIds}
        reasons={reasons}
        hasMore={hasMore}
        loading={loading}
        loadError={loadError}
        onLoadMore={() => void loadMore()}
        beforeGrid={
          /* Visually-hidden live region: announces Load more results to screen readers */
          <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {announcement}
          </span>
        }
        endCap={
          /* End-of-feed cap: shown once all pages are loaded */
          <EndOfFeedCap />
        }
      />
    </div>
  );
}
