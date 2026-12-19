import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { openReadOnly, openReadWrite, type SqliteDatabase, type SqliteStatement } from "./db";
import { mapWithConcurrency } from "./concurrency";
import { translateArticleBlocks } from "./html-blocks";
import { recommendedPromptForCategory } from "./prompts";
import { persistedTranslationErrorCode, qaFlags } from "./translate-articles";
import { isMain, parseFlag, parsePositiveInt, parseString, registerShutdownSignals, runScript } from "../lib/cli";

type ArticleRow = { id: string; title: string; content: string; category: string | null };

export type ProviderWorkerOptions = {
  providerDir: string;
  provider?: string;
  baseUrl: string;
  model: string;
  concurrency: number;
  batchSize: number;
  retryDelayMs: number;
  signal: AbortSignal;
};

type WorkerDeps = {
  translate: typeof translateArticleBlocks;
  fetch: typeof fetch;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
};

const DEFAULT_DEPS: WorkerDeps = {
  translate: translateArticleBlocks,
  fetch,
  sleep: async (ms, signal) => { await sleep(ms, undefined, { signal }); },
};

function providerFiles(options: ProviderWorkerOptions): string[] {
  const files = readdirSync(options.providerDir)
    .filter((name) => /^[a-z0-9-]+\.db$/.test(name))
    .filter((name) => !options.provider || name === `${options.provider}.db`)
    .sort();
  if (!files.length) throw new Error("No matching provider databases");
  return files;
}

function remainingCount(db: SqliteDatabase): number {
  const row = db.prepare(
    `SELECT count(*) AS count FROM Article a
     WHERE NOT EXISTS (
       SELECT 1 FROM Translation t WHERE t.articleId=a.id AND t.targetLang='zh-CN'
     )`,
  ).get() as { count: number };
  return row.count;
}

export function countRemaining(options: ProviderWorkerOptions): number {
  return providerFiles(options).reduce((total, name) => {
    const db = openReadOnly(join(options.providerDir, name));
    try {
      return total + remainingCount(db);
    } finally {
      db.close();
    }
  }, 0);
}

function servesModel(value: unknown, model: string): boolean {
  if (!value || typeof value !== "object" || !("data" in value) || !Array.isArray(value.data)) {
    return false;
  }
  return value.data.some(
    (entry: unknown) => entry && typeof entry === "object" && "id" in entry && entry.id === model,
  );
}

export async function waitForVllm(
  options: ProviderWorkerOptions,
  deps: WorkerDeps = DEFAULT_DEPS,
): Promise<void> {
  const healthUrl = `${options.baseUrl.replace(/\/v1\/?$/, "")}/health`;
  while (!options.signal.aborted) {
    try {
      const signal = AbortSignal.any([options.signal, AbortSignal.timeout(5_000)]);
      const health = await deps.fetch(healthUrl, { signal });
      if (health.ok) {
        const models = await deps.fetch(`${options.baseUrl}/models`, { signal });
        if (models.ok && servesModel(await models.json(), options.model)) return;
      }
    } catch {
      options.signal.throwIfAborted();
    }
    console.warn("provider_translation_vllm_not_ready");
    await deps.sleep(10_000, options.signal);
  }
  options.signal.throwIfAborted();
}

export function persistTranslation(
  db: SqliteDatabase,
  row: ArticleRow,
  content: string,
  model: string,
): boolean {
  const now = Date.now();
  const result = db.prepare(
    `INSERT INTO Translation (id,articleId,targetLang,content,model,createdAt,updatedAt)
     SELECT ?,id,'zh-CN',?,?,?,? FROM Article
     WHERE id=? AND title=? AND content=?
     ON CONFLICT(articleId,targetLang) DO NOTHING`,
  ).run(randomUUID(), content, model, now, now, row.id, row.title, row.content);
  return result.changes === 1;
}

type ProviderCursor = {
  provider: string;
  db: SqliteDatabase;
  cursor: string | null;
  exhausted: boolean;
  first: SqliteStatement;
  after: SqliteStatement;
};

function* pendingArticles(sources: ProviderCursor[], options: ProviderWorkerOptions) {
  let nextSource = 0;
  let remainingSources = sources.length;
  while (!options.signal.aborted) {
    const batch: Array<{ source: ProviderCursor; row: ArticleRow }> = [];
    while (batch.length < options.batchSize && remainingSources > 0) {
      const source = sources[nextSource]!;
      nextSource = (nextSource + 1) % sources.length;
      if (source.exhausted) continue;
      const row = (source.cursor === null
        ? source.first.get()
        : source.after.get(source.cursor)) as ArticleRow | undefined;
      if (!row) {
        source.exhausted = true;
        remainingSources--;
        continue;
      }
      source.cursor = row.id;
      batch.push({ source, row });
    }
    if (!batch.length) return;
    for (const item of batch) {
      if (options.signal.aborted) return;
      yield item;
    }
  }
}

export async function runProviderWorker(
  options: ProviderWorkerOptions,
  deps: WorkerDeps = DEFAULT_DEPS,
): Promise<{ translated: number; remaining: number }> {
  for (const value of [options.concurrency, options.batchSize, options.retryDelayMs]) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error("Invalid worker bounds");
  }
  if (!options.model.trim() || !/^https?:\/\/.+\/v1$/.test(options.baseUrl)) {
    throw new Error("Invalid vLLM configuration");
  }
  let translated = 0;
  while (!options.signal.aborted) {
    const before = countRemaining(options);
    console.log(`provider_translation_pass remaining=${before}`);
    if (before === 0) return { translated, remaining: 0 };
    await waitForVllm(options, deps);
    const sources: ProviderCursor[] = [];
    const opened: SqliteDatabase[] = [];
    let completed = 0;
    let failed = 0;
    let deferred = 0;
    let settled = 0;
    let readiness = Promise.resolve();
    try {
      for (const name of providerFiles(options)) {
        const db = openReadWrite(join(options.providerDir, name));
        opened.push(db);
        const source: ProviderCursor = {
          provider: name.slice(0, -3), db, cursor: null, exhausted: false,
          first: db.prepare(
            `SELECT a.id,a.title,a.content,a.category FROM Article a
             WHERE NOT EXISTS (
               SELECT 1 FROM Translation t WHERE t.articleId=a.id AND t.targetLang='zh-CN'
             ) ORDER BY a.id LIMIT 1`,
          ),
          after: db.prepare(
            `SELECT a.id,a.title,a.content,a.category FROM Article a
             WHERE a.id > ? AND NOT EXISTS (
               SELECT 1 FROM Translation t WHERE t.articleId=a.id AND t.targetLang='zh-CN'
             ) ORDER BY a.id LIMIT 1`,
          ),
        };
        sources.push(source);
        db.pragma("foreign_keys = ON");
        db.pragma("busy_timeout = 30000");
      }
      await mapWithConcurrency(
        pendingArticles(sources, options),
        options.concurrency,
        async ({ source, row }, index) => {
          if (options.signal.aborted) return;
          if (index % options.batchSize === 0) readiness = waitForVllm(options, deps);
          await readiness;
          let result;
          try {
            result = await deps.translate(
              row.content,
              recommendedPromptForCategory(row.category).systemPrompt,
              { temperature: 0.2, signal: options.signal },
            );
          } catch (error) {
            if (options.signal.aborted) return;
            failed++;
            console.warn(
              `provider_translation_failed provider=${source.provider} code=${persistedTranslationErrorCode(error)}`,
            );
            return;
          }
          if (options.signal.aborted) return;
          const flags = qaFlags(result.content, row.content.length, result.sourceBlockCount);
          if (result.suspiciousBlockCount > 0) flags.push("suspicious-untranslated-block");
          if (flags.some((flag) => flag !== "suspicious-untranslated-block")) {
            deferred++;
            console.warn(
              `provider_translation_qa_deferred provider=${source.provider} flags=${flags.join(",")}`,
            );
            return;
          }
          if (persistTranslation(source.db, row, result.content, options.model)) {
            completed++;
            translated++;
          } else {
            deferred++;
            console.warn(`provider_translation_write_skipped provider=${source.provider}`);
          }
        },
        () => {
          settled++;
          if (settled % Math.min(options.batchSize, options.concurrency) !== 0) return;
          console.log(
            `provider_translation_progress processed=${settled} ` +
            `translated=${completed} failed=${failed} deferred=${deferred} totalTranslated=${translated}`,
          );
        },
      );
    } finally {
      for (const db of opened) db.close();
    }
    if (options.signal.aborted) break;
    const remaining = countRemaining(options);
    if (remaining === 0) {
      console.log(`provider_translation_complete translated=${translated} remaining=0`);
      return { translated, remaining: 0 };
    }
    console.warn(`provider_translation_retry remaining=${remaining}`);
    await deps.sleep(options.retryDelayMs, options.signal);
  }
  return { translated, remaining: countRemaining(options) };
}

export async function main(
  argv = process.argv.slice(2),
  deps: {
    run?: typeof runProviderWorker;
    register?: typeof registerShutdownSignals;
  } = {},
): Promise<number> {
  if (parseFlag(argv, "--help", "-h")) {
    console.log("Usage: provider-worker.ts [--db provider] [--concurrency 16] [--batch-size 64]");
    return 0;
  }
  const valueFlags = new Set(["--db", "--concurrency", "--batch-size"]);
  for (let index = 0; index < argv.length; index++) {
    if (!valueFlags.has(argv[index]!) || !argv[index + 1] || argv[index + 1]!.startsWith("--")) {
      throw new Error("Invalid provider worker arguments");
    }
    index++;
  }
  const controller = new AbortController();
  (deps.register ?? registerShutdownSignals)(controller, { info: console.log, warn: console.warn });
  const options: ProviderWorkerOptions = {
    providerDir: resolve(fileURLToPath(new URL("../../prisma/provider-dbs", import.meta.url))),
    provider: parseString(argv, "--db") ?? undefined,
    baseUrl: process.env.VLLM_BASE_URL ?? "http://127.0.0.1:8000/v1",
    model: process.env.VLLM_MODEL ?? "Qwen/Qwen3.6-27B",
    concurrency: parsePositiveInt(argv, "--concurrency", 16),
    batchSize: parsePositiveInt(argv, "--batch-size", 64),
    retryDelayMs: 60_000,
    signal: controller.signal,
  };
  try {
    const result = await (deps.run ?? runProviderWorker)(options);
    if (!controller.signal.aborted && result.remaining !== 0) return 1;
    return 0;
  } catch (error) {
    if (controller.signal.aborted) return 0;
    throw error;
  }
}

if (isMain(import.meta.url)) runScript(main, "provider_translation_worker_failed");
