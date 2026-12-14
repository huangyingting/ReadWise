import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { decodeCursor } from "@/lib/api-v1/cursor";
import { toArticlePage } from "@/lib/api-v1/mappers";
import { IMPORTS_PAGE_SIZE, listPersonalArticlesPage, toListingArticle } from "@/lib/article-library";
import { importArticleFromText, importArticleFromUrl } from "@/lib/import";

export const runtime = "nodejs";

const UNTITLED_IMPORT_TITLE = "Untitled import";

/** The caller's private imports, newest first. */
export const GET = defineV1Route(endpoints.listImports, async ({ query, session }) => {
  const offset = decodeCursor(query.cursor);
  const page = await listPersonalArticlesPage(session.user.id, { offset, limit: query.limit ?? IMPORTS_PAGE_SIZE });
  return toArticlePage(session.user.id, page.articles.map(toListingArticle), { offset, hasMore: page.hasMore });
});

/**
 * Creates a private article from a URL (fetched and extracted) or pasted
 * text. Limited per UTC day; re-importing a URL returns the existing article
 * without using quota.
 */
export const POST = defineV1Route(endpoints.importArticle, async ({ req, body, session, requestId }) => {
  const context = { userId: session.user.id, req, session, requestId };
  if (body.url) {
    const result = await importArticleFromUrl({ ...context, rawUrl: body.url });
    return { id: result.id, duplicate: result.status === 200 };
  }
  if (body.text != null) {
    const result = await importArticleFromText({
      ...context,
      title: body.title?.trim() || UNTITLED_IMPORT_TITLE,
      text: body.text,
    });
    return { id: result.id, duplicate: false };
  }
  throw new ApiError(400, "Provide either `url` or `text` in the request body.");
});
