import type { Metadata } from "next";
import { nextCursor } from "@/lib/api/cursor";
import { requireOnboardedSession } from "@/lib/auth/session";
import {
  listPersonalArticlesPage,
  toListingArticle,
  IMPORTS_PAGE_SIZE,
} from "@/lib/article-library";
import { getProgressSummaries } from "@/lib/engagement";
import { isTodaySessionFeatureEnabled } from "@/lib/runtime-config/feature-flags";
import { PageHeader, PageShell } from "@/components/ui";
import ImportForm from "./ImportForm";
import PersonalImports from "./PersonalImports";
import { importPage } from "@/lib/copy/pages";

export const metadata: Metadata = importPage;

async function loadInitialImports(userId: string) {
  const { articles: personalArticles, hasMore } = await listPersonalArticlesPage(
    userId,
    { offset: 0, limit: IMPORTS_PAGE_SIZE },
  );
  const progressMap =
    personalArticles.length > 0
      ? await getProgressSummaries(
          userId,
          personalArticles.map((a) => a.id),
        )
      : {};

  return { personalArticles, hasMore, progressMap };
}

export default async function ImportPage() {
  const session = await requireOnboardedSession("/import");
  const { personalArticles, hasMore, progressMap } = await loadInitialImports(
    session.user.id,
  );

  return (
    <PageShell variant="narrow">
      <PageHeader
        title="Import Article"
        description="Save any article for private reading. Paste a URL to scrape it, or paste the text directly. Imported articles are only visible to you."
      />

      <ImportForm />

      <PersonalImports
        initialArticles={personalArticles.map(toListingArticle)}
        initialProgress={progressMap}
        initialCursor={nextCursor(hasMore, personalArticles.length)}
        setTodayEnabled={isTodaySessionFeatureEnabled()}
      />
    </PageShell>
  );
}
