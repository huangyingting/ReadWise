/**
 * A `globalThis.fetch` stub for client-side tests that call `/api/v1` through
 * the contract client. Records each request and answers with a JSON body.
 */
export type FetchCall = { url: string; method: string; body: unknown };
export type FetchReply = { status?: number; body?: unknown };

export function stubFetch(initial: (call: FetchCall) => FetchReply = () => ({ body: {} })) {
  const calls: FetchCall[] = [];
  let reply = initial;
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: FetchCall = {
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const { status = 200, body = {} } = reply(call);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return {
    calls,
    /** Sets how later requests are answered. */
    respond(next: (call: FetchCall) => FetchReply) {
      reply = next;
    },
    restore() {
      globalThis.fetch = original;
    },
  };
}
