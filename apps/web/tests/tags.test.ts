import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import {
  ArticleStatus,
  ArticleVisibility,
  TagScope,
} from "@prisma/client";
import { fullAuthExports } from "./support/auth-mock";

type Tag = {
  id: string;
  name: string;
  slug: string;
  scope: TagScope;
  namespace: string;
  ownerId: string | null;
};

type ArticleRow = {
  id: string;
  status: ArticleStatus;
  visibility: ArticleVisibility;
  publishedAt: Date | null;
  createdAt: Date;
};

const PUBLIC_TAG_NAMESPACE = "public";

let aiConfigured = false;
let aiReply: string | null = null;
const articles = new Map<
  string,
  {
    id: string;
    title: string;
    content: string;
    visibility: ArticleVisibility;
    ownerId: string | null;
    organizationId: string | null;
  }
>();
let tags: Tag[] = [];
let articleTags: { articleId: string; tagId: string }[] = [];
let tagFindManyCalls: Array<{ where?: { scope?: TagScope } }> = [];
let articleRows: ArticleRow[] = [];
let tagSeq = 0;

function publicTag(tag: Pick<Tag, "id" | "name" | "slug"> & Partial<Tag>): Tag {
  return {
    scope: TagScope.PUBLIC,
    namespace: PUBLIC_TAG_NAMESPACE,
    ownerId: null,
    ...tag,
  };
}

function publishedPublicArticle(id: string, now = new Date("2026-01-01")): ArticleRow {
  return {
    id,
    status: ArticleStatus.PUBLISHED,
    visibility: ArticleVisibility.PUBLIC,
    publishedAt: now,
    createdAt: now,
  };
}

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: fullAuthExports(() => "ok"),
  });
  mock.module("@/lib/ai", {
    namedExports: {
      isAiConfigured: () => aiConfigured,
      aiModelName: () => (aiConfigured ? "gpt-test" : null),
      chatComplete: async () => aiReply,
    },
  });
  mock.module("@/lib/ai/facade", {
    namedExports: {
      isAiConfigured: () => aiConfigured,
      aiModelName: () => (aiConfigured ? "gpt-test" : null),
      chatComplete: async () => aiReply,
    },
  });
  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: {
        article: {
          findUnique: async (a: { where: { id: string }; select?: Record<string, boolean> }) => {
            const article = articles.get(a.where.id);
            if (!article || !a.select) return article ?? null;
            return Object.fromEntries(
              Object.entries(a.select)
                .filter(([, include]) => include)
                .map(([key]) => [key, (article as unknown as Record<string, unknown>)[key]]),
            );
          },
          findMany: async (a: { where: { id: { in: string[] } } }) =>
            articleRows.filter((r) => a.where.id.in.includes(r.id)),
        },
        tag: {
          findUnique: async (a: { where: { scope_namespace_slug: { scope: TagScope; namespace: string; slug: string } } }) =>
            tags.find((t) =>
              t.scope === a.where.scope_namespace_slug.scope &&
              t.namespace === a.where.scope_namespace_slug.namespace &&
              t.slug === a.where.scope_namespace_slug.slug
            ) ?? null,
          findFirst: async (a: { where: { slug: string; scope: TagScope; articles?: unknown } }) =>
            tags.find((t) =>
              t.slug === a.where.slug &&
              t.scope === a.where.scope &&
              articleTags.some((at) => at.tagId === t.id)
            ) ?? null,
          findMany: async (a: { where?: { scope?: TagScope }; select?: { _count?: unknown } }) => {
            tagFindManyCalls.push(a);
            return tags
              .filter((t) => !a.where?.scope || t.scope === a.where.scope)
              .map((t) => ({
                ...t,
                _count: a.select?._count
                  ? {
                      articles: articleTags.filter((at) => {
                        if (at.tagId !== t.id) return false;
                        const article = articleRows.find((r) => r.id === at.articleId);
                        return (
                          article?.visibility === ArticleVisibility.PUBLIC &&
                          article.status === ArticleStatus.PUBLISHED
                        );
                      }).length,
                    }
                  : undefined,
              }));
          },
          upsert: async (a: {
            where: { scope_namespace_slug: { scope: TagScope; namespace: string; slug: string } };
            create: { name: string; slug: string; scope: TagScope; namespace: string; ownerId: string | null };
          }) => {
            const key = a.where.scope_namespace_slug;
            const existing = tags.find((t) =>
              t.scope === key.scope && t.namespace === key.namespace && t.slug === key.slug
            );
            if (existing) return existing;
            const tag = publicTag({
              id: `tag-${++tagSeq}`,
              name: a.create.name,
              slug: a.create.slug,
              scope: a.create.scope,
              namespace: a.create.namespace,
              ownerId: a.create.ownerId,
            });
            tags.push(tag);
            return tag;
          },
        },
        articleTag: {
          findMany: async (a: {
            where: { articleId?: string; tagId?: { in: string[] } };
            select?: { tag?: unknown; tagId?: unknown; articleId?: unknown };
          }) => {
            if (a.select?.tag) {
              return articleTags
                .filter((at) => at.articleId === a.where.articleId)
                .map((at) => ({ tag: tags.find((t) => t.id === at.tagId)! }))
                .sort((x, y) => x.tag.name.localeCompare(y.tag.name));
            }
            if (a.select?.tagId) {
              return articleTags
                .filter((at) => at.articleId === a.where.articleId)
                .map((at) => ({ tagId: at.tagId }));
            }
            const ids = a.where.tagId?.in ?? [];
            return articleTags
              .filter((at) => ids.includes(at.tagId) && at.articleId !== a.where.articleId)
              .map((at) => ({ articleId: at.articleId }));
          },
          upsert: async (a: { create: { articleId: string; tagId: string } }) => {
            articleTags.push(a.create);
            return a.create;
          },
        },
      },
    },
  });
  mock.module("@/lib/cache", {
    namedExports: {
      ARTICLES_CACHE_TAG: "articles",
      TAGS_CACHE_TAG: "tags",
      // Bypass Next's unstable_cache so tests stay DB/Next-runtime free.
      createCachedListing: (fn: (...args: never[]) => unknown) => fn,
    },
  });
});

beforeEach(() => {
  aiConfigured = false;
  aiReply = null;
  articles.clear();
  tags = [];
  articleTags = [];
  tagFindManyCalls = [];
  articleRows = [];
  tagSeq = 0;
  articles.set("a1", {
    id: "a1",
    title: "Title",
    content: "<p>Body about climate.</p>",
    visibility: ArticleVisibility.PUBLIC,
    ownerId: null,
    organizationId: null,
  });
});

test("slugifyTag normalizes names to url slugs", async () => {
  const { slugifyTag } = await import("@/lib/article-library");
  assert.equal(slugifyTag("Climate Change"), "climate-change");
  assert.equal(slugifyTag("Café & Crème"), "cafe-and-creme");
  assert.equal(slugifyTag("  Multiple   Spaces  "), "multiple-spaces");
});

test("validateTags dedups by slug and tolerates fences", async () => {
  const { slugifyTag } = await import("@/lib/article-library");
  const { validateTags } = await import("@/lib/ai/output/validators");
  const result = validateTags('```json ["Tech", "tech", "AI", ""] ```', slugifyTag).items;
  assert.deepEqual(result, ["Tech", "AI"]);
  assert.deepEqual(validateTags("garbage", slugifyTag).items, []);
});

test("getOrCreateArticleTags returns null for a missing article", async () => {
  const { getOrCreateArticleTags } = await import("@/lib/article-library");
  assert.equal(await getOrCreateArticleTags("missing"), null);
});

test("getOrCreateArticleTags falls back without persisting when AI unconfigured", async () => {
  const { getOrCreateArticleTags } = await import("@/lib/article-library");
  const result = await getOrCreateArticleTags("a1");
  assert.equal(result?.fallback, true);
  assert.equal(result?.tags.length, 0);
  assert.equal(articleTags.length, 0);
});

test("getOrCreateArticleTags extracts, creates tags and links them", async () => {
  aiConfigured = true;
  aiReply = '["Climate Change", "Science"]';
  const { getOrCreateArticleTags } = await import("@/lib/article-library");
  const result = await getOrCreateArticleTags("a1");
  assert.equal(result?.fallback, false);
  assert.equal(result?.tags.length, 2);
  assert.deepEqual(result?.tags.map((t) => t.slug).sort(), ["climate-change", "science"]);
  assert.equal(articleTags.length, 2);
});

test("getOrCreateArticleTags scopes private article tags to the owner namespace", async () => {
  articles.set("private-a1", {
    id: "private-a1",
    title: "Private",
    content: "<p>Personal climate notes.</p>",
    visibility: ArticleVisibility.PRIVATE,
    ownerId: "user-1",
    organizationId: null,
  });
  aiConfigured = true;
  aiReply = '["Climate Change"]';
  const { getOrCreateArticleTags } = await import("@/lib/article-library");

  const result = await getOrCreateArticleTags("private-a1");

  assert.equal(result?.fallback, false);
  assert.equal(result?.tags[0].scope, TagScope.PRIVATE);
  assert.equal(tags[0].namespace, "user:user-1");
  assert.equal(tags[0].ownerId, "user-1");
});

test("getOrCreateArticleTags scopes ORG article tags to the org namespace", async () => {
  articles.set("org-a1", {
    id: "org-a1",
    title: "Org",
    content: "<p>Classroom climate notes.</p>",
    visibility: ArticleVisibility.ORG,
    ownerId: null,
    organizationId: "org-1",
  });
  aiConfigured = true;
  aiReply = '["Climate Change"]';
  const { getOrCreateArticleTags } = await import("@/lib/article-library");

  const result = await getOrCreateArticleTags("org-a1");

  assert.equal(result?.fallback, false);
  assert.equal(result?.tags[0].scope, TagScope.ORG);
  assert.equal(tags[0].scope, TagScope.ORG);
  assert.equal(tags[0].namespace, "org:org-1");
  assert.notEqual(tags[0].namespace, PUBLIC_TAG_NAMESPACE);
  assert.equal(tags[0].ownerId, null);
});

test("listTagsWithCounts excludes private-only tags from public listings", async () => {
  tags = [
    publicTag({ id: "public-tag", name: "Shared", slug: "shared" }),
    { id: "private-tag", name: "Private", slug: "private", scope: TagScope.PRIVATE, namespace: "user:user-1", ownerId: "user-1" },
  ];
  articleTags = [
    { articleId: "public-a1", tagId: "public-tag" },
    { articleId: "private-a1", tagId: "private-tag" },
  ];
  const now = new Date("2026-01-01");
  articleRows = [
    publishedPublicArticle("public-a1", now),
    { ...publishedPublicArticle("private-a1", now), visibility: ArticleVisibility.PRIVATE },
  ];
  const { listTagsWithCounts } = await import("@/lib/article-library");

  const listed = await listTagsWithCounts();

  assert.deepEqual(listed.map((t) => t.slug), ["shared"]);
});

test("admin merge target API excludes private tags", async () => {
  tags = [
    publicTag({ id: "public-tag", name: "Shared", slug: "shared" }),
    {
      id: "private-tag",
      name: "Private Import",
      slug: "private-import",
      scope: TagScope.PRIVATE,
      namespace: "user:user-1",
      ownerId: "user-1",
    },
  ];
  const { GET } = await import("@/app/api/v1/admin/tags/route");

  const res = await GET(new Request("http://test/api/v1/admin/tags"));
  const body = (await res.json()) as { tags: Array<{ name: string }> };

  assert.equal(res.status, 200);
  assert.deepEqual(body.tags.map((t) => t.name), ["Shared"]);
  assert.equal(tagFindManyCalls.at(-1)?.where?.scope, TagScope.PUBLIC);
});

test("listRelatedArticles ranks by shared-tag overlap", async () => {
  tags = [
    publicTag({ id: "t1", name: "A", slug: "a" }),
    publicTag({ id: "t2", name: "B", slug: "b" }),
  ];
  articleTags = [
    { articleId: "a1", tagId: "t1" },
    { articleId: "a1", tagId: "t2" },
    { articleId: "rel2", tagId: "t1" },
    { articleId: "rel2", tagId: "t2" },
    { articleId: "rel1", tagId: "t1" },
  ];
  const now = new Date("2026-01-01");
  articleRows = [publishedPublicArticle("rel1", now), publishedPublicArticle("rel2", now)];
  const { listRelatedArticles } = await import("@/lib/article-library");
  const related = await listRelatedArticles("a1");
  assert.deepEqual(related.map((a) => a.id), ["rel2", "rel1"]);
});

test("listRelatedArticles returns [] when the article has no tags", async () => {
  const { listRelatedArticles } = await import("@/lib/article-library");
  assert.deepEqual(await listRelatedArticles("a1"), []);
});
