import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { unsaveWord } from "@/lib/lexical/saved-words";

export const POST = defineV1Route(endpoints.unsaveWord, async ({ body, session }) => {
  await unsaveWord(session.user.id, body.word);
  return { ok: true as const };
});
