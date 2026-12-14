import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { clearSavedWordContextSentence } from "@/lib/lexical/saved-words";

export const POST = defineV1Route(endpoints.eraseWordContext, async ({ body, session }) => ({
  erased: (await clearSavedWordContextSentence(session.user.id, body.word)) > 0,
}));
