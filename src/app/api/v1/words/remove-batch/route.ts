import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { unsaveWords } from "@/lib/lexical/saved-words";

/** Removes several saved words; words not in the list are skipped. */
export const POST = defineV1Route(endpoints.removeWords, async ({ body, session }) => ({
  removed: await unsaveWords(session.user.id, body.words),
}));
