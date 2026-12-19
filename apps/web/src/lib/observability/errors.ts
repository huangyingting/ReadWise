/**
 * Backend-agnostic error aggregation (RW-033).
 *
 * A single seam — {@link captureError} — that every server/worker/client error
 * path funnels through. It:
 *   - computes a stable {@link fingerprint} (name + controlled machine reason
 *     + top stack location) so the same error groups together across
 *     occurrences,
 *   - enriches with release/version, environment, route, request id and (when
 *     safe) user id, pulling the request id from the ambient logger context,
 *   - REDACTS content: it never logs article text, selected text, or prompts,
 *     and scrubs obvious PII/secret-looking values from the supplied context,
 *   - increments a low-cardinality metric, and
 *   - fires a pluggable high-frequency/high-severity ALERT hook past a
 *     threshold.
 *
 * It is provider-agnostic: the DEFAULT sink writes a structured `error.captured`
 * log line (so errors land in the same searchable logs as everything else) and
 * a real provider (Sentry/OTLP/etc.) can be plugged in via {@link setErrorSink}
 * without touching any call site. NO provider dependency is hard-added.
 *
 * Part of the observability package (REF-053). This is the canonical
 * implementation.
 */
import { createLogger, getRequestContext } from "./logger";
import { controlledErrorName, controlledMachineReason } from "./error-policy";
import { isSensitiveMetadataKey, redactSensitiveValue } from "@/lib/security/redaction";
import { recordErrorCaptured } from "@/lib/metrics";
import {
  appVersion,
  errorAlertThreshold,
  errorReportingProvider,
} from "@/lib/runtime-config/observability";

const log = createLogger("errors");

export type ErrorSource = "server" | "client" | "worker" | "unknown";
export type ErrorSeverity = "fatal" | "error" | "warning" | "info";

/** Caller-supplied context. Values are scrubbed before they are ever logged. */
export type ErrorContext = {
  source?: ErrorSource;
  severity?: ErrorSeverity;
  /** Controlled, content-free machine code used for grouping and diagnostics. */
  machineReason?: string;
  /** Route group (low cardinality) the error occurred on, when known. */
  route?: string;
  /** Override the request id (defaults to the ambient logger context). */
  requestId?: string;
  /** User id — included only because it is an opaque id, never PII. */
  userId?: string;
  /** Arbitrary low-risk extra fields; scrubbed for PII/secret-looking values. */
  extra?: Record<string, unknown>;
};

/** The normalized, redacted record handed to a sink + returned to callers. */
export type CapturedError = {
  fingerprint: string;
  name: string;
  message: string;
  stack?: string;
  source: ErrorSource;
  severity: ErrorSeverity;
  route?: string;
  requestId?: string;
  userId?: string;
  /** Calling client and app version, from the request context (#1344). */
  client?: string;
  appVersion?: string;
  release: string;
  environment: string;
  /** How many times this fingerprint has been seen this process lifetime. */
  occurrences: number;
  /** True when this occurrence crossed the alert threshold. */
  alert: boolean;
  extra?: Record<string, unknown>;
  timestamp: string;
};

/** A pluggable error sink. The default writes a structured log + metric. */
export type ErrorSink = (record: CapturedError) => void;

/** A pluggable alert hook fired when a fingerprint is frequent/high severity. */
export type AlertHook = (record: CapturedError) => void;

// ---- redaction -----------------------------------------------------------

// isSensitiveMetadataKey and redactSensitiveValue are provided by @/lib/security/redaction.
// They cover the superset of all previously per-module sensitive-key lists.

/**
 * Scrub an arbitrary `extra` bag: drop sensitive keys entirely, mask strings,
 * cap value length, and never recurse into nested objects (replace with a
 * placeholder) so we cannot accidentally serialize a large content payload.
 */
export function scrubContext(
  extra: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!extra) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(extra)) {
    if (isSensitiveMetadataKey(key)) {
      out[key] = "[redacted]";
      continue;
    }
    if (value === null || value === undefined) {
      out[key] = value;
    } else if (typeof value === "string") {
      out[key] = redactSensitiveValue(value).slice(0, 200);
    } else if (typeof value === "number" || typeof value === "boolean") {
      out[key] = value;
    } else {
      // Never serialize nested structures — could carry content.
      out[key] = "[object]";
    }
  }
  return out;
}

// ---- fingerprinting ------------------------------------------------------

function normalizeMessage(message: string): string {
  return redactSensitiveValue(message)
    // Collapse digits + hex ids so "article abc123 failed" groups with "def456".
    .replace(/0x[0-9a-f]+/gi, "0x*")
    .replace(/\b[0-9a-f]{8,}\b/gi, "*")
    .replace(/\d+/g, "*")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

/** Extract only the top stack-frame filename, never the exception prose/path. */
function topFrame(stack: string | undefined): string {
  if (!stack) return "";
  for (const rawLine of stack.split("\n")) {
    const line = rawLine.trim();
    if (!line.startsWith("at ")) continue;
    const location = line.match(
      /(?:file:\/\/)?(?:[A-Za-z]:)?[^()\s]*[\\/]([^\\/():\s]+):\d+:\d+\)?$/,
    );
    if (location?.[1]) return `at ${location[1]}`.slice(0, 200);
  }
  return "";
}

/**
 * Stable group key: error name + normalized message + top stack frame. Numbers
 * and ids are masked in the message so occurrences with varying ids collapse.
 */
export function fingerprint(error: { name?: string; message?: string; stack?: string }): string {
  const name = controlledErrorName(error.name);
  const message = normalizeMessage(error.message || "");
  const frame = topFrame(error.stack);
  return `${name}|${message}|${frame}`;
}

// ---- sinks + alert hook --------------------------------------------------

/** Counts occurrences per fingerprint for the alert threshold (this process). */
const occurrenceCounts = new Map<string, number>();

/**
 * The default sink: one structured `error.captured` log line. Exported so a
 * persistent sink (`error-store.ts`) can keep logging while it also stores.
 */
export const logErrorRecord: ErrorSink = (record) => {
  log.error("error.captured", {
    fingerprint: record.fingerprint,
    errorName: record.name,
    errorMessage: record.message,
    errorLocation: record.stack,
    source: record.source,
    severity: record.severity,
    route: record.route,
    userId: record.userId,
    release: record.release,
    environment: record.environment,
    occurrences: record.occurrences,
    provider: errorReportingProvider(),
    ...record.extra,
  });
};

const defaultAlertHook: AlertHook = (record) => {
  log.error("error.alert", {
    fingerprint: record.fingerprint,
    errorName: record.name,
    severity: record.severity,
    occurrences: record.occurrences,
    threshold: errorAlertThreshold(),
    route: record.route,
  });
};

/**
 * The sink is process-wide, held on `globalThis`: Next.js bundles
 * `instrumentation.ts` (which installs the durable sink, #1340) separately from
 * route handlers, so each bundle gets its own copy of this module and a
 * module-level variable set in one would not be seen by the other.
 */
const SINK_KEY = Symbol.for("readwise.observability.errorSink");
type SinkHolder = { [SINK_KEY]?: ErrorSink };

function activeSink(): ErrorSink {
  return (globalThis as SinkHolder)[SINK_KEY] ?? logErrorRecord;
}

let activeAlertHook: AlertHook = defaultAlertHook;

/**
 * Replace the error sink (e.g. forward to Sentry/OTLP). Returns a restore
 * function. The default writes a structured `error.captured` log + metric.
 */
export function setErrorSink(sink: ErrorSink): () => void {
  const holder = globalThis as SinkHolder;
  const previous = holder[SINK_KEY];
  holder[SINK_KEY] = sink;
  return () => {
    holder[SINK_KEY] = previous;
  };
}

/** Replace the high-frequency/high-severity alert hook. Returns a restore fn. */
export function setAlertHook(hook: AlertHook): () => void {
  const previous = activeAlertHook;
  activeAlertHook = hook;
  return () => {
    activeAlertHook = previous;
  };
}

/** Clears per-fingerprint occurrence counters (used by tests). */
export function resetErrorReporting(): void {
  occurrenceCounts.clear();
}

function shouldAlert(record: Omit<CapturedError, "alert">): boolean {
  if (record.severity === "fatal") return true;
  return record.occurrences >= errorAlertThreshold();
}

function toError(error: unknown): Error {
  return error instanceof Error
    ? error
    : new Error(typeof error === "string" ? error : "Non-error thrown");
}

function recordCaptureMetric(record: CapturedError): void {
  try {
    recordErrorCaptured({
      source: record.source,
      severity: record.severity,
      alert: record.alert,
    });
  } catch {
    // metrics must never break capture
  }
}

function sendToSink(record: CapturedError): void {
  try {
    activeSink()(record);
  } catch {
    // a broken sink must never mask the original error
  }
}

function sendAlert(record: CapturedError): void {
  try {
    activeAlertHook(record);
  } catch {
    // alerting is best-effort
  }
}

// ---- capture -------------------------------------------------------------

/**
 * Capture an error: group it, enrich + redact it, emit it to the active sink,
 * increment the metric, and fire the alert hook when warranted. NEVER throws —
 * a failure inside reporting must not mask the original error.
 */
export function captureError(
  error: unknown,
  context: ErrorContext = {},
): CapturedError {
  const err = toError(error);
  const ambient = getRequestContext();
  const name = controlledErrorName(err.name);
  const message = controlledMachineReason(context.machineReason);
  const safeStack = topFrame(err.stack) || undefined;
  const print = fingerprint({ name, message, stack: err.stack });
  const occurrences = (occurrenceCounts.get(print) ?? 0) + 1;
  occurrenceCounts.set(print, occurrences);

  const base: Omit<CapturedError, "alert"> = {
    fingerprint: print,
    name,
    message,
    stack: safeStack,
    source: context.source ?? "unknown",
    severity: context.severity ?? "error",
    route: context.route ?? ambient?.path,
    requestId: context.requestId ?? ambient?.requestId,
    userId: context.userId ?? ambient?.userId,
    client: ambient?.client,
    appVersion: ambient?.appVersion,
    release: appVersion(),
    environment: process.env.NODE_ENV ?? "development",
    occurrences,
    extra: scrubContext(context.extra),
    timestamp: new Date().toISOString(),
  };
  const alert = shouldAlert(base);
  const record: CapturedError = { ...base, alert };

  recordCaptureMetric(record);
  sendToSink(record);
  if (alert) {
    sendAlert(record);
  }
  return record;
}
