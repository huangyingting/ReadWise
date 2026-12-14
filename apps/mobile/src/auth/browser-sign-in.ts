/**
 * Browser hand-off sign-in: the app opens `/mobile/authorize` on the server
 * (where the user signs in with any web method, including social logins),
 * the server redirects back to the app with a one-time code, and the app
 * exchanges the code plus its PKCE verifier for a device token.
 */

export type AuthorizeRequest = {
  baseUrl: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
};

export function buildAuthorizeUrl({ baseUrl, redirectUri, codeChallenge, state }: AuthorizeRequest): string {
  const query = [
    ["redirect_uri", redirectUri],
    ["code_challenge", codeChallenge],
    ["code_challenge_method", "S256"],
    ["state", state],
  ]
    .map(([key, value]) => `${key}=${encodeURIComponent(value ?? "")}`)
    .join("&");
  return `${baseUrl}/mobile/authorize?${query}`;
}

export type AuthRedirectResult =
  | { ok: true; code: string }
  | { ok: false; reason: "cancelled" | "denied" | "state_mismatch" | "invalid" };

function queryParams(url: string): Map<string, string> {
  const params = new Map<string, string>();
  const query = url.split("#")[0]?.split("?")[1] ?? "";
  for (const pair of query.split("&")) {
    if (!pair) continue;
    const [rawKey, rawValue = ""] = pair.split("=");
    try {
      params.set(decodeURIComponent(rawKey ?? ""), decodeURIComponent(rawValue.replace(/\+/g, " ")));
    } catch {
      // Ignore malformed pairs; required values are checked below.
    }
  }
  return params;
}

/** Validates the server's redirect back into the app. */
export function parseAuthRedirect(url: string, expectedState: string): AuthRedirectResult {
  const params = queryParams(url);
  if (params.get("state") !== expectedState) return { ok: false, reason: "state_mismatch" };
  if (params.get("error") === "access_denied") return { ok: false, reason: "denied" };
  const code = params.get("code");
  if (!code) return { ok: false, reason: "invalid" };
  return { ok: true, code };
}
