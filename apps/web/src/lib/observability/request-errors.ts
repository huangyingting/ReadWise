/**
 * Server errors Next.js reports through `onRequestError` (#1340): page and
 * server-component rendering, server actions, and route handlers that are not
 * wrapped by the API handler. Captured like any other server error so they
 * reach the logs and the durable error groups.
 */
import { captureError } from "./errors";

export type RequestErrorContext = { routePath: string; routeType: string; renderSource?: string };

/** Machine reasons for the contexts Next.js reports; also part of the fingerprint. */
const MACHINE_REASON: Record<string, string> = {
  render: "render_error",
  route: "route_handler_error",
  action: "server_action_error",
  proxy: "proxy_error",
};

export function captureRequestError(error: unknown, context: RequestErrorContext): void {
  const digest =
    typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : undefined;
  captureError(error, {
    source: "server",
    machineReason: MACHINE_REASON[context.routeType] ?? "request_error",
    route: context.routePath,
    // Pages have no request id; the digest is what the error page shows as its
    // "Error ref", so it becomes the occurrence's searchable id.
    requestId: digest,
    extra: { digest, routeType: context.routeType, renderSource: context.renderSource },
  });
}
