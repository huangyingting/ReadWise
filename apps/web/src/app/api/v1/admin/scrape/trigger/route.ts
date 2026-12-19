export const runtime = "nodejs";

import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { isScraperFeatureEnabled } from "@/lib/runtime-config/feature-flags";
import {
  AdminScrapeTriggerInputError,
  AdminScrapeTriggerModeError,
  runAdminScrapeTrigger,
} from "@/lib/scraper/admin-trigger";

/**
 * Requests an incremental discovery run for one or all providers by making
 * their claimable discovery sources due; the worker does the bounded,
 * ledger-based discovery. Never fetches synchronously, so a known article is
 * never re-ingested from here. `backfill` and `force-rescrape` modes are
 * rejected (they have dedicated endpoints). `FEATURE_SCRAPER_ENABLED=false`
 * disables it (503).
 */
export const POST = defineV1Route(endpoints.adminTriggerScrape, async ({ req, body, session, requestId, log }) => {
  if (!isScraperFeatureEnabled()) {
    throw new ApiError(503, "Scraping is disabled", { code: "disabled" });
  }
  try {
    const { mode, results, totalSourcesRequested } = await runAdminScrapeTrigger(body, { req, session, requestId, log });
    return {
      ok: true as const,
      mode,
      results,
      totalSourcesRequested,
      note:
        totalSourcesRequested > 0
          ? "Incremental discovery requested. The worker will run the source(s) and enqueue candidate ingest for new identities only."
          : "No claimable discovery sources matched; nothing was requested.",
    };
  } catch (err) {
    if (err instanceof AdminScrapeTriggerInputError || err instanceof AdminScrapeTriggerModeError) {
      throw new ApiError(400, err.message);
    }
    throw err;
  }
});
