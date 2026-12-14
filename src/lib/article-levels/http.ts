/**
 * Request helper for level-scoped reader routes (#1303); the `?level=`
 * query itself is validated by the `/api/v1` contract (`LevelQuery`).
 */
import { ApiError } from "@/lib/errors/api-error";
import { ORIGINAL_LEVEL, type ReadingLevelKey } from "./levels";
import { getArticleLevelVariant, type ArticleLevelVariant } from "./variants";

/**
 * The adapted variant for a level (null for "original"). Throws 404 when the
 * article has no such level. Callers must have checked article readability.
 */
export async function requireArticleLevel(
  articleId: string,
  level: ReadingLevelKey,
): Promise<ArticleLevelVariant | null> {
  if (level === ORIGINAL_LEVEL) return null;
  const variant = await getArticleLevelVariant(articleId, level);
  if (!variant) throw new ApiError(404, "Reading level not found");
  return variant;
}
