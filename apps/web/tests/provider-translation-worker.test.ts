import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";
import { openReadOnly, openReadWrite } from "../scripts/translation-prompt-lab/db";
import {
  countRemaining,
  main,
  runProviderWorker,
  waitForVllm,
  type ProviderWorkerOptions,
} from "../scripts/translation-prompt-lab/provider-worker";
import { chatComplete, chatCompleteWithRetry } from "../scripts/translation-prompt-lab/vllm-client";

const TRANSLATION = "\u8fd9\u662f\u4e00\u6bb5\u5b8c\u6574\u7684\u4e2d\u6587\u7ffb\u8bd1\u5185\u5bb9";
const SOURCE = "<p>Private fixture English article for translation testing.</p>";

function fixture(t: { after: (fn: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), "readwise-provider-worker-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  const db = openReadWrite(file);
  db.exec(`
    CREATE TABLE Article (id TEXT PRIMARY KEY,title TEXT,content TEXT,category TEXT);
    CREATE TABLE Translation (
      id TEXT PRIMARY KEY,articleId TEXT NOT NULL,targetLang TEXT NOT NULL,
      content TEXT NOT NULL,model TEXT,createdAt DATETIME NOT NULL,updatedAt DATETIME NOT NULL,
      FOREIGN KEY(articleId) REFERENCES Article(id) ON DELETE CASCADE,
      UNIQUE(articleId,targetLang)
    );
  `);
  for (const id of ["a", "b", "c"]) {
    db.prepare("INSERT INTO Article VALUES (?,?,?,?)").run(id, "Private fixture title", SOURCE, "science");
  }
  db.prepare("INSERT INTO Translation VALUES (?,?,?,?,?,?,?)").run(
    "cached", "a", "zh-CN", "Existing cached body", "old-model", 1, 2,
  );
  db.close();
  const options: ProviderWorkerOptions = {
    providerDir: dir,
    baseUrl: "http://127.0.0.1:8000/v1",
    model: "fixture-model",
    concurrency: 2,
    batchSize: 1,
    retryDelayMs: 1,
    signal: new AbortController().signal,
  };
  return { file, options };
}

function result(content = TRANSLATION, suspiciousBlockCount = 0) {
  return {
    content,
    sourceBlockCount: 1,
    chunkCount: 1,
    repairedChunkCount: 0,
    suspiciousBlockCount,
  };
}

const readyFetch: typeof fetch = async (input) =>
  String(input).endsWith("/models")
    ? Response.json({ data: [{ id: "fixture-model" }] })
    : new Response(null, { status: 200 });

test("worker starts eight articles across providers without waiting for a blocked first provider", async (t) => {
  const { file, options } = fixture(t);
  const secondFile = join(options.providerDir, "z-provider.db");
  copyFileSync(file, secondFile);
  const first = openReadWrite(file);
  first.prepare("DELETE FROM Article WHERE id='c'").run();
  first.close();
  const second = openReadWrite(secondFile);
  for (const id of ["d", "e", "f", "g", "h"]) {
    second.prepare("INSERT INTO Article VALUES (?,?,?,?)").run(
      id, "Private fixture title", SOURCE, "science",
    );
  }
  second.close();
  t.mock.method(console, "log", () => undefined);
  const controller = new AbortController();
  let started = 0;
  let signalAllStarted: () => void = () => undefined;
  const allStarted = new Promise<void>((resolve) => { signalAllStarted = resolve; });
  const pending = runProviderWorker(
    { ...options, concurrency: 8, batchSize: 8, signal: controller.signal },
    {
      fetch: readyFetch,
      sleep: async () => undefined,
      translate: async (_html, _prompt, request) => {
        started++;
        if (started === 8) signalAllStarted();
        await sleep(60_000, undefined, { signal: request?.signal });
        return result();
      },
    },
  );
  try {
    const filled = await Promise.race([
      allStarted.then(() => true),
      sleep(500).then(() => false),
    ]);
    assert.equal(filled, true, `Only ${started} of eight article jobs started`);
  } finally {
    controller.abort();
    await pending;
  }
});

test("worker refills available slots beyond the first batch while one article remains blocked", async (t) => {
  const { file, options } = fixture(t);
  const db = openReadWrite(file);
  for (let index = 0; index < 14; index++) {
    db.prepare("INSERT INTO Article VALUES (?,?,?,?)").run(
      `d${String(index).padStart(2, "0")}`, "Private fixture title", SOURCE, "science",
    );
  }
  db.close();
  t.mock.method(console, "log", () => undefined);
  const controller = new AbortController();
  let started = 0;
  let signalAllStarted: () => void = () => undefined;
  const allStarted = new Promise<void>((resolve) => { signalAllStarted = resolve; });
  const pending = runProviderWorker(
    { ...options, concurrency: 8, batchSize: 8, signal: controller.signal },
    {
      fetch: readyFetch,
      sleep: async () => undefined,
      translate: async (_html, _prompt, request) => {
        started++;
        if (started === 16) signalAllStarted();
        if (started === 1) await sleep(60_000, undefined, { signal: request?.signal });
        return result();
      },
    },
  );
  try {
    const filled = await Promise.race([
      allStarted.then(() => true),
      sleep(500).then(() => false),
    ]);
    assert.equal(filled, true, `Only ${started} of sixteen article jobs started`);
  } finally {
    controller.abort();
    await pending;
  }
});

test("worker rotates providers even when the buffer holds only one article", async (t) => {
  const { file, options } = fixture(t);
  const secondFile = join(options.providerDir, "z-provider.db");
  copyFileSync(file, secondFile);
  const first = openReadWrite(file);
  for (let index = 0; index < 14; index++) {
    first.prepare("INSERT INTO Article VALUES (?,?,?,?)").run(
      `d${String(index).padStart(2, "0")}`, "Private fixture title", SOURCE, "science",
    );
  }
  first.close();
  const secondSource = "<p>Second provider private English fixture.</p>";
  const second = openReadWrite(secondFile);
  second.prepare("UPDATE Article SET content=?").run(secondSource);
  second.close();
  t.mock.method(console, "log", () => undefined);
  const controller = new AbortController();
  const started: string[] = [];
  let signalAllStarted: () => void = () => undefined;
  const allStarted = new Promise<void>((resolve) => { signalAllStarted = resolve; });
  const pending = runProviderWorker(
    { ...options, concurrency: 8, batchSize: 1, signal: controller.signal },
    {
      fetch: readyFetch,
      sleep: async () => undefined,
      translate: async (html, _prompt, request) => {
        started.push(html);
        if (started.length === 8) signalAllStarted();
        await sleep(60_000, undefined, { signal: request?.signal });
        return result();
      },
    },
  );
  try {
    await Promise.race([allStarted, sleep(500)]);
    assert.equal(started.length, 8);
    assert.equal(started[0], SOURCE);
    assert.equal(started[1], secondSource);
  } finally {
    controller.abort();
    await pending;
  }
});

test("worker pages only missing translations, preserves articles and existing caches, and resumes idempotently", async (t) => {
  const { file, options } = fixture(t);
  const logs: string[] = [];
  t.mock.method(console, "log", (message: string) => logs.push(message));
  let calls = 0;
  const deps = {
    fetch: readyFetch,
    sleep: async () => { throw new Error("No retry expected"); },
    translate: async (_html: string, _prompt: string, request?: { signal?: AbortSignal }) => {
      calls++;
      assert.equal(request?.signal, options.signal);
      return result();
    },
  };
  assert.equal(countRemaining(options), 2);
  assert.deepEqual(await runProviderWorker(options, deps), { translated: 2, remaining: 0 });
  assert.equal(calls, 2);
  const db = openReadOnly(file);
  assert.deepEqual(db.prepare("SELECT count(*) AS n FROM Article").get(), { n: 3 });
  assert.deepEqual(db.prepare("SELECT title,content FROM Article WHERE id='b'").get(), {
    title: "Private fixture title", content: SOURCE,
  });
  assert.deepEqual(db.prepare("SELECT content,model,createdAt,updatedAt FROM Translation WHERE articleId='a'").get(), {
    content: "Existing cached body", model: "old-model", createdAt: 1, updatedAt: 2,
  });
  const saved = db.prepare("SELECT content,model,createdAt FROM Translation WHERE articleId='b'").get() as {
    content: string; model: string; createdAt: number;
  };
  assert.equal(saved.content, TRANSLATION);
  assert.equal(saved.model, "fixture-model");
  assert.equal(typeof saved.createdAt, "number");
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  db.close();
  assert.deepEqual(await runProviderWorker(options, deps), { translated: 0, remaining: 0 });
  assert.equal(calls, 2);
  assert.ok(!logs.join("\n").includes("Private fixture"));
  assert.ok(!logs.join("\n").includes(TRANSLATION));
});

test("worker retries failed and QA-rejected rows without starving later pages or persisting raw errors", async (t) => {
  const { options } = fixture(t);
  const logs: string[] = [];
  t.mock.method(console, "log", () => undefined);
  t.mock.method(console, "warn", (message: string) => logs.push(message));
  let calls = 0;
  let sleeps = 0;
  const answer = await runProviderWorker(options, {
    fetch: readyFetch,
    sleep: async () => { sleeps++; },
    translate: async () => {
      calls++;
      if (calls === 1) throw new Error("Private provider response");
      if (calls === 2) return result("Untranslated English response");
      return result();
    },
  });
  assert.deepEqual(answer, { translated: 2, remaining: 0 });
  assert.equal(calls, 4);
  assert.equal(sleeps, 1);
  assert.match(logs.join("\n"), /code=translation_failed/);
  assert.match(logs.join("\n"), /qa_deferred/);
  assert.ok(!logs.join("\n").includes("Private provider response"));
});

test("worker accepts suspicious-untranslated-block as the sole flag", async (t) => {
  const { options } = fixture(t);
  t.mock.method(console, "log", () => undefined);
  const answer = await runProviderWorker(options, {
    fetch: readyFetch,
    sleep: async () => undefined,
    translate: async () => result(TRANSLATION, 1),
  });
  assert.deepEqual(answer, { translated: 2, remaining: 0 });
});

test("worker atomically rejects stale source content and preserves concurrent translations", async (t) => {
  const { file, options } = fixture(t);
  t.mock.method(console, "log", () => undefined);
  t.mock.method(console, "warn", () => undefined);
  let calls = 0;
  const answer = await runProviderWorker(options, {
    fetch: readyFetch,
    sleep: async () => undefined,
    translate: async () => {
      calls++;
      const db = openReadWrite(file);
      try {
        if (calls === 1) {
          db.prepare("UPDATE Article SET content=? WHERE id='b'").run(SOURCE + "<p>Changed source.</p>");
        } else if (calls === 2) {
          db.prepare("INSERT INTO Translation VALUES (?,?,?,?,?,?,?)").run(
            "concurrent", "c", "zh-CN", "Concurrent cached body", "concurrent-model", 1, 2,
          );
        }
      } finally {
        db.close();
      }
      return result();
    },
  });
  assert.deepEqual(answer, { translated: 1, remaining: 0 });
  const db = openReadOnly(file);
  assert.equal((db.prepare("SELECT content FROM Translation WHERE articleId='c'").get() as { content: string }).content, "Concurrent cached body");
  assert.equal(calls, 3);
  db.close();
});

test("readiness waits for both health and the requested model before allowing translation", async (t) => {
  const { options } = fixture(t);
  t.mock.method(console, "warn", () => undefined);
  let checks = 0;
  let sleeps = 0;
  await waitForVllm(options, {
    translate: async () => result(),
    sleep: async () => { sleeps++; },
    fetch: async (input) => {
      if (String(input).endsWith("/health")) {
        checks++;
        if (checks === 1) throw new TypeError("Connection refused");
        if (checks === 2) return new Response(null, { status: 503 });
        return new Response(null, { status: 200 });
      }
      return Response.json({ data: [{ id: checks === 3 ? "wrong-model" : options.model }] });
    },
  });
  assert.equal(sleeps, 3);
  assert.equal(checks, 4);
});

test("readiness rejects malformed model inventories and pre-aborted signals", async (t) => {
  const { options } = fixture(t);
  t.mock.method(console, "warn", () => undefined);
  const replies = [null, { data: "invalid" }, { data: [null, {}, "invalid", { id: "wrong" }] }, { data: [{ id: options.model }] }];
  let checks = 0;
  await waitForVllm(options, {
    translate: async () => result(),
    sleep: async () => undefined,
    fetch: async (input) => {
      if (String(input).endsWith("/health")) return new Response(null, { status: 200 });
      return Response.json(replies[checks++]);
    },
  });
  assert.equal(checks, 4);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(waitForVllm({ ...options, signal: controller.signal }), { name: "AbortError" });
});

test("readiness and provider requests abort promptly without starting further retries", async (t) => {
  const { options } = fixture(t);
  t.mock.method(console, "warn", () => undefined);
  const controller = new AbortController();
  await assert.rejects(
    waitForVllm({ ...options, signal: controller.signal }, {
      translate: async () => result(),
      fetch: async () => { throw new TypeError("Unavailable"); },
      sleep: async () => { controller.abort(); controller.signal.throwIfAborted(); },
    }),
    { name: "AbortError" },
  );
  const requestController = new AbortController();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    calls++;
    return new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    });
  });
  const pending = chatCompleteWithRetry([], { signal: requestController.signal });
  requestController.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(calls, 1);
});

test("worker refuses invalid bounds and missing providers rather than reporting completion", async (t) => {
  const { options } = fixture(t);
  await assert.rejects(runProviderWorker({ ...options, batchSize: 0 }), /Invalid worker bounds/);
  await assert.rejects(runProviderWorker({ ...options, provider: "absent" }), /No matching provider databases/);
  await assert.rejects(runProviderWorker({ ...options, baseUrl: "bad" }), /Invalid vLLM configuration/);
});

test("worker CLI help is side-effect free and rejects unknown or incomplete arguments", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const previous = process.argv;
  try {
    process.argv = [process.execPath, "provider-worker.ts", "--help"];
    assert.equal(await main(), 0);
    process.argv = [process.execPath, "provider-worker.ts", "--unknown"];
    await assert.rejects(main(), /Invalid provider worker arguments/);
    process.argv = [process.execPath, "provider-worker.ts", "--db"];
    await assert.rejects(main(), /Invalid provider worker arguments/);
  } finally {
    process.argv = previous;
  }
});

test("worker CLI parses its options and returns failures or aborts without leaking errors", async (t) => {
  t.mock.method(console, "log", () => undefined);
  const seen: ProviderWorkerOptions[] = [];
  const deps = {
    register: () => undefined,
    run: async (options: ProviderWorkerOptions) => {
      seen.push(options);
      return { translated: 0, remaining: 1 };
    },
  };
  assert.equal(await main(["--db", "fixture", "--concurrency", "2", "--batch-size", "3"], deps), 1);
  assert.equal(seen[0]?.provider, "fixture");
  assert.equal(seen[0]?.concurrency, 2);
  assert.equal(seen[0]?.batchSize, 3);
  assert.equal(await main(["--db", "fixture"], { ...deps, run: async () => ({ translated: 1, remaining: 0 }) }), 0);
  await assert.rejects(main(["--db", "fixture"], { ...deps, run: async () => { throw new Error("failure"); } }), /failure/);
  assert.equal(await main(["--db", "fixture"], {
    register: (controller) => controller.abort(),
    run: async () => { throw new Error("aborted"); },
  }), 0);
});

test("vLLM service timeout accepts explicit configuration and rejects invalid timer bounds", async (t) => {
  const previous = process.env.VLLM_TIMEOUT_MS;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ choices: [{ message: { content: "Completed fixture" }, finish_reason: "stop" }] }),
  );
  try {
    for (const invalid of ["invalid", "0", "-1", "2147483648"]) {
      process.env.VLLM_TIMEOUT_MS = invalid;
      await assert.rejects(chatComplete([]), /Invalid vLLM request timeout/);
    }
    process.env.VLLM_TIMEOUT_MS = "600000";
    assert.equal((await chatComplete([])).text, "Completed fixture");
  } finally {
    if (previous === undefined) delete process.env.VLLM_TIMEOUT_MS;
    else process.env.VLLM_TIMEOUT_MS = previous;
  }
});
