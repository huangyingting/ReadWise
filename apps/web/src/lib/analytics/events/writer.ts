/**
 * Analytics event stream writer (REF-049).
 *
 * Provides best-effort, non-blocking event ingestion. `recordEvent` never
 * throws — an analytics write must never break the user action that emitted it.
 *
 * Design invariants (matching the AiInvocation/AuditLog ledger conventions):
 *   - METADATA ONLY. The `properties` payload is for small, non-sensitive
 *     metadata. It MUST NEVER contain article text, selected text, prompts,
 *     dictionary definitions, or PII. {@link sanitizeEventProperties} enforces
 *     this as a backstop before persistence.
 *   - BEST-EFFORT. Never throws; logs a warning and moves on on any failure.
 *     No-op when {@link analyticsEnabled} is false.
 *   - NON-FK REFERENCES. `userId`/`articleId` are plain string identifiers
 *     (NOT foreign keys) so an event survives user or article deletion and
 *     never cascades.
 *   - REQUEST-AWARE. `userId` and `client` (web, ios, android) default from the
 *     logger's request-scoped context so call sites don't have to thread them.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";
import { createLogger, getRequestContext } from "@/lib/observability/logger";
import { analyticsEnabled } from "@/lib/runtime-config/analytics";
import type { AnalyticsEventType } from "@/lib/analytics/events/catalog";
import { sanitizeEventProperties } from "@/lib/analytics/events/sanitize";
import { truncateStr } from "@/lib/utils/pure";

const logger = createLogger("analytics");

const MAX_TYPE_LEN = 80;
const MAX_ID_LEN = 200;
const CLIENTS = new Set(["web", "ios", "android", "other"]);

/** Metadata-only event input. No free-text content is ever accepted. */
export type AnalyticsEventInput = {
  type: AnalyticsEventType | string;
  /** Defaults from the request-scoped logger context when omitted. */
  userId?: string | null;
  anonymousId?: string | null;
  articleId?: string | null;
  sessionId?: string | null;
  /** Calling client; defaults from the request context (#1346). */
  client?: string | null;
  /** Small, non-sensitive metadata only (sanitized before persistence). */
  properties?: Record<string, unknown> | null;
  /** When the event happened (defaults to now). */
  occurredAt?: Date;
};

/** Minimal prisma surface the writer needs (composable with $transaction). */
export type AnalyticsClient = Pick<Prisma.TransactionClient, "analyticsEvent">;

function normalizeOptionalId(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed ? truncateStr(trimmed, MAX_ID_LEN) : null;
}

function normalizeEventType(type: AnalyticsEventInput["type"]): string {
  return truncateStr(type || "unknown", MAX_TYPE_LEN);
}

function resolveUserId(inputUserId: string | null | undefined): string | null {
  return (
    normalizeOptionalId(inputUserId) ??
    normalizeOptionalId(getRequestContext()?.userId) ??
    null
  );
}

/**
 * The calling client: explicit, else the request context's (API routes set it;
 * jobs have none). Without any request context inside the Next server, the
 * event comes from a page render or server action, which only the web app
 * makes. The worker and CLI scripts run outside Next and record no client.
 */
function resolveClient(inputClient: string | null | undefined): string | null {
  const context = getRequestContext();
  const inNextServer = process.env.NEXT_RUNTIME === "nodejs";
  const client = inputClient ?? context?.client ?? (!context && inNextServer ? "web" : null);
  return client && CLIENTS.has(client) ? client : null;
}

/**
 * Persists one product analytics event (best-effort, metadata only). Never
 * throws — a write failure must never break the emitting user action. No-op
 * when {@link analyticsEnabled} is false (e.g. unit tests without opt-in).
 *
 * `userId` falls back to the request-scoped logger context so call sites inside
 * an authenticated request don't have to thread it.
 */
export async function recordEvent(
  input: AnalyticsEventInput,
  client: AnalyticsClient = prisma,
): Promise<void> {
  if (!analyticsEnabled()) return;
  try {
    await client.analyticsEvent.create({
      data: {
        type: normalizeEventType(input.type),
        userId: resolveUserId(input.userId),
        anonymousId: normalizeOptionalId(input.anonymousId),
        articleId: normalizeOptionalId(input.articleId),
        sessionId: normalizeOptionalId(input.sessionId),
        client: resolveClient(input.client),
        properties: sanitizeEventProperties(input.properties) as Prisma.InputJsonValue,
        ...(input.occurredAt ? { occurredAt: input.occurredAt } : {}),
      },
    });
  } catch {
    // Best-effort: an analytics write must never break a user action.
    logger.warn("analytics.write_failed", {
      type: input.type,
      machineReason: "analytics_write_failed",
    });
  }
}

/** Window in which repeats of a "use" event by one learner on one article count once. */
export const ONCE_PER_ARTICLE_MS = 30 * 60_000;

/**
 * Records a "use" event at most once per learner, article, and
 * {@link ONCE_PER_ARTICLE_MS} (#1346), so an app that refetches an article or
 * quiz when it returns to the foreground does not inflate the count. Same
 * guarantees as {@link recordEvent}: best-effort and never throws.
 */
export async function recordEventOncePerArticle(
  input: AnalyticsEventInput & { articleId: string },
  client: AnalyticsClient = prisma,
  now: Date = new Date(),
): Promise<void> {
  if (!analyticsEnabled()) return;
  const userId = resolveUserId(input.userId);
  try {
    if (userId) {
      const recent = await client.analyticsEvent.findFirst({
        where: {
          type: normalizeEventType(input.type),
          userId,
          articleId: input.articleId,
          occurredAt: { gte: new Date(now.getTime() - ONCE_PER_ARTICLE_MS) },
        },
        select: { id: true },
      });
      if (recent) return;
    }
  } catch {
    // A failed lookup still records the event.
  }
  await recordEvent({ ...input, userId }, client);
}
