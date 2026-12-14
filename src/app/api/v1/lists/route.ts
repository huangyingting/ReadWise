import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { createList, getUserLists } from "@/lib/article-library";

export const GET = defineV1Route(endpoints.listReadingLists, async ({ session }) => ({
  lists: await getUserLists(session.user.id),
}));

export const POST = defineV1Route(endpoints.createReadingList, async ({ body, session }) => ({
  list: await createList(session.user.id, body.name),
}));
