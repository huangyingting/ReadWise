import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api/handler";
import { defineV1Route } from "@/lib/api/define-route";
import { toArticlePage } from "@/lib/api/mappers";
import { throwIfFailed } from "@/lib/utils/result";
import { deleteList, getListWithArticles, renameList } from "@/lib/article-library";

/** One of the caller's lists with its articles; another user's list is a 404. */
export const GET = defineV1Route(endpoints.getReadingList, async ({ params, session }) => {
  const list = await getListWithArticles(params.id, session.user.id);
  if (!list) throw new ApiError(404, "List not found");
  const page = await toArticlePage(session.user.id, list.articles, { offset: 0, hasMore: false });
  return { list: { id: list.id, name: list.name, isDefault: list.isDefault }, articles: page.items };
});

/** Ownership-checked: another user's list is a 404. */
export const PATCH = defineV1Route(endpoints.renameReadingList, async ({ params, body, session }) => {
  const result = await renameList(params.id, session.user.id, body.name);
  throwIfFailed(result);
  return { list: result.list };
});

/** The default "Saved" list cannot be deleted (409). */
export const DELETE = defineV1Route(endpoints.deleteReadingList, async ({ params, session }) => {
  throwIfFailed(await deleteList(params.id, session.user.id));
  return { ok: true as const };
});
