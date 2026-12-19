/**
 * DashboardForYouSection — personalised article feed with level filter and
 * cold-start empty state (REF-059).
 */
import { Sparkles, SlidersHorizontal } from "lucide-react";
import { EmptyState } from "@/components/ui";
import ForYouFeed from "@/components/library/ForYouFeed";
import DashboardLevelFilter from "@/components/dashboard/DashboardLevelFilter";
import type { FeedPage } from "@/lib/recommendations/feed";
import type { ProgressSummary } from "@/lib/engagement";
import type { DifficultyLevel } from "@/lib/difficulty";
import { nextCursor } from "@/lib/api/cursor";

interface DashboardForYouSectionProps {
  hasTopics: boolean;
  maxLevel: DifficultyLevel | null;
  feedPage: FeedPage;
  filteredArticles: FeedPage["articles"];
  filteredHasMore: boolean;
  feedProgress: Record<string, ProgressSummary>;
  bookmarkedIds: Set<string>;
  feedIds: string[];
}

function getInitialSavedIds(bookmarkedIds: Set<string>, feedIds: string[]): string[] {
  const visibleFeedIds = new Set(feedIds);
  return [...bookmarkedIds].filter((id) => visibleFeedIds.has(id));
}

export function DashboardForYouSection({
  hasTopics,
  maxLevel,
  feedPage,
  filteredArticles,
  filteredHasMore,
  feedProgress,
  bookmarkedIds,
  feedIds,
}: DashboardForYouSectionProps) {
  const initialSavedIds = getInitialSavedIds(bookmarkedIds, feedIds);

  return (
    <section aria-labelledby="foryou-h" className="mt-[var(--section-gap)]">
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-3)] mb-[var(--space-2)]">
        <h2
          id="foryou-h"
          className="font-[family-name:var(--font-display)] font-semibold text-[length:var(--type-section-title)] text-text m-0"
        >
          For You
        </h2>

        {/* CEFR level filter — US-017 (#68). Client component handles auto-submit. */}
        <DashboardLevelFilter defaultValue={maxLevel ?? null} />
      </div>

      {/* Personalisation cue — calm, informational */}
      <p className="text-text-muted text-[length:var(--text-sm)] mt-0 mb-[var(--space-5)]">
        <SlidersHorizontal size={14} aria-hidden className="inline -mt-px mr-[var(--space-1)] text-text-subtle" />
        Based on your level and topics
      </p>

      {/* Cold-start (a): no topics chosen → send to settings */}
      {!hasTopics ? (
        <EmptyState
          icon={Sparkles}
          title="Pick a few topics to personalize your feed"
          description="Tell us what you like and we'll line up articles at your level."
          action={{ label: "Choose topics", href: "/settings" }}
        />
      ) : (
        /* Topics chosen — hand off to client component (handles empty + load more + sync) */
        <ForYouFeed
          key={maxLevel ?? "all"}
          level={maxLevel}
          initialArticles={filteredArticles}
          initialProgress={feedProgress}
          initialCursor={nextCursor(filteredHasMore, filteredArticles.length)}
          initialSavedIds={initialSavedIds}
          initialReasons={feedPage.reasons}
        />
      )}
    </section>
  );
}
