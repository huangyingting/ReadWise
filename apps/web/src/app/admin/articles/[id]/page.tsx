import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCapability } from "@/lib/auth/session";
import { CAPABILITIES, hasCapability } from "@/lib/access/rbac";
import { statusBadgeVariant } from "@/lib/admin/overview";
import { sanitizeArticleHtml } from "@/lib/content-pipeline";
import {
  articleAccessContext,
  getAdminArticleDetail,
  getArticleTags,
  listContentReviews,
  parseQualityFlags,
  QUALITY_FLAGS,
  readingMinutesFor,
  REVIEW_STATE_LABELS,
  REVIEW_STATES,
  TAKEDOWN_STATE_LABELS,
  TAKEDOWN_STATES,
  type ReviewState,
  type TakedownState,
} from "@/lib/article-library";
import AdminArticleActions from "@/components/admin/AdminArticleActions";
import AdminArticleReview from "@/components/admin/AdminArticleReview";
import AdminArticleTakedown from "@/components/admin/AdminArticleTakedown";
import AdminForceRescrapePanel from "@/components/admin/AdminForceRescrapePanel";
import { scraperForceRescrapeEnabled } from "@/lib/runtime-config/scraper";
import { Card, CardTitle } from "@/components/ui/Card";
import { Badge, CefrBadge, CEFR_LEVELS, type CefrLevel } from "@/components/ui/Badge";
import { Metric, MetricStrip } from "@/components/ui";
import { AdminPageHeader, AdminTableWrap } from "@/components/admin";
import { formatDateTime } from "@/lib/format/display-format";
import { DEFAULT_MATURITY_BAND, isMaturityBand } from "@/lib/article-library/maturity";
import { getArticleWritePrompt } from "@/lib/classroom/writing";
import { listEditableArticleLevels } from "@/lib/article-levels/variants";
import { isAiConfigured } from "@/lib/ai";
import AdminArticleLevels from "@/components/admin/AdminArticleLevels";

type BadgeVariant = "success" | "neutral" | "warning" | "danger";
type AdminArticleDetail = NonNullable<
  Awaited<ReturnType<typeof getAdminArticleDetail>>
>;
type AdminArticle = AdminArticleDetail["article"];
type AdminArticleCounts = AdminArticleDetail["counts"];
type DifficultyFeedback = AdminArticleDetail["difficultyFeedback"];
type ProcessingStep = AdminArticleDetail["processingSteps"][number];
type ContentReview = Awaited<ReturnType<typeof listContentReviews>>[number];

const STEP_STATUS_VARIANTS: Record<string, BadgeVariant> = {
  failed: "danger",
  fallback: "warning",
  generated: "success",
  running: "warning",
};

const REVIEW_STATE_VARIANTS: Partial<Record<ReviewState, BadgeVariant>> = {
  approved: "success",
  rejected: "danger",
};

/** Maps a processing-step status to a Badge variant. */
function stepStatusVariant(status: string): BadgeVariant {
  return STEP_STATUS_VARIANTS[status] ?? "neutral";
}

function reviewStatusVariant(reviewState: ReviewState): BadgeVariant {
  return REVIEW_STATE_VARIANTS[reviewState] ?? "warning";
}

function formatReviewChanges(changes: unknown): string {
  return Object.keys((changes as Record<string, unknown>) ?? {}).join(", ") || "—";
}

function articleReviewState(article: AdminArticle): ReviewState | null {
  if (!article.reviewState || article.reviewState === "unreviewed") return null;
  return article.reviewState as ReviewState;
}

function articleTakedownState(article: AdminArticle): TakedownState | null {
  if (!article.takedownState || article.takedownState === "active") return null;
  return article.takedownState as TakedownState;
}

function derivedContentItems(counts: AdminArticleCounts) {
  return [
    { label: "Translations", value: counts.translations },
    { label: "Vocabulary", value: counts.vocabulary },
    { label: "Quiz questions", value: counts.quizQuestions },
    { label: "Tags", value: counts.tags },
    { label: "Narration", value: counts.speech },
    { label: "Reads tracked", value: counts.readingProgress },
  ];
}

function reviewStateOptions() {
  return REVIEW_STATES.map((state) => ({
    value: state,
    label: REVIEW_STATE_LABELS[state],
  }));
}

function takedownStateOptions() {
  return TAKEDOWN_STATES.map((state) => ({
    value: state,
    label: TAKEDOWN_STATE_LABELS[state],
  }));
}

function ArticleMeta({
  article,
  minutes,
}: {
  article: AdminArticle;
  minutes: number | null;
}) {
  const reviewState = articleReviewState(article);
  const takedownState = articleTakedownState(article);
  const hasKnownDifficulty =
    article.difficulty &&
    (CEFR_LEVELS as readonly string[]).includes(article.difficulty);

  return (
    <div className="article-meta muted">
      <Badge variant={statusBadgeVariant(article.status)}>
        {article.status}
      </Badge>
      {reviewState ? (
        <Badge variant={reviewStatusVariant(reviewState)}>
          {REVIEW_STATE_LABELS[reviewState] ?? article.reviewState}
        </Badge>
      ) : null}
      {takedownState ? (
        <Badge variant="danger">
          {TAKEDOWN_STATE_LABELS[takedownState] ?? article.takedownState}
        </Badge>
      ) : null}
      {hasKnownDifficulty ? (
        <CefrBadge level={article.difficulty as CefrLevel} />
      ) : (
        article.difficulty && (
          <Badge variant="neutral">Level {article.difficulty}</Badge>
        )
      )}
      {article.category && (
        <Badge variant="neutral">{article.category}</Badge>
      )}
      {minutes != null && <span>{minutes} min read</span>}
      {article.author && <span>By {article.author}</span>}
      {article.source && <span>{article.source}</span>}
    </div>
  );
}

function SourceLink({ article }: { article: AdminArticle }) {
  if (!article.sourceUrl) return null;

  return (
    <p className="muted" style={{ margin: 0 }}>
      Source:{" "}
      <a href={article.sourceUrl} target="_blank" rel="noopener noreferrer nofollow">
        {article.sourceUrl}
      </a>
    </p>
  );
}

function DerivedContentCard({
  articleId,
  counts,
}: {
  articleId: string;
  counts: AdminArticleCounts;
}) {
  return (
    <Card>
      <div className="stack">
        <CardTitle level="h3">Derived content</CardTitle>
        <MetricStrip columns={3}>
          {derivedContentItems(counts).map((item) => (
            <Metric key={item.label} label={item.label} value={item.value} />
          ))}
        </MetricStrip>
        <AdminArticleActions articleId={articleId} redirectOnDelete="/admin/articles" />
      </div>
    </Card>
  );
}

/**
 * Operator-only force-rescrape section (#1142). Rendered on the detail page ONLY
 * when the operator holds `sources.manage` AND the `SCRAPER_FORCE_RESCRAPE`
 * kill-switch is on — so there is no dead/unreachable control otherwise. The
 * trigger itself (mandatory reason, dry-run preview, confirmed real run) lives
 * in the `AdminForceRescrapePanel` client island.
 */
function ForceRescrapeCard({ articleId }: { articleId: string }) {
  return (
    <Card>
      <div className="stack">
        <CardTitle level="h3">Force re-scrape (operator)</CardTitle>
        <p className="muted m-0">
          Re-fetch this article from its source and atomically replace the live
          version. Preview first (dry run) to see whether it would activate;
          reader progress and highlights are preserved, and the current version
          is retained on any failure.
        </p>
        <AdminForceRescrapePanel articleId={articleId} />
      </div>
    </Card>
  );
}

function ModerationReviewCard({
  article,
  articleTagNames,
  currentFlags,
  writePrompt,
}: {
  article: AdminArticle;
  articleTagNames: string;
  currentFlags: string[];
  writePrompt: string;
}) {
  return (
    <Card>
      <div className="stack">
        <CardTitle level="h3">Moderation &amp; review</CardTitle>
        <p className="muted" style={{ margin: 0 }}>
          Correct metadata, set the review verdict, and adjust quality flags.
          Every save is recorded in the review history below.
        </p>
        <AdminArticleReview
          articleId={article.id}
          reviewStateOptions={reviewStateOptions()}
          qualityFlagOptions={[...QUALITY_FLAGS]}
          initial={{
            title: article.title,
            excerpt: article.excerpt ?? "",
            category: article.category ?? "",
            difficulty: article.difficulty ?? "",
            maturityBand: isMaturityBand(article.maturityBand) ? article.maturityBand : DEFAULT_MATURITY_BAND,
            writePrompt,
            status: article.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT",
            visibility: article.visibility,
            reviewState: article.reviewState ?? "unreviewed",
            qualityFlags: currentFlags,
            tags: articleTagNames,
          }}
        />
      </div>
    </Card>
  );
}

/** Adapted reading levels (#1303): manual editing plus optional AI generation. */
async function ReadingLevelsCard({ articleId }: { articleId: string }) {
  const levels = await listEditableArticleLevels(articleId);
  return (
    <Card>
      <div className="stack">
        <CardTitle level="h3">Reading levels</CardTitle>
        <p className="muted m-0">
          Readers can switch between adapted levels and the original text. Each level gets its own
          quiz; editing a level&apos;s text regenerates its quiz on next use.
        </p>
        <AdminArticleLevels
          articleId={articleId}
          levels={levels.map(({ updatedAt: _updatedAt, ...level }) => level)}
          aiConfigured={isAiConfigured()}
        />
      </div>
    </Card>
  );
}

function RightsTakedownCard({ article }: { article: AdminArticle }) {
  return (
    <Card>
      <div className="stack">
        <CardTitle level="h3">Rights &amp; takedown</CardTitle>
        <p className="muted" style={{ margin: 0 }}>
          Track content rights and respond to takedown requests. Unpublishing,
          archiving or taking down moves the article out of public feeds.
        </p>
        {article.canonicalUrl && (
          <p className="muted" style={{ margin: 0 }}>
            Canonical:{" "}
            <a href={article.canonicalUrl} target="_blank" rel="noopener noreferrer nofollow">
              {article.canonicalUrl}
            </a>
          </p>
        )}
        <AdminArticleTakedown
          articleId={article.id}
          currentState={article.takedownState ?? "active"}
          stateOptions={takedownStateOptions()}
          currentRightsNote={article.rightsNote ?? ""}
        />
      </div>
    </Card>
  );
}

function ReviewHistoryCard({ reviews }: { reviews: ContentReview[] }) {
  if (reviews.length === 0) return null;

  return (
    <Card>
      <div className="stack">
        <CardTitle level="h3">Review history</CardTitle>
        <AdminTableWrap ariaLabel="Review history table (scrollable)">
          <thead>
            <tr>
              <th>When</th>
              <th>Action</th>
              <th>Changes</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {reviews.map((r) => (
              <tr key={r.id}>
                <td className="muted">{formatDateTime(r.createdAt)}</td>
                <td className="font-medium">{r.action}</td>
                <td className="muted text-[length:var(--text-sm)]">
                  {formatReviewChanges(r.changes)}
                </td>
                <td className="muted text-[length:var(--text-sm)]">{r.note ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </AdminTableWrap>
      </div>
    </Card>
  );
}

function ProcessingStepRow({ step }: { step: ProcessingStep }) {
  return (
    <tr>
      <td className="font-medium">{step.step}</td>
      <td>
        <Badge variant={stepStatusVariant(step.status)}>
          {step.status}
        </Badge>
      </td>
      <td>{step.attempts}</td>
      <td className="muted">{step.modelName ?? "—"}</td>
      <td className="muted">{formatDateTime(step.startedAt)}</td>
      <td className="muted">{formatDateTime(step.completedAt)}</td>
      <td className="text-danger-text text-[length:var(--text-sm)]">
        {step.lastError ?? "—"}
      </td>
    </tr>
  );
}

function ProcessingStateCard({
  processingSteps,
}: {
  processingSteps: ProcessingStep[];
}) {
  return (
    <Card>
      <div className="stack">
        <CardTitle level="h3">Processing state</CardTitle>
        <p className="muted" style={{ margin: 0 }}>
          Step-level enrichment timeline. Failed steps show the last error so
          you can see exactly why an article is not fully enriched.
        </p>
        {processingSteps.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No processing steps recorded yet. They are written the next time
            this article is processed.
          </p>
        ) : (
          <AdminTableWrap ariaLabel="Processing steps table (scrollable)">
            <thead>
              <tr>
                <th>Step</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Model</th>
                <th>Started</th>
                <th>Completed</th>
                <th>Last error</th>
              </tr>
            </thead>
            <tbody>
              {processingSteps.map((step) => (
                <ProcessingStepRow key={step.id} step={step} />
              ))}
            </tbody>
          </AdminTableWrap>
        )}
      </div>
    </Card>
  );
}

function DifficultyFeedbackCard({
  difficultyFeedback,
}: {
  difficultyFeedback: DifficultyFeedback;
}) {
  if (difficultyFeedback.total === 0) {
    return (
      <Card>
        <div className="stack">
          <CardTitle level="h3">Difficulty feedback</CardTitle>
          <p className="muted" style={{ margin: 0 }}>No difficulty feedback yet.</p>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div className="stack">
        <CardTitle level="h3">Difficulty feedback</CardTitle>
        <p className="muted m-0">
          {difficultyFeedback.total} reader{difficultyFeedback.total !== 1 ? "s" : ""} rated this article.
        </p>
        <MetricStrip columns={3}>
          <Metric value={difficultyFeedback.tooEasy} label="😴 Too Easy" />
          <Metric value={difficultyFeedback.justRight} label="🎯 Just Right" />
          <Metric value={difficultyFeedback.tooHard} label="🤯 Too Hard" />
        </MetricStrip>
      </div>
    </Card>
  );
}

export default async function AdminArticleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireCapability(CAPABILITIES.articlesManage, `/admin/articles/${id}`);

  const detail = await getAdminArticleDetail(id, articleAccessContext(session.user));
  if (!detail) {
    notFound();
  }

  const { article, counts, difficultyFeedback, processingSteps } = detail;
  const minutes = readingMinutesFor(article);

  const canModerate = hasCapability(session.user, CAPABILITIES.contentModerate);
  const canForceRescrape = hasCapability(session.user, CAPABILITIES.sourcesManage);
  const forceRescrapeEnabled = scraperForceRescrapeEnabled();
  const [reviews, articleTags] = canModerate
    ? await Promise.all([listContentReviews(article.id), getArticleTags(article.id)])
    : [[], []];
  const currentFlags = parseQualityFlags(article.qualityFlags);
  const articleTagNames = articleTags.map((tag) => tag.name).join(", ");

  return (
    <section className="stack">
      <Link href="/admin/articles" className="muted">
        ← Back to articles
      </Link>

      <AdminPageHeader>{article.title}</AdminPageHeader>
      <ArticleMeta article={article} minutes={minutes} />
      <SourceLink article={article} />
      <DerivedContentCard articleId={article.id} counts={counts} />

      {canForceRescrape && forceRescrapeEnabled && (
        <ForceRescrapeCard articleId={article.id} />
      )}

      {canModerate && (
        <ModerationReviewCard
          article={article}
          articleTagNames={articleTagNames}
          currentFlags={currentFlags}
          writePrompt={(await getArticleWritePrompt(article.id)) ?? ""}
        />
      )}

      {canModerate && <ReadingLevelsCard articleId={article.id} />}

      {canModerate && <RightsTakedownCard article={article} />}

      {canModerate && <ReviewHistoryCard reviews={reviews} />}

      <ProcessingStateCard processingSteps={processingSteps} />

      <CardTitle level="h3">Content</CardTitle>
      <Card>
        <article
          className="article prose"
          dangerouslySetInnerHTML={{ __html: sanitizeArticleHtml(article.content) }}
        />
      </Card>

      {/* Difficulty feedback distribution (#124) */}
      <DifficultyFeedbackCard difficultyFeedback={difficultyFeedback} />
    </section>
  );
}
