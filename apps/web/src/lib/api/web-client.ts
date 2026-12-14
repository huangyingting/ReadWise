/**
 * Same-origin `/api/v1` client for web components.
 *
 * The session cookie authenticates, and requests time out like the other
 * client-fetch helpers. Errors are contract `ApiError`s, which
 * `clientErrorMessage` renders like any API error.
 */
import { createApiClient } from "@readwise/contracts";
import { timedFetch } from "@/lib/api/client-fetch";

export const api = createApiClient({ baseUrl: "", fetch: timedFetch });
