import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { throwIfFailed } from "@/lib/utils/result";
import { addToList, removeFromList } from "@/lib/article-library";

/** The article must be readable by the caller; the list must be theirs. */
export const PUT = defineV1Route(endpoints.addListItem, async ({ params, session }) => {
  throwIfFailed(await addToList(params.id, session.user.id, params.articleId, session.user.role));
  return { ok: true as const };
});

export const DELETE = defineV1Route(endpoints.removeListItem, async ({ params, session }) => {
  throwIfFailed(await removeFromList(params.id, session.user.id, params.articleId));
  return { ok: true as const };
});
