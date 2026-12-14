import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { requireReadableArticle } from "@/lib/reader/route-guard";
import { recordReadingProgress } from "@/lib/reader/record-progress";

export const PUT = defineV1Route(endpoints.saveProgress, async ({ params, body, session }) => {
  const { article } = await requireReadableArticle(params.id, session.user);
  const progress = await recordReadingProgress({
    userId: session.user.id,
    article,
    percent: body.percent,
    timezone: body.timezone,
    localDate: body.localDate,
  });
  return { percent: Math.round(progress.percent), completed: progress.completed };
});
