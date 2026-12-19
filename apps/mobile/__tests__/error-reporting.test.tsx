import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ApiError, CLIENT_HEADER } from "@readwise/contracts";
import {
  FATAL_REPORT_WAIT_MS,
  installGlobalErrorHandler,
  installRejectionTracker,
  reportAppError,
  resetErrorReporting,
  resetGlobalErrorHandler,
} from "@/lib/error-reporting";
import { RecoveryScreen } from "@/ui/RecoveryScreen";
import { clientTag } from "@/config";

type Sent = { url: string; headers: Record<string, string>; body: { message: string; source: string; stack?: string } };
let sent: Sent[] = [];
let nextId = 0;

beforeEach(() => {
  sent = [];
  nextId = 0;
  resetErrorReporting();
  global.fetch = jest.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    nextId += 1;
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "x-request-id": `abcdef0${nextId}-1111-4111-8111-111111111111` } });
  }) as unknown as typeof fetch;
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

function boom(message = "Cannot read 'the learner typed this'"): Error {
  const error = new TypeError(message);
  error.stack = `TypeError: ${message}\n    at ArticleScreen (index.android.bundle:1:2345)`;
  return error;
}

test("a report carries the error name, a stack, and the client tag, never the message", async () => {
  const reference = await reportAppError(boom(), "app.render");
  expect(reference).toBe("abcdef01-1111-4111-8111-111111111111");
  expect(sent).toHaveLength(1);
  expect(sent[0]!.url).toMatch(/\/api\/v1\/client-errors$/);
  expect(sent[0]!.body.message).toBe("TypeError");
  expect(sent[0]!.body.source).toBe("app.render");
  expect(JSON.stringify(sent[0]!.body.stack)).toContain("index.android.bundle");
  expect(sent[0]!.headers[CLIENT_HEADER]).toBe(clientTag());
});

test("the same error is reported once per session, and reports are capped", async () => {
  const first = reportAppError(boom(), "app.uncaught");
  const again = reportAppError(boom(), "app.uncaught");
  expect(again).toBe(first);
  for (let i = 0; i < 30; i++) void reportAppError(boom(`error ${i}`), "app.uncaught");
  for (let i = 0; i < 30; i++) {
    const error = new Error("x");
    error.stack = `at frame${i} (bundle:1:${i})`;
    void reportAppError(error, "app.uncaught");
  }
  await first;
  expect(sent.length).toBe(20);
});

test("a report that cannot be sent resolves without a reference", async () => {
  global.fetch = jest.fn(async () => {
    throw new TypeError("Network request failed");
  }) as unknown as typeof fetch;
  await expect(reportAppError(boom(), "app.render")).resolves.toBeUndefined();
});

test("the global handler reports and then chains to the previous handler", async () => {
  jest.useFakeTimers();
  try {
    resetGlobalErrorHandler();
    const previous = jest.fn();
    let handler: ((error: unknown, isFatal?: boolean) => void) | undefined;
    installGlobalErrorHandler({ getGlobalHandler: () => previous, setGlobalHandler: (next) => (handler = next) });
    installGlobalErrorHandler({ getGlobalHandler: () => previous, setGlobalHandler: () => { throw new Error("installed twice"); } });

    const uncaught = boom("first");
    handler!(uncaught, false);
    expect(previous).toHaveBeenCalledWith(uncaught, false);
    expect(sent[0]!.body.source).toBe("app.uncaught");

    global.fetch = jest.fn(() => new Promise<Response>(() => undefined)) as unknown as typeof fetch;
    const fatal = boom("fatal");
    handler!(fatal, true);
    expect(previous).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(FATAL_REPORT_WAIT_MS);
    expect(previous).toHaveBeenLastCalledWith(fatal, true);
  } finally {
    jest.useRealTimers();
    resetGlobalErrorHandler();
  }
});

test("the recovery screen reports the error, shows its reference, and retries", async () => {
  const retry = jest.fn(async () => undefined);
  await render(<RecoveryScreen error={boom()} retry={retry} />);
  expect(screen.getByText("Something went wrong")).toBeOnTheScreen();
  expect(await screen.findByText("Reference: abcdef01")).toBeOnTheScreen();
  expect(sent[0]!.body.source).toBe("app.render");
  await fireEvent.press(screen.getByText("Try again"));
  expect(retry).toHaveBeenCalled();
});

test("a server error keeps its own request's reference", async () => {
  await render(<RecoveryScreen error={new ApiError(500, "Internal server error", "5e5e5e5e-0000-4000-8000-000000000000")} retry={async () => undefined} />);
  expect(screen.getByText("Reference: 5e5e5e5e")).toBeOnTheScreen();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(screen.getByText("Reference: 5e5e5e5e")).toBeOnTheScreen();
});

test("unhandled promise rejections are reported in release builds only", async () => {
  let onUnhandled: ((id: number, error: unknown) => void) | undefined;
  const hermes = { enablePromiseRejectionTracker: jest.fn((options: { onUnhandled: (id: number, error: unknown) => void }) => (onUnhandled = options.onUnhandled)) };
  expect(installRejectionTracker(hermes, true)).toBe(false);
  expect(hermes.enablePromiseRejectionTracker).not.toHaveBeenCalled();
  expect(installRejectionTracker(undefined, false)).toBe(false);

  expect(installRejectionTracker(hermes, false)).toBe(true);
  onUnhandled!(1, boom("rejected"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(sent[0]!.body.source).toBe("app.rejection");
  expect(sent[0]!.body.message).toBe("TypeError");
});
