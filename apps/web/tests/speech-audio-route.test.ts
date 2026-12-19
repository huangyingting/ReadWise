/**
 * Tests for GET /api/reader/[id]/speech/audio (#372).
 * Mocks prisma, storage, and article-access — no real DB or network.
 */
process.env.LOG_LEVEL = "error";

import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { withParams, getReq } from "./support/route";
import { type AuthState, sessionAuthExports } from "./support/auth-mock";
import { makePrisma } from "./support/prisma-mock";

let authState: AuthState = "ok";

// Article-access state
let articleReadable = true;

// Speech row state
let speechRow: {
  mediaAssetId: string | null;
} | null = null;
let mediaAssetRow: {
  mimeType: string;
  storageKey: string;
  voice: string | null;
} | null = null;

// Storage state
let storageBytes: Buffer | null = null;
let storageConfigured = false;

before(() => {
  mock.module("@/lib/api/auth", {
    namedExports: sessionAuthExports(() => authState),
  });

  mock.module("@/lib/database/prisma", {
    namedExports: {
      prisma: makePrisma({
        articleSpeech: {
          findUnique: async () => speechRow,
        },
        mediaAsset: {
          findUnique: async () => mediaAssetRow,
        },
        article: {
          findFirst: async () =>
            articleReadable ? { id: "a1", title: "T", content: "<p>Hi</p>" } : null,
        },
      }),
    },
  });

  mock.module("@/lib/article-library", {
    namedExports: {
      articleAccessContext: (user: unknown) => ({ userId: (user as { id?: string })?.id ?? null, role: (user as { role?: string })?.role ?? null }),
      articleAccessContextForUser: async (user: unknown) => ({ userId: (user as { id?: string })?.id ?? null, role: (user as { role?: string })?.role ?? null }),
      getReadableArticleById: async () =>
        articleReadable ? { id: "a1", title: "T" } : null,
      SYSTEM_ARTICLE_CONTEXT: { role: "System" },
      getAiProcessableArticleById: async () => null,
      isArticleOperator: () => false,
    },
  });

  mock.module("@/lib/storage", {
    namedExports: {
      getMediaStorage: () =>
        storageConfigured
          ? {
              kind: "local" as const,
              get: async (_key: string) => storageBytes,
              put: async () => ({ storageKey: "k", sizeBytes: 0, checksum: "" }),
              delete: async () => {},
            }
          : null,
    },
  });
});

beforeEach(() => {
  authState = "ok";
  articleReadable = true;
  speechRow = null;
  mediaAssetRow = null;
  storageBytes = null;
  storageConfigured = false;
});

async function callGet(id: string, range?: string) {
  const { GET } = await import("@/app/api/v1/articles/[id]/speech/audio/route");
  const request = getReq(`http://test/api/reader/${id}/speech/audio`);
  if (range) request.headers.set("Range", range);
  return GET(request, withParams({ id }));
}

function storeSpeechAudio(storageKey: string | null, bytes: Buffer | null = null) {
  storageConfigured = bytes !== null;
  storageBytes = bytes;
  speechRow = { mediaAssetId: storageKey ? "media-1" : null };
  mediaAssetRow = storageKey
    ? { mimeType: "audio/mpeg", storageKey, voice: null }
    : null;
}

test("GET /speech/audio returns 401 when unauthenticated", async () => {
  authState = "unauth";
  const res = await callGet("a1");
  assert.equal(res.status, 401);
});

test("GET /speech/audio returns 404 when article is not readable", async () => {
  articleReadable = false;
  const res = await callGet("a1");
  assert.equal(res.status, 404);
});

test("GET /speech/audio returns 404 when no speech row exists", async () => {
  speechRow = null;
  const res = await callGet("a1");
  assert.equal(res.status, 404);
});

test("GET /speech/audio returns 404 when storageKey is null", async () => {
  storeSpeechAudio(null);
  const res = await callGet("a1");
  assert.equal(res.status, 404);
});

test("GET /speech/audio serves bytes from MediaStorage when storageKey is set", async () => {
  const audioData = Buffer.from("storage-audio-bytes");
  storeSpeechAudio("speech/abc123.mp3", audioData);
  const res = await callGet("a1");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "audio/mpeg");
  assert.equal(res.headers.get("Accept-Ranges"), "bytes");
  assert.equal(res.headers.get("Cache-Control"), "private, max-age=3600");
  const body = Buffer.from(await res.arrayBuffer());
  assert.deepEqual(body, audioData);
});

test("GET /speech/audio serves byte ranges for browser seeking", async () => {
  storeSpeechAudio("speech/seek.mp3", Buffer.from("0123456789"));

  const res = await callGet("a1", "bytes=3-6");

  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Accept-Ranges"), "bytes");
  assert.equal(res.headers.get("Content-Range"), "bytes 3-6/10");
  assert.equal(res.headers.get("Content-Length"), "4");
  assert.equal(await res.text(), "3456");
});

test("GET /speech/audio supports open-ended and suffix byte ranges", async () => {
  storeSpeechAudio("speech/seek.mp3", Buffer.from("0123456789"));

  const openEnded = await callGet("a1", "bytes=7-");
  assert.equal(openEnded.status, 206);
  assert.equal(openEnded.headers.get("Content-Range"), "bytes 7-9/10");
  assert.equal(await openEnded.text(), "789");

  const suffix = await callGet("a1", "bytes=-3");
  assert.equal(suffix.status, 206);
  assert.equal(suffix.headers.get("Content-Range"), "bytes 7-9/10");
  assert.equal(await suffix.text(), "789");
});

test("GET /speech/audio returns 416 for unsatisfiable byte ranges", async () => {
  storeSpeechAudio("speech/seek.mp3", Buffer.from("0123456789"));

  const res = await callGet("a1", "bytes=10-");

  assert.equal(res.status, 416);
  assert.equal(res.headers.get("Accept-Ranges"), "bytes");
  assert.equal(res.headers.get("Content-Range"), "bytes */10");
  assert.equal(res.headers.get("Content-Length"), "0");
});

test("GET /speech/audio returns 404 when storageKey is set but storage is unavailable", async () => {
  storeSpeechAudio("speech/abc123.mp3"); // storage returns null from getMediaStorage()
  const res = await callGet("a1");
  assert.equal(res.status, 404);
});

test("GET /speech/audio Cache-Control is private", async () => {
  const audioData = Buffer.from("x");
  storeSpeechAudio("speech/cache.mp3", audioData);
  const res = await callGet("a1");
  assert.equal(res.status, 200);
  const cc = res.headers.get("Cache-Control") ?? "";
  assert.ok(cc.includes("private"), `Cache-Control should contain 'private', got: ${cc}`);
});

test("GET /speech/audio sets Content-Length header", async () => {
  const audioData = Buffer.from("length-check-bytes");
  storeSpeechAudio("speech/length.mp3", audioData);
  const res = await callGet("a1");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Length"), String(audioData.byteLength));
});
