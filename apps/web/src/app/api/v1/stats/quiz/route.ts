import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { getQuizMastery } from "@/lib/learning/quiz-mastery";

export const GET = defineV1Route(endpoints.getQuizMastery, async ({ session }) => getQuizMastery(session.user.id));
