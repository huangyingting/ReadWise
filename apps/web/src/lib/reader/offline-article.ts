/**
 * Versioned offline snapshot of an article (RW-044): the sanitized HTML plus a
 * content hash and version so clients can detect when a cached copy is stale.
 */
import { sanitizeArticleHtml } from "@/lib/content-pipeline";
import { contentHash, makeArticleVersion } from "@/lib/offline/cache-version";

export type OfflineVersion = { id: string; version: string; contentHash: string; updatedAt: string };

export function offlineArticleSnapshot(article: {
  id: string;
  content: string;
  updatedAt: Date | string;
}): { sanitizedHtml: string; version: OfflineVersion } {
  const sanitizedHtml = sanitizeArticleHtml(article.content);
  const hash = contentHash(sanitizedHtml);
  return {
    sanitizedHtml,
    version: {
      id: article.id,
      version: makeArticleVersion({ contentHash: hash, updatedAt: article.updatedAt }),
      contentHash: hash,
      updatedAt: new Date(article.updatedAt).toISOString(),
    },
  };
}
