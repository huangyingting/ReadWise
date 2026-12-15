/**
 * Unit tests for scripts/lib/cli.ts (REF-034).
 *
 * Covers the shared CLI runtime utilities: parseFlag, parseString,
 * parsePositiveInt, addUniqueFromCsv, warnUnknown, isMain, and the
 * parseArgs function exported from each migrated script (process, scrape,
 * worker, push-reminders).
 */
process.env.LOG_LEVEL = "error";

import { test, before, describe, mock } from "node:test";
import assert from "node:assert/strict";

// ── Stub heavy modules before any script imports ───────────────────────────

before(() => {
  mock.module("@/lib/database/prisma", { namedExports: { prisma: { $disconnect: async () => {} } } });
  mock.module("@/lib/processing/processor", {
    namedExports: {
      processArticle: async () => null,
      listUnprocessedArticleIds: async () => [],
    },
  });
  mock.module("@/lib/ai", { namedExports: { isAiConfigured: () => false, aiModelName: () => null } });
  mock.module("@/lib/speech", { namedExports: { isSpeechConfigured: () => false } });
  mock.module("@/lib/translation", {
    namedExports: { isSupportedLanguage: () => true },
  });
  mock.module("@/lib/jobs", {
    namedExports: { enqueueArticleProcess: async () => ({ id: "j1", status: "PENDING" }) },
  });
  mock.module("@/lib/scraper/providers", {
    namedExports: {
      PROVIDERS: [{ key: "huffpost", name: "HuffPost", hostnames: ["huffpost.com"] }],
      getProvider: () => null,
      providerForUrl: () => null,
    },
  });
  mock.module("@/lib/scraper/extract", { namedExports: { extractArticle: () => null } });
  mock.module("@/lib/scraper", {
    namedExports: {
      saveDraftArticle: async () => ({ status: "saved", id: "a1", article: {} }),
      scrapeAndSave: async () => ({ status: "saved", id: "a1", article: {} }),
      scrapeUrl: async () => null,
    },
  });
  mock.module("@/lib/scraper/discovery", {
    namedExports: { discoverProviderUrls: async () => [] },
  });
  mock.module("@/lib/scraper/sources", {
    namedExports: {
      isProviderEnabled: async () => false,
      recordCrawlRun: async () => {},
    },
  });
  mock.module("@/lib/observability/error-store", {
    namedExports: { registerPersistentErrorSink: () => () => undefined, flushErrorRecords: async () => 0 },
  });
  mock.module("@/lib/worker/heartbeat", {
    namedExports: { createWorkerHeartbeat: () => ({ activity: {}, start: async () => {}, stop: async () => {} }) },
  });
  mock.module("@/lib/worker", {
    namedExports: {
      generateWorkerId: () => "worker-test",
      runJobWorker: async () => {},
      createConsoleLogger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
    },
  });
  mock.module("@/lib/scraper/incremental/production-discovery", {
    namedExports: {
      fetchProductionDiscoveryPage: async () => ({
        items: [],
        continuation: null,
        boundaryReached: true,
      }),
    },
  });
  mock.module("@/lib/scraper/incremental/canary-registry", {
    namedExports: {
      syncCanaryDiscoverySources: async () => ({ synced: 3 }),
    },
  });
  mock.module("../scripts/lib/seed", {
    namedExports: {
      runSeed: async () => ({
        discovered: 0, saved: 0, duplicates: 0, enriched: 0, published: 0, failed: 0, articleIds: [],
      }),
      DEFAULT_SEED_LIMIT: 5,
    },
  });
  mock.module("@/lib/push/provider", {
    namedExports: {
      isPushConfigured: () => false,
    },
  });
  mock.module("@/lib/push/scheduler", {
    namedExports: {
      sendDueReminders: async () => ({ usersWithDue: 0, sent: 0, skipped: 0, suppressed: 0 }),
    },
  });
  mock.module("@/lib/push/assignment-reminders", {
    namedExports: {
      sendDueAssignmentReminders: async () => ({
        studentsWithDue: 0,
        sent: 0,
        skipped: 0,
        suppressed: 0,
      }),
    },
  });
  mock.module("@/lib/observability/logger", {
    namedExports: {
      createLogger: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
    },
  });
});

function captureExit() {
  let resolveExit!: (code: number) => void;
  const done = new Promise<number>((resolve) => {
    resolveExit = resolve;
  });
  return {
    done,
    exit: ((code = 0) => {
      resolveExit(code);
      return undefined as never;
    }) satisfies (code?: number) => never,
  };
}

function assertHelpAliases(parseArgs: (argv: string[]) => { help: boolean }) {
  assert.equal(parseArgs(["--help"]).help, true);
  assert.equal(parseArgs(["-h"]).help, true);
}

const TRANSLATE_LANGS = ["es", "fr"];

// ── Shared CLI helpers ─────────────────────────────────────────────────────

describe("parseFlag", async () => {
  const { parseFlag } = await import("../scripts/lib/cli");

  test("returns true when flag is present", () => {
    assert.equal(parseFlag(["--dry-run", "--other"], "--dry-run"), true);
  });

  test("returns false when flag is absent", () => {
    assert.equal(parseFlag(["--other"], "--dry-run"), false);
  });

  test("returns false for empty argv", () => {
    assert.equal(parseFlag([], "--help"), false);
  });

  test("matches any of multiple flag alternatives", () => {
    assert.equal(parseFlag(["-h"], "--help", "-h"), true);
    assert.equal(parseFlag(["--help"], "--help", "-h"), true);
    assert.equal(parseFlag(["--other"], "--help", "-h"), false);
  });
});

describe("parseString", async () => {
  const { parseString } = await import("../scripts/lib/cli");

  test("returns value following flag", () => {
    assert.equal(parseString(["--out", "report.json"], "--out"), "report.json");
  });

  test("returns null when flag is absent", () => {
    assert.equal(parseString(["--other", "val"], "--out"), null);
  });

  test("returns null when flag is last argument", () => {
    assert.equal(parseString(["--out"], "--out"), null);
  });

  test("returns empty string if next arg is empty string", () => {
    assert.equal(parseString(["--out", ""], "--out"), "");
  });
});

describe("parsePositiveInt", async () => {
  const { parsePositiveInt } = await import("../scripts/lib/cli");

  test("returns parsed value", () => {
    assert.equal(parsePositiveInt(["--limit", "10"], "--limit", 5), 10);
  });

  test("returns fallback when flag is absent", () => {
    assert.equal(parsePositiveInt(["--other"], "--limit", 5), 5);
  });

  test("returns minimum 1 when value is 0", () => {
    assert.equal(parsePositiveInt(["--limit", "0"], "--limit", 5), 5);
  });

  test("returns minimum 1 for non-numeric value", () => {
    assert.equal(parsePositiveInt(["--limit", "abc"], "--limit", 5), 5);
  });

  test("returns fallback when flag is last arg", () => {
    assert.equal(parsePositiveInt(["--limit"], "--limit", 5), 5);
  });
});

describe("addUniqueFromCsv", async () => {
  const { addUniqueFromCsv } = await import("../scripts/lib/cli");

  test("appends items from CSV", () => {
    const list: string[] = [];
    addUniqueFromCsv(list, "es,fr");
    assert.deepEqual(list, ["es", "fr"]);
  });

  test("deduplicates items", () => {
    const list: string[] = [];
    addUniqueFromCsv(list, "es,fr,es");
    assert.deepEqual(list, ["es", "fr"]);
  });

  test("does not duplicate items already in list", () => {
    const list = ["es"];
    addUniqueFromCsv(list, "es,fr");
    assert.deepEqual(list, ["es", "fr"]);
  });

  test("trims whitespace", () => {
    const list: string[] = [];
    addUniqueFromCsv(list, " es , fr ");
    assert.deepEqual(list, ["es", "fr"]);
  });

  test("ignores empty items", () => {
    const list: string[] = [];
    addUniqueFromCsv(list, ",es,,fr,");
    assert.deepEqual(list, ["es", "fr"]);
  });

  test("handles empty string", () => {
    const list: string[] = [];
    addUniqueFromCsv(list, "");
    assert.deepEqual(list, []);
  });
});

describe("warnUnknown", async () => {
  const { warnUnknown } = await import("../scripts/lib/cli");

  test("prints Unknown flag message to console.warn", () => {
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.join(" "));
    try {
      warnUnknown("--bogus");
      assert.equal(warnings.length, 1);
      assert.ok(warnings[0]?.includes("--bogus"), `expected --bogus in: ${warnings[0]}`);
    } finally {
      console.warn = original;
    }
  });
});

describe("isMain", async () => {
  const { isMain } = await import("../scripts/lib/cli");

  test("returns false for a URL that does not match argv[1]", () => {
    assert.equal(isMain("file:///some/other/script.ts"), false);
  });

  test("returns true when URL matches argv[1]", () => {
    // When Node.js runs a test file, process.argv[1] is the test file path,
    // so isMain(import.meta.url) is true in this context.
    assert.equal(isMain(import.meta.url), true);
  });

  test("returns false when the URL cannot be converted to a file path", () => {
    assert.equal(isMain("not-a-url"), false);
  });
});

describe("runCli", async () => {
  const { runCli } = await import("../scripts/lib/cli");

  test("disconnects Prisma and exits with the returned code", async () => {
    const calls: string[] = [];
    const { done, exit } = captureExit();

    runCli(async () => 42, {
      disconnect: async () => {
        calls.push("disconnect");
      },
      exit,
    });

    assert.equal(await done, 42);
    assert.deepEqual(calls, ["disconnect"]);
  });

  test("prints a controlled reason, disconnects Prisma, and exits 1 on rejection", async () => {
    const calls: string[] = [];
    const errors: unknown[][] = [];
    const expected = new Error("provider echoed private article text");
    const { done, exit } = captureExit();

    runCli(async () => {
      throw expected;
    }, {
      disconnect: async () => {
        calls.push("disconnect");
      },
      error: (...args) => errors.push(args),
      exit,
    });

    assert.equal(await done, 1);
    assert.deepEqual(calls, ["disconnect"]);
    assert.deepEqual(errors, [["cli_failed"]]);
  });

  test("reports a disconnect failure and exits 1 without retrying cleanup", async () => {
    const errors: unknown[][] = [];
    const expected = new Error("disconnect failed with credential detail");
    const { done, exit } = captureExit();
    let disconnectCalls = 0;

    runCli(async () => 0, {
      disconnect: async () => {
        disconnectCalls++;
        if (disconnectCalls === 1) throw expected;
      },
      error: (...args) => errors.push(args),
      exit,
    });

    assert.equal(await done, 1);
    assert.equal(disconnectCalls, 1);
    assert.deepEqual(errors, [["cli_cleanup_failed"]]);
  });
});

describe("runScript", async () => {
  const { runScript } = await import("../scripts/lib/cli");

  test("exits 0 when main returns void", async () => {
    const { done, exit } = captureExit();
    runScript(async () => {}, undefined, { exit });
    assert.equal(await done, 0);
  });

  test("exits with the returned numeric code", async () => {
    const { done, exit } = captureExit();
    runScript(async () => 9, undefined, { exit });
    assert.equal(await done, 9);
  });

  test("prints a controlled reason for unlabelled rejections", async () => {
    const errors: unknown[][] = [];
    const expected = new Error("script failure included private selected text");
    const { done, exit } = captureExit();

    runScript(async () => {
      throw expected;
    }, undefined, {
      error: (...args) => errors.push(args),
      exit,
    });

    assert.equal(await done, 1);
    assert.deepEqual(errors, [["script_failed"]]);
  });

  test("prints only the fixed label for labelled rejections", async () => {
    const errors: unknown[][] = [];
    const expected = new Error("provider returned a private prompt");
    const { done, exit } = captureExit();

    runScript(async () => {
      throw expected;
    }, "worker failed", {
      error: (...args) => errors.push(args),
      exit,
    });

    assert.equal(await done, 1);
    assert.deepEqual(errors, [["worker failed"]]);
  });
});

describe("registerShutdownSignals", async () => {
  const { registerShutdownSignals } = await import("../scripts/lib/cli");

  class ExitSignal extends Error {}

  test("aborts on first signal and forces exit on repeated signal", () => {
    const controller = new AbortController();
    const info: string[] = [];
    const warn: string[] = [];
    const exits: number[] = [];
    const handlers: Partial<Record<"SIGINT" | "SIGTERM", () => void>> = {};
    const runtime = {
      on: (event: "SIGINT" | "SIGTERM", listener: () => void) => {
        handlers[event] = listener;
        return runtime;
      },
      exit: ((code = 0) => {
        exits.push(code);
        throw new ExitSignal();
      }) satisfies (code?: number) => never,
    };

    registerShutdownSignals(controller, {
      info: (message) => info.push(message),
      warn: (message) => warn.push(message),
    }, runtime);

    assert.ok(handlers.SIGINT);
    assert.ok(handlers.SIGTERM);

    handlers.SIGINT?.();
    assert.equal(controller.signal.aborted, true);
    assert.deepEqual(info, ["received SIGINT — requesting cooperative shutdown…"]);
    assert.deepEqual(warn, []);
    assert.deepEqual(exits, []);

    assert.throws(() => handlers.SIGTERM?.(), ExitSignal);
    assert.deepEqual(warn, ["received SIGTERM again — forcing exit"]);
    assert.deepEqual(exits, [130]);
  });
});

// ── Script parseArgs ───────────────────────────────────────────────────────

describe("process.ts parseArgs", async () => {
  const { parseArgs } = await import("../scripts/process");

  test("defaults", () => {
    const args = parseArgs([]);
    assert.deepEqual(args, {
      ids: [],
      all: false,
      includePublished: false,
      limit: null,
      tts: false,
      translateLangs: [],
      enqueue: false,
      help: false,
    });
  });

  test("--all flag", () => {
    assert.equal(parseArgs(["--all"]).all, true);
  });

  test("--include-published flag", () => {
    assert.equal(parseArgs(["--include-published"]).includePublished, true);
  });

  test("--limit value", () => {
    assert.equal(parseArgs(["--limit", "3"]).limit, 3);
  });

  test("--tts flag", () => {
    assert.equal(parseArgs(["--tts"]).tts, true);
  });

  test("--enqueue flag", () => {
    assert.equal(parseArgs(["--enqueue"]).enqueue, true);
  });

  test("--translate accumulates comma-separated languages", () => {
    assert.deepEqual(parseArgs(["--translate", "es,fr"]).translateLangs, TRANSLATE_LANGS);
  });

  test("--help / -h sets help flag", () => {
    assertHelpAliases(parseArgs);
  });

  test("positional args become ids", () => {
    assert.deepEqual(parseArgs(["article-1", "article-2"]).ids, ["article-1", "article-2"]);
  });
});

describe("scrape.ts parseArgs", async () => {
  const { parseArgs } = await import("../scripts/scrape");

  test("defaults", () => {
    const args = parseArgs([]);
    assert.deepEqual(args, {
      urls: [],
      provider: null,
      all: false,
      limit: 5,
      file: null,
      fileUrl: null,
      dryRun: false,
      listProviders: false,
      help: false,
    });
  });

  test("--provider value", () => {
    assert.equal(parseArgs(["--provider", "huffpost"]).provider, "huffpost");
  });

  test("--all flag", () => {
    assert.equal(parseArgs(["--all"]).all, true);
  });

  test("--limit value", () => {
    assert.equal(parseArgs(["--limit", "10"]).limit, 10);
  });

  test("--dry-run flag", () => {
    assert.equal(parseArgs(["--dry-run"]).dryRun, true);
  });

  test("--list-providers flag", () => {
    assert.equal(parseArgs(["--list-providers"]).listProviders, true);
  });

  test("--help sets help flag", () => {
    assertHelpAliases(parseArgs);
  });

  test("positional args become urls", () => {
    assert.deepEqual(parseArgs(["https://example.com"]).urls, ["https://example.com"]);
  });
});

describe("worker.ts parseArgs", async () => {
  const { parseArgs } = await import("../scripts/worker");

  test("defaults", () => {
    const args = parseArgs([]);
    assert.deepEqual(args, {
      intervalMs: 5000,
      once: false,
      tts: false,
      translateLangs: [],
      lockTtlMs: 600000,
      help: false,
    });
  });

  test("--interval value", () => {
    assert.equal(parseArgs(["--interval", "1000"]).intervalMs, 1000);
  });

  test("--once flag", () => {
    assert.equal(parseArgs(["--once"]).once, true);
  });

  test("--tts flag", () => {
    assert.equal(parseArgs(["--tts"]).tts, true);
  });

  test("--translate value", () => {
    assert.deepEqual(parseArgs(["--translate", "es,fr"]).translateLangs, TRANSLATE_LANGS);
  });

  test("--lock-ttl value", () => {
    assert.equal(parseArgs(["--lock-ttl", "300000"]).lockTtlMs, 300000);
  });

  test("missing and invalid timing values preserve safe defaults", () => {
    assert.equal(parseArgs(["--interval"]).intervalMs, 5000);
    assert.equal(parseArgs(["--interval", "not-a-number"]).intervalMs, 5000);
    assert.equal(parseArgs(["--lock-ttl"]).lockTtlMs, 600000);
    assert.equal(parseArgs(["--lock-ttl", "not-a-number"]).lockTtlMs, 600000);
    assert.equal(parseArgs(["--lock-ttl", "0"]).lockTtlMs, 600000);
    assert.equal(parseArgs(["--lock-ttl", "59999"]).lockTtlMs, 600000);
    assert.equal(parseArgs(["--lock-ttl", "60000"]).lockTtlMs, 60000);
  });

  test("missing option values do not swallow following flags", () => {
    const args = parseArgs(["--interval", "--once", "--lock-ttl", "--tts", "--translate", "--help"]);
    assert.equal(args.intervalMs, 5000);
    assert.equal(args.lockTtlMs, 600000);
    assert.equal(args.once, true);
    assert.equal(args.tts, true);
    assert.deepEqual(args.translateLangs, []);
    assert.equal(args.help, true);
  });

  test("--help sets help flag", () => {
    assertHelpAliases(parseArgs);
  });
});

describe("push-reminders.ts parseArgs", async () => {
  const { parseArgs } = await import("../scripts/push-reminders");

  test("defaults", () => {
    assert.deepEqual(parseArgs([]), { dryRun: false, help: false });
  });

  test("--dry-run flag", () => {
    assert.equal(parseArgs(["--dry-run"]).dryRun, true);
  });

  test("--help / -h sets help flag", () => {
    assertHelpAliases(parseArgs);
  });
});
