import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { toToday } from "@/lib/api-v1/mappers";
import {
  enforceTodayGate,
  setTodayPrimaryArticle,
  SetTodayArticleError,
} from "@/lib/engagement/today-session/actions";
import { loadTodayViewModel } from "@/lib/engagement/today-session";

/**
 * Replaces today's generated article with one the learner chooses (#805). It
 * must be readable and published: unknown or inaccessible ids are 404
 * (existence is never leaked) and articles still processing are 409.
 */
export const PUT = defineV1Route(endpoints.setTodayArticle, async ({ body, session }) => {
  enforceTodayGate();
  const user = { id: session.user.id, role: session.user.role };
  const requestTimezone = body.timezone ?? null;
  try {
    await setTodayPrimaryArticle({ user, articleId: body.articleId, requestTimezone });
  } catch (err) {
    if (err instanceof SetTodayArticleError) {
      throw new ApiError(err.code === "not_found" ? 404 : 409, err.message);
    }
    throw err;
  }
  return toToday(await loadTodayViewModel({ user, requestTimezone }));
});
