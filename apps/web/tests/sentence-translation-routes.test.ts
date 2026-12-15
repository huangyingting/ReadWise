process.env.LOG_LEVEL = "error";
import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import {
  type RouteHandler,
  withParams,
  jsonPost,
} from "./support/route";
import { type AuthState, sessionAuthExports } from "./support/auth-mock";

// Mutable auth state
import { ANALYTICS_EVENT_TYPES } from "@/lib/analytics/events/catalog";
let events: unknown[] = [];
let authState: AuthState = "ok";

// Mutable lib return values
let translateSentenceResult: { translation: string | null; fallback: boolean } | null = {
  translation: "Hola mundo",
  fallback: false,
};
let supportedLang = true;

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: sessionAuthExports(() => authState),
  });

  mock.module("@/lib/analytics/events", {
    namedExports: {
      ANALYTICS_EVENT_TYPES,
      recordEvent: async () => undefined,
      recordEventOncePerArticle: async (input: unknown) => {
        events.push(input);
      },
    },
  });
  mock.module("@/lib/translation/sentence-translation", {
    namedExports: {
      translateSentence: async () => translateSentenceResult,
      MAX_SENTENCE_CHARS: 1000,
    },
  });

  mock.module("@/lib/translation", {
    namedExports: {
      isSupportedLanguage: () => supportedLang,
      articleHtmlToReaderText: (html: string) => html,
    },
  });

  mock.module("@/lib/article-library", {
    namedExports: {
      articleAccessContext: (user: { id: string; role: string }) => ({
        userId: user.id,
        role: user.role,
      }),
      articleAccessContextForUser: async (user: { id: string; role: string }) => ({
        userId: user.id,
        role: user.role,
      }),
      getReadableArticleById: async () => ({ id: "a1", status: "published" }),
    },
  });
});

beforeEach(() => {
  events = [];
  authState = "ok";
  supportedLang = true;
  translateSentenceResult = { translation: "Hola mundo", fallback: false };
});

function jsonReq(body: unknown): Request {
  return jsonPost("http://test/api/reader/a1/translate-sentence", body);
}

function ctx(id = "a1") {
  return withParams({ id });
}

async function postTranslate(body: unknown, id?: string): Promise<Response> {
  const { POST } = (await import(
    "@/app/api/v1/articles/[id]/sentence-translation/route"
  )) as { POST: RouteHandler };
  return POST(jsonReq(body), ctx(id));
}

test("POST translate-sentence returns translation and fallback flag", async () => {
  const res = await postTranslate({ text: "Hello world", lang: "es" });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.translation, "Hola mundo");
  assert.equal(body.fallback, false);
  assert.ok(res.headers.get("x-request-id"));
  // Metadata only: never the sentence (#1346).
  assert.deepEqual(events, [{ type: "translation_use", articleId: "a1", properties: { kind: "sentence", lang: "es" } }]);
});

test("POST translate-sentence returns fallback:true when AI unavailable", async () => {
  translateSentenceResult = { translation: null, fallback: true };
  const res = await postTranslate({ text: "Hello world", lang: "es" });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.fallback, true);
  assert.equal(body.translation, null);
});

test("POST translate-sentence returns 404 when article not found", async () => {
  translateSentenceResult = null;
  const res = await postTranslate({ text: "Hello world", lang: "es" });
  assert.equal(res.status, 404);
});

test("POST translate-sentence returns 400 for unsupported language", async () => {
  supportedLang = false;
  const res = await postTranslate({ text: "Hello world", lang: "zz" });
  assert.equal(res.status, 400);
});

test("POST translate-sentence returns 400 for empty text", async () => {
  const res = await postTranslate({ text: "", lang: "es" });
  assert.equal(res.status, 400);
});

test("POST translate-sentence returns 400 for text exceeding 1000 chars", async () => {
  const longText = "a".repeat(1001);
  const res = await postTranslate({ text: longText, lang: "es" });
  assert.equal(res.status, 400);
});

test("POST translate-sentence returns 400 when text is missing", async () => {
  const res = await postTranslate({ lang: "es" });
  assert.equal(res.status, 400);
});

test("POST translate-sentence returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const res = await postTranslate({ text: "Hello world", lang: "es" });
  assert.equal(res.status, 401);
});
