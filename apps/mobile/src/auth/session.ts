/**
 * Sign-in and sign-out flows, independent of React so they can be tested.
 * `AuthProvider` wires them to the real keychain, browser, and API client.
 */
import { endpoints, type ApiClient, type TokenResponse } from "@readwise/contracts";
import { buildAuthorizeUrl, parseAuthRedirect } from "./browser-sign-in";
import { createPkcePair, createState, type PkceCrypto } from "./pkce";
import type { TokenStore } from "./token-store";

export type DeviceInfo = { name: string; platform: "ios" | "android" | "web" | "other" };

export type BrowserSession = {
  /** Opens `url` in an auth session; resolves with the redirect URL, or null when dismissed. */
  open(url: string, redirectUri: string): Promise<string | null>;
};

export type SessionDeps = {
  api: ApiClient;
  tokens: TokenStore;
  device: DeviceInfo;
  baseUrl: string;
};

export class SignInError extends Error {
  constructor(
    message: string,
    readonly reason: "cancelled" | "denied" | "state_mismatch" | "invalid",
  ) {
    super(message);
    this.name = "SignInError";
  }
}

async function storeToken(tokens: TokenStore, response: TokenResponse): Promise<TokenResponse> {
  await tokens.set(response.accessToken);
  return response;
}

export async function signInWithPassword(deps: SessionDeps, email: string, password: string): Promise<TokenResponse> {
  const response = await deps.api.call(endpoints.createToken, {
    body: { grantType: "password", email, password, device: deps.device },
  });
  return storeToken(deps.tokens, response);
}

const BROWSER_MESSAGES = {
  cancelled: "Sign-in was cancelled.",
  denied: "Sign-in was declined in the browser.",
  state_mismatch: "Sign-in could not be verified. Please try again.",
  invalid: "Sign-in could not be completed. Please try again.",
} as const;

export async function signInWithBrowser(
  deps: SessionDeps & { crypto: PkceCrypto; browser: BrowserSession; redirectUri: string },
): Promise<TokenResponse> {
  const pkce = await createPkcePair(deps.crypto);
  const state = createState(deps.crypto);
  const url = buildAuthorizeUrl({
    baseUrl: deps.baseUrl,
    redirectUri: deps.redirectUri,
    codeChallenge: pkce.challenge,
    state,
  });
  const redirect = await deps.browser.open(url, deps.redirectUri);
  if (!redirect) throw new SignInError(BROWSER_MESSAGES.cancelled, "cancelled");
  const parsed = parseAuthRedirect(redirect, state);
  if (!parsed.ok) throw new SignInError(BROWSER_MESSAGES[parsed.reason], parsed.reason);

  const response = await deps.api.call(endpoints.createToken, {
    body: {
      grantType: "authorization_code",
      code: parsed.code,
      codeVerifier: pkce.verifier,
      redirectUri: deps.redirectUri,
      device: deps.device,
    },
  });
  return storeToken(deps.tokens, response);
}

/** Revokes the token on the server (best effort) and always forgets it locally. */
export async function signOut(deps: Pick<SessionDeps, "api" | "tokens">): Promise<void> {
  try {
    await deps.api.call(endpoints.revokeToken, {});
  } catch {
    // Offline or already revoked: the local token is dropped either way.
  }
  await deps.tokens.clear();
}
