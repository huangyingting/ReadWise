/**
 * Reader article header (REF-029).
 *
 * Renders the title, byline/source, meta row (CEFR badge, reading-time badge,
 * completed badge, bookmark cluster, offline button), and tag chips for the
 * reader article header. Receives pre-computed display values from the page
 * loader so this component is a pure presentational server component.
 */
import Link from "next/link";
import { Printer } from "lucide-react";
import { TagScope } from "@prisma/client";
import type { Article, ReadingProgress } from "@prisma/client";
import type { TagView } from "@/lib/article-library";
import { type CefrLevel, CefrBadge, Badge } from "@/components/ui/Badge";
import { buttonVariants } from "@/components/ui";
import CitationButton from "@/components/reader/CitationButton";
import { articleCitationSource, formatAllCitations } from "@/lib/reader/citations";
import ReaderBookmarkCluster from "@/components/reader/ReaderBookmarkCluster";
import OfflineDownloadButton from "@/components/reader/OfflineDownloadButton";
import SetTodayArticleButton from "@/components/library/SetTodayArticleButton";
import ReaderMoreActions from "@/components/reader/ReaderMoreActions";

type Props = {
  article: Pick<
    Article,
    "id" | "title" | "author" | "source" | "sourceUrl" | "canonicalUrl" | "publishedAt"
  >;
  difficultyLevel: CefrLevel | null;
  isValidCefrLevel: boolean;
  readingMinutes: number | null;
  progress: ReadingProgress | null;
  isBookmarked: boolean;
  tags: TagView[];
  /** Today Session v1.1 (#805): render the "Set as today's article" affordance. */
  setTodayEnabled?: boolean;
  /** Headline at the shown reading level (#1303); defaults to the article title. */
  displayTitle?: string;
};

function ArticleByline({
  article,
}: {
  article: Pick<Article, "author" | "source" | "sourceUrl">;
}) {
  if (!article.author && !article.source) return null;

  return (
    <p className="reader-byline">
      {article.author ? article.author : null}
      {article.author && article.source ? " · " : null}
      {article.source && article.sourceUrl ? (
        <a href={article.sourceUrl} target="_blank" rel="noopener noreferrer nofollow">
          {article.source}
        </a>
      ) : article.source ? (
        article.source
      ) : null}
    </p>
  );
}

function ReadingLevelBadge({
  difficultyLevel,
  isValidCefrLevel,
}: {
  difficultyLevel: CefrLevel | null;
  isValidCefrLevel: boolean;
}) {
  if (isValidCefrLevel) {
    return (
      <CefrBadge
        level={difficultyLevel as CefrLevel}
        title="Estimated reading level"
      />
    );
  }

  if (difficultyLevel) {
    return (
      <Badge variant="neutral" title="Estimated reading level">
        Level {difficultyLevel}
      </Badge>
    );
  }

  return null;
}

function ArticleMeta({
  article,
  difficultyLevel,
  isValidCefrLevel,
  readingMinutes,
  progress,
  isBookmarked,
  setTodayEnabled,
}: Pick<
  Props,
  | "article"
  | "difficultyLevel"
  | "isValidCefrLevel"
  | "readingMinutes"
  | "progress"
  | "isBookmarked"
  | "setTodayEnabled"
>) {
  return (
    <div className="reader-meta">
      <ReadingLevelBadge
        difficultyLevel={difficultyLevel}
        isValidCefrLevel={isValidCefrLevel}
      />

      {readingMinutes != null ? (
        <Badge variant="neutral">⏱ {readingMinutes} min read</Badge>
      ) : null}

      {progress?.completed ? <Badge variant="success">✓ Completed</Badge> : null}

      {/* M10 bookmark split-pill (segment A toggle + segment B list picker) */}
      <ReaderBookmarkCluster articleId={article.id} initialSaved={isBookmarked} />

      {/* Secondary actions: inline on wider screens, behind "More" on phones
          so the article text starts on the first screen (#1338). */}
      <ReaderMoreActions>
        {/* #117 offline download button */}
        <OfflineDownloadButton articleId={article.id} />

        {/* #1306 — citations (MLA/APA/Chicago) and printable classroom packets. */}
        <CitationButton citations={formatAllCitations(articleCitationSource(article))} />
        <Link
          href={`/reader/${encodeURIComponent(article.id)}/print`}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Printer size={13} aria-hidden />
          Print
        </Link>

        {/* Today Session v1.1 (#805) — set this readable article as today's primary. */}
        {setTodayEnabled ? (
          <SetTodayArticleButton
            articleId={article.id}
            articleTitle={article.title}
          />
        ) : null}
      </ReaderMoreActions>
    </div>
  );
}

function ArticleTags({ tags }: { tags: TagView[] }) {
  if (tags.length === 0) return null;

  return (
    <div className="reader-tags" aria-label="Article tags">
      {tags.map((tag) =>
        tag.scope === TagScope.PUBLIC ? (
          <Link key={tag.id} href={`/tags/${tag.slug}`} className="tag-chip">
            #{tag.name}
          </Link>
        ) : (
          <span key={tag.id} className="tag-chip">
            #{tag.name}
          </span>
        ),
      )}
    </div>
  );
}

export default function ArticleHeader({
  article,
  difficultyLevel,
  isValidCefrLevel,
  readingMinutes,
  progress,
  isBookmarked,
  tags,
  setTodayEnabled = false,
  displayTitle,
}: Props) {
  return (
    <header className="reader-article-header">
      <h1 id="article-title" className="reader-article-title">
        {displayTitle ?? article.title}
      </h1>

      {/* Byline / source */}
      <ArticleByline article={article} />

      {/* Meta row: CEFR badge · reading time · completed · bookmark */}
      <ArticleMeta
        article={article}
        difficultyLevel={difficultyLevel}
        isValidCefrLevel={isValidCefrLevel}
        readingMinutes={readingMinutes}
        progress={progress}
        isBookmarked={isBookmarked}
        setTodayEnabled={setTodayEnabled}
      />

      {/* Tags */}
      <ArticleTags tags={tags} />
    </header>
  );
}
