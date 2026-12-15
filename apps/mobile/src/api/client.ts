/**
 * The app's `/api/v1` client. Every request carries the device bearer token;
 * a 401 means the token was revoked or expired, so the app signs out.
 */
import { createApiClient, type ApiClient } from "@readwise/contracts";
import type { TokenStore } from "@/auth/token-store";
import { clientTag } from "@/config";

export function createMobileApiClient(options: {
  baseUrl: string;
  tokens: TokenStore;
  onUnauthorized: () => void;
  fetch?: typeof fetch;
}): ApiClient {
  return createApiClient({
    baseUrl: options.baseUrl,
    getToken: () => options.tokens.get(),
    onUnauthorized: options.onUnauthorized,
    fetch: options.fetch,
    clientTag: clientTag(),
  });
}
