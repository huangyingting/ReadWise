import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import {
  annotateHighlightAnchors,
  createHighlight,
  deleteHighlightByAnchor,
  listHighlights,
  updateHighlightByAnchor,
  type HighlightColor,
} from "@/lib/annotations";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { articleHtmlToReaderText } from "@/lib/content-pipeline";
import { requireArticleLevel } from "@/lib/article-levels/http";

/**
 * Highlights are scoped to a reading level (#1303): `?level=` selects the
 * adapted variant whose text the offsets index (absent = the original text).
 */
export const GET = defineV1Route(endpoints.listArticleHighlights, async ({ params, query, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const variant = await requireArticleLevel(article.id, query.level);
  const highlights = await listHighlights(session.user.id, params.id, query.level);
  // RW-043 — flag highlights whose anchor no longer matches the current
  // content as stale (revalidation), without dropping any.
  const plainText = articleHtmlToReaderText(variant?.content ?? article.content ?? "");
  return { highlights: annotateHighlightAnchors(highlights, plainText) };
});

export const POST = defineV1Route(endpoints.createArticleHighlight, async ({ params, query, body, session }) => {
  await requireReadableArticle(params.id, session.user);
  await requireArticleLevel(params.id, query.level);
  const result = await createHighlight(session.user.id, params.id, {
    levelKey: query.level,
    quote: body.quote,
    startOffset: body.startOffset,
    endOffset: body.endOffset,
    prefix: body.prefix ?? undefined,
    suffix: body.suffix ?? undefined,
    note: body.note ?? undefined,
    color: (body.color ?? undefined) as HighlightColor | undefined,
  });
  if (!result.ok) throw new ApiError(result.status, result.error);
  return { highlight: result.highlight };
});

export const PATCH = defineV1Route(endpoints.updateArticleHighlight, async ({ params, query, body, session }) => {
  const input: Parameters<typeof updateHighlightByAnchor>[3] = {};
  if (body.note !== undefined) input.note = body.note;
  if (body.color !== undefined) input.color = body.color;
  if (body.baseNote !== undefined) input.baseNote = body.baseNote;
  const result = await updateHighlightByAnchor(
    session.user.id,
    params.id,
    { startOffset: body.startOffset, endOffset: body.endOffset, levelKey: query.level },
    input,
  );
  if (!result.ok) throw new ApiError(result.status, result.error);
  return { highlight: result.highlight, conflict: result.conflict };
});

export const DELETE = defineV1Route(endpoints.deleteArticleHighlight, async ({ params, query, session }) => {
  await deleteHighlightByAnchor(session.user.id, params.id, {
    startOffset: query.startOffset,
    endOffset: query.endOffset,
    levelKey: query.level,
  });
  return { ok: true as const };
});
