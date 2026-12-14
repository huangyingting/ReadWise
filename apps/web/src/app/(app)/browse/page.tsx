import { requireSession } from "@/lib/auth/session";
import { nextCursor } from "@/lib/api/cursor";
import {
  BROWSE_PAGE_SIZE,
  listCategoryPage,
  toListingArticle,
  type ListingArticle,
} from "@/lib/article-library";
import { listScoredPicksPage } from "@/lib/recommendations";
import { getProgressSummaries } from "@/lib/engagement";
import { ENGLISH_LEVELS } from "@/lib/profile/option-registries";
import { getProfile } from "@/lib/profile/repository";
import { parseTopics } from "@/lib/profile/schema";
import { isValidCategorySlug, CATEGORIES } from "@/lib/taxonomy/categories";
import { isDifficultyLevel } from "@/lib/leveling/cefr-primitives";
import { getBookmarkedArticleIds } from "@/lib/article-library";
import CategoryBrowser from "@/components/library/CategoryBrowser";
import { PageHeader, PageShell } from "@/components/ui";
import { normalizeBrowseQuery } from "@/lib/search/browse-query";
import { parseBrowseFacets, type BrowseFacets } from "@/lib/search/browse-facets";

type BrowseSearchParams = {
  view?: string;
  category?: string;
  level?: string;
  q?: string;
  maturity?: string;
  skill?: string;
};
type EnglishLevel = (typeof ENGLISH_LEVELS)[number];
type BrowseArticlePage = {
  listingArticles: ListingArticle[];
  hasMore: boolean;
};

function getActiveCategory(isPicks: boolean, category?: string): string | null {
  if (isPicks || !category || category === "all") {
    return null;
  }

  return isValidCategorySlug(category) ? category : null;
}

function getUrlLevel(levelParam?: string): EnglishLevel | null {
  return levelParam && (ENGLISH_LEVELS as readonly string[]).includes(levelParam)
    ? (levelParam as EnglishLevel)
    : null;
}

async function loadBrowseArticles({
  activeCategory,
  isPicks,
  urlLevel,
  query,
  facets,
  userId,
}: {
  activeCategory: string | null;
  isPicks: boolean;
  urlLevel: EnglishLevel | null;
  query: string | null;
  facets: BrowseFacets;
  userId: string;
}): Promise<BrowseArticlePage> {
  if (isPicks) {
    const profile = await getProfile(userId);
    // URL level overrides profile level when specified.
    const profileLevel = isDifficultyLevel(profile?.englishLevel)
      ? profile.englishLevel
      : null;
    const maxLevel = urlLevel ?? profileLevel;
    const topics = parseTopics(profile?.topics);
    const picks = await listScoredPicksPage(userId, {
      maxLevel,
      topics,
      query,
      limit: BROWSE_PAGE_SIZE,
      ...facets,
    });
    return {
      listingArticles: picks.articles,
      hasMore: picks.hasMore,
    };
  }

  const page = await listCategoryPage(activeCategory, {
    limit: BROWSE_PAGE_SIZE,
    maxLevel: urlLevel,
    query,
    ...facets,
  });
  return {
    listingArticles: page.articles.map(toListingArticle),
    hasMore: page.hasMore,
  };
}

function getBrowseHeading(isPicks: boolean, activeCategory: string | null) {
  if (isPicks) {
    return "Picks for you";
  }

  if (activeCategory) {
    return CATEGORIES.find((c) => c.slug === activeCategory)?.label ?? "Browse";
  }

  return "All categories";
}

export default async function BrowsePage({
  searchParams,
}: {
  searchParams: Promise<BrowseSearchParams>;
}) {
  const session = await requireSession("/browse");
  const { view, category, level: levelParam, q, maturity, skill } = await searchParams;

  const isPicks = view === "picks";
  const activeCategory = getActiveCategory(isPicks, category);
  const activeView = isPicks ? "picks" : (activeCategory ?? "all");

  // URL-level filter — validated against ENGLISH_LEVELS (same set as CEFR levels)
  const urlLevel = getUrlLevel(levelParam);
  const query = normalizeBrowseQuery(q);
  const facets = parseBrowseFacets({ maturity, skill });

  const { listingArticles, hasMore } = await loadBrowseArticles({
    activeCategory,
    isPicks,
    urlLevel,
    query,
    facets,
    userId: session.user.id,
  });

  const articleIds = listingArticles.map((a) => a.id);
  const [progress, bookmarkedIds] = await Promise.all([
    getProgressSummaries(session.user.id, articleIds),
    getBookmarkedArticleIds(session.user.id, articleIds),
  ]);

  const heading = getBrowseHeading(isPicks, activeCategory);

  return (
    <PageShell variant="listing">
      <PageHeader
        title="Browse"
        description={
          isPicks
            ? "Articles picked to match your topics and English level."
            : "Browse cleaned news articles by category."
        }
      />

      <CategoryBrowser
        key={`${activeView}:${urlLevel ?? ""}:${query ?? ""}:${facets.maturityBand ?? ""}:${facets.skill ?? ""}`}
        activeView={activeView}
        initialArticles={listingArticles}
        initialProgress={progress}
        initialCursor={nextCursor(hasMore, listingArticles.length)}
        heading={heading}
        initialSavedIds={[...bookmarkedIds]}
        initialLevel={urlLevel}
        initialQuery={query}
        initialMaturity={facets.maturityBand}
        initialSkill={facets.skill}
      />
    </PageShell>
  );
}
