import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api-v1/define-route";
import { articleAccessContext } from "@/lib/article-library";
import { requireClassroomManageApi } from "@/lib/tenant-api";
import { searchAssignableArticleOptions } from "@/lib/classroom";

export const GET = defineV1Route(endpoints.searchClassroomArticles, async ({ params, query, session }) => {
  const { classroom } = await requireClassroomManageApi(session, params.id);
  return { articles: await searchAssignableArticleOptions(articleAccessContext(session.user, classroom.orgId), query.q) };
});
