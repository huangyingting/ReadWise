/**
 * "Keep reading" section rendered after the article body (REF-029, #110).
 *
 * Shows up to three related articles from tag-based related articles, falling
 * back to same-category articles when no tag matches are found. Renders
 * nothing when there are no articles to show.
 */
import type { Article, ReadingProgress } from "@prisma/client";
import { toListingArticle } from "@/lib/article-library";
import ArticleCardView from "@/components/library/ArticleCardView";
import ListingSync from "@/components/library/ListingSync";

type Props = {
  articles: Article[];
  relatedProgress: Map<string, ReadingProgress>;
  isCompleted: boolean;
  /** True when articles came from tag matches; false when from category fallback. */
  hadRelated: boolean;
};

function relatedDescription(hadRelated: boolean) {
  return hadRelated
    ? "Other articles that share tags with this one."
    : "More articles from the same category.";
}

function cardProgress(progress: ReadingProgress | undefined) {
  return progress
    ? { percent: progress.percent, completed: progress.completed }
    : undefined;
}

export default function KeepReadingSection({
  articles,
  relatedProgress,
  isCompleted,
  hadRelated,
}: Props) {
  if (articles.length === 0) return null;

  return (
    <section className="reader-related" aria-label="Keep reading">
      {isCompleted ? (
        <div className="reader-completion-banner" role="status">
          <span aria-hidden="true">✓</span>
          <span>Article completed! Here&rsquo;s what to read next.</span>
        </div>
      ) : null}
      <h2 className="font-[family-name:var(--font-display)] font-semibold text-[length:var(--type-section-title)] text-text mb-[var(--space-3)] mt-0">
        Keep reading
      </h2>
      <p className="muted" style={{ marginTop: 0 }}>
        {relatedDescription(hadRelated)}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-[var(--space-4)] sm:gap-[var(--space-5)] lg:gap-[var(--space-6)]">
        {articles.map((related) => {
          const rel = relatedProgress.get(related.id);
          return (
            <ArticleCardView
              key={related.id}
              article={toListingArticle(related)}
              progress={cardProgress(rel)}
            />
          );
        })}
      </div>
      <ListingSync articleIds={articles.map((a) => a.id)} />
    </section>
  );
}
