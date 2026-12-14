export const runtime = "nodejs";

import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { scrapeAndSave, type UrlIntakeOutcome } from "@/lib/scraper";
import { revalidateArticlesCache } from "@/lib/cache";
import { findPublicLibraryArticleBySourceUrl } from "@/lib/article-library";
import { AUDIT_ACTIONS } from "@/lib/security/audit";

const INTAKE_FAILURE: Record<Extract<UrlIntakeOutcome, { status: "failed" }>["failure"], string> = {
  disabled: "Scraping is currently disabled.",
  extract: "Could not extract article content from that URL (body too short or unsupported format).",
  quality: "The article did not pass content quality checks.",
  save: "Save failed. The article could not be persisted.",
  scrape: "Scrape failed. The article could not be fetched.",
};

/**
 * Scrapes one URL into a draft article. A URL already in the library is
 * reported as `duplicate` with the existing article id so the UI can link to it.
 */
export const POST = defineV1Route(endpoints.adminIngestArticle, async ({ req, body, session, requestId }) => {
  const outcome = await scrapeAndSave(body.url, (created) => ({
    req,
    session,
    requestId,
    action: AUDIT_ACTIONS.adminArticleIngest,
    targetType: "article",
    targetId: created.id,
    metadata: { status: "saved" },
  }));
  if (outcome.status === "skipped") {
    const existing = await findPublicLibraryArticleBySourceUrl(outcome.sourceUrl);
    return { status: "duplicate" as const, id: existing?.id ?? null };
  }
  if (outcome.status === "failed") throw new ApiError(422, INTAKE_FAILURE[outcome.failure]);
  revalidateArticlesCache();
  return { status: "saved" as const, id: outcome.id };
});
