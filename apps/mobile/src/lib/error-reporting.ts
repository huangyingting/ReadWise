/**
 * App error reporting (#1345). Render errors (the root error boundary) and
 * uncaught JavaScript errors (the global handler) are reported to
 * `POST /api/v1/client-errors` with the app's client tag, so they land on the
 * admin Errors page next to server errors, tagged with platform and version.
 *
 * A report carries the error's name and a truncated stack only: never the
 * error message, which can quote article text or what the learner typed.
 * Reports are de-duplicated, capped per app session, never throw, and resolve
 * to the report's request id (the reference shown to the learner).
 */
import { CLIENT_HEADER, endpoints } from "@readwise/contracts";
import { API_BASE_URL, clientTag } from "@/config";

export type ErrorSource = "app.render" | "app.uncaught" | "app.fatal" | "app.rejection";

const MAX_REPORTS = 20;
const STACK_MAX_LENGTH = 8000;
const SEND_TIMEOUT_MS = 5_000;

const sent = new Map<string, Promise<string | undefined>>();

function errorParts(error: unknown): { name: string; stack?: string } {
  if (error instanceof Error) return { name: error.name || "Error", stack: error.stack?.slice(0, STACK_MAX_LENGTH) };
  return { name: typeof error };
}

async function send(source: ErrorSource, name: string, stack: string | undefined): Promise<string | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_BASE_URL}${endpoints.reportClientError.path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", [CLIENT_HEADER]: clientTag() },
      body: JSON.stringify({ message: name, source, stack }),
      signal: controller.signal,
    });
    return response.headers.get("x-request-id") ?? undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reports one error. The same error (source, name, and stack) is sent once per
 * session and repeats get the first report's reference; after
 * {@link MAX_REPORTS} distinct errors nothing more is sent.
 */
export function reportAppError(error: unknown, source: ErrorSource): Promise<string | undefined> {
  const { name, stack } = errorParts(error);
  const key = `${source}:${name}:${stack ?? ""}`.slice(0, 500);
  const existing = sent.get(key);
  if (existing) return existing;
  if (sent.size >= MAX_REPORTS) return Promise.resolve(undefined);
  const report = send(source, name, stack);
  sent.set(key, report);
  return report;
}

/** Forgets what was sent (tests). */
export function resetErrorReporting(): void {
  sent.clear();
}

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsLike = { getGlobalHandler: () => GlobalHandler; setGlobalHandler: (handler: GlobalHandler) => void };

/** How long a fatal error waits for its report before the default handler ends the app. */
export const FATAL_REPORT_WAIT_MS = 1_500;

let installed = false;

/**
 * Reports uncaught errors, then hands them to the previous handler (in a
 * release build that ends the app for a fatal error, so a fatal report gets
 * up to {@link FATAL_REPORT_WAIT_MS} to go out first). Installs once.
 */
export function installGlobalErrorHandler(
  errorUtils: ErrorUtilsLike | undefined = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils,
): void {
  if (installed || !errorUtils) return;
  installed = true;
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    const report = reportAppError(error, isFatal ? "app.fatal" : "app.uncaught");
    if (!isFatal) {
      previous(error, isFatal);
      return;
    }
    const wait = new Promise((resolve) => setTimeout(resolve, FATAL_REPORT_WAIT_MS));
    void Promise.race([report, wait]).finally(() => previous(error, isFatal));
  });
}

type RejectionTracker = {
  enablePromiseRejectionTracker?: (options: { allRejections: boolean; onUnhandled: (id: number, error: unknown) => void }) => void;
};

/**
 * Reports unhandled promise rejections, which React Native's global handler
 * never sees. Release builds only: in development React Native installs its
 * own tracker for the yellow-box warnings, and this would replace it.
 */
export function installRejectionTracker(
  hermes: RejectionTracker | undefined = (globalThis as { HermesInternal?: RejectionTracker }).HermesInternal,
  isDev: boolean = typeof __DEV__ !== "undefined" && __DEV__,
): boolean {
  if (isDev || !hermes?.enablePromiseRejectionTracker) return false;
  hermes.enablePromiseRejectionTracker({
    allRejections: true,
    onUnhandled: (_id, error) => void reportAppError(error, "app.rejection"),
  });
  return true;
}

/** Lets a test install the handler again. */
export function resetGlobalErrorHandler(): void {
  installed = false;
}
