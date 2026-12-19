import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { toDictionaryEntry } from "@/lib/api/mappers";
import { lookupWordForLearner } from "@/lib/vocabulary/learner-words";
import { enforceRateLimitPolicy, sessionUserRateLimitPolicy } from "@/lib/security/rate-limit/index";

const DICTIONARY_RATE_LIMIT = sessionUserRateLimitPolicy("lookup");

export const POST = defineV1Route(endpoints.lookupWord, async ({ body, session }) => {
  await enforceRateLimitPolicy(DICTIONARY_RATE_LIMIT, { session });
  return toDictionaryEntry(await lookupWordForLearner(session.user.id, body.word));
});
