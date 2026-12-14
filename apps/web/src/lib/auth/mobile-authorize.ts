/**
 * Browser hand-off for native sign-in (`/mobile/authorize`, ADR-0011).
 *
 * The app opens the page with a PKCE challenge; after the signed-in user
 * explicitly approves the device, a one-time code is sent to the app's
 * redirect URI. Only allow-listed redirect URIs are accepted, and the code is
 * useless without the app's PKCE verifier.
 */
import { isAllowedRedirectUri } from "./device-sessions";

export type AuthorizeRequest = {
  redirectUri: string;
  codeChallenge: string;
  state: string;
};

export type AuthorizeParams = Record<string, string | string[] | undefined>;

function single(params: AuthorizeParams, key: string): string {
  const value = params[key];
  return typeof value === "string" ? value : "";
}

/** Validates the query string of `/mobile/authorize`. */
export function parseAuthorizeRequest(
  params: AuthorizeParams,
  production?: boolean,
): { ok: true; request: AuthorizeRequest } | { ok: false; error: string } {
  const redirectUri = single(params, "redirect_uri");
  const codeChallenge = single(params, "code_challenge");
  const method = single(params, "code_challenge_method") || "S256";
  const state = single(params, "state");
  if (!isAllowedRedirectUri(redirectUri, production)) {
    return { ok: false, error: "This sign-in link is not for a ReadWise app." };
  }
  if (method !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
    return { ok: false, error: "This sign-in link is incomplete. Start again from the app." };
  }
  if (state.length > 200) {
    return { ok: false, error: "This sign-in link is invalid. Start again from the app." };
  }
  return { ok: true, request: { redirectUri, codeChallenge, state } };
}

/** The app redirect carrying `values` (empty values are omitted). */
export function appRedirect(redirectUri: string, values: Record<string, string>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value) query.set(key, value);
  }
  return `${redirectUri}?${query.toString()}`;
}

/** `/mobile/authorize?…` for the same request (used as the sign-in callback). */
export function authorizePath(request: AuthorizeRequest): string {
  const query = new URLSearchParams({
    redirect_uri: request.redirectUri,
    code_challenge: request.codeChallenge,
    code_challenge_method: "S256",
  });
  if (request.state) query.set("state", request.state);
  return `/mobile/authorize?${query.toString()}`;
}
