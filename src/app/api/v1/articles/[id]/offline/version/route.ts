import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { offlineArticleSnapshot } from "@/lib/reader/offline-article";

/** Cheap version check for an offline copy (no content). */
export const GET = defineV1Route(endpoints.getOfflineArticleVersion, async ({ params, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  return offlineArticleSnapshot(article).version;
});
