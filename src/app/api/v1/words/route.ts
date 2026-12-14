import { endpoints } from "@readwise/contracts";
import { ApiError } from "@/lib/api-handler";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { decodeCursor, nextCursor } from "@/lib/api-v1/cursor";
import { toSavedWord } from "@/lib/api-v1/mappers";
import { getFilteredSavedWords, getSavedWordByWord } from "@/lib/lexical/saved-words";
import { saveWordForLearner } from "@/lib/vocabulary/learner-words";

export const GET = defineV1Route(endpoints.listWords, async ({ query, session }) => {
  const page = decodeCursor(query.cursor, 1);
  const result = await getFilteredSavedWords(session.user.id, {
    search: query.q || undefined,
    filter: query.filter,
    page,
  });
  return {
    items: result.words.map(toSavedWord),
    nextCursor: nextCursor(result.page < result.totalPages, result.page + 1),
    total: result.total,
  };
});

export const POST = defineV1Route(endpoints.saveWord, async ({ body, session }) => {
  await saveWordForLearner(session.user.id, body);
  const saved = await getSavedWordByWord(session.user.id, body.word);
  if (!saved) throw new ApiError(500, "Saved word could not be read back");
  return toSavedWord(saved);
});
