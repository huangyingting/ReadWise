/**
 * DashboardContinueReadingRail — horizontal rail of in-progress articles with
 * SSR progress + bookmark sync (REF-059).
 */
import ArticleCardView from "@/components/library/ArticleCardView";
import ListingProgressSync from "@/components/library/ListingProgressSync";
import ListingBookmarkSync from "@/components/library/ListingBookmarkSync";
import RailScroller from "@/components/library/RailScroller";
import type { InProgressEntry } from "@/lib/engagement";

interface DashboardContinueReadingRailProps {
  inProgressEntries: InProgressEntry[];
  bookmarkedIds: Set<string>;
  railIds: string[];
}

function ContinueReadingHeader({ count }: { count: number }) {
  return (
    <div className="flex items-center justify-between mb-[var(--space-4)]">
      <h2 className="font-[family-name:var(--font-display)] font-semibold text-[length:var(--type-section-title)] text-text m-0">
        Continue reading
      </h2>
      <span className="text-text-muted text-[length:var(--text-sm)]">
        {count} in progress
      </span>
    </div>
  );
}

function ContinueReadingCards({
  entries,
  bookmarkedIds,
}: {
  entries: InProgressEntry[];
  bookmarkedIds: Set<string>;
}) {
  return (
    <>
      {entries.map((entry) => (
        <ArticleCardView
          key={entry.article.id}
          article={entry.article}
          progress={entry.progress}
          variant="rail"
          saved={bookmarkedIds.has(entry.article.id)}
        />
      ))}
    </>
  );
}

export function DashboardContinueReadingRail({
  inProgressEntries,
  bookmarkedIds,
  railIds,
}: DashboardContinueReadingRailProps) {
  if (inProgressEntries.length === 0) return null;

  return (
    <section className="mt-[var(--section-gap)]" aria-label="Continue reading">
      <ContinueReadingHeader count={inProgressEntries.length} />
      <RailScroller>
        <ContinueReadingCards
          entries={inProgressEntries}
          bookmarkedIds={bookmarkedIds}
        />
      </RailScroller>
      {/* Rail sync — rail ids are disjoint from feed ids (in-progress vs unread) */}
      <ListingProgressSync articleIds={railIds} />
      <ListingBookmarkSync articleIds={railIds} />
    </section>
  );
}
