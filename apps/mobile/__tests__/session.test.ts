import { createApiClient } from "@readwise/contracts";
import { SignInError, signInWithBrowser, signInWithPassword, signOut } from "@/auth/session";
import type { TokenStore } from "@/auth/token-store";

const TOKEN_RESPONSE = {
  accessToken: "rwd_device",
  tokenType: "Bearer",
  expiresAt: "2027-03-13T00:00:00.000Z",
  user: { id: "u1", name: "Ada", email: "ada@test", image: null, role: "Reader" },
};

function memoryTokens(): TokenStore & { value: string | null } {
  const store = {
    value: null as string | null,
    get: async () => store.value,
    set: async (token: string) => {
      store.value = token;
    },
    clear: async () => {
      store.value = null;
    },
  };
  return store;
}

function fakeServer(respond: (url: string, init: RequestInit) => Response) {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return respond(url, init);
  }) as unknown as typeof fetch;
  return { requests, fetchImpl };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const device = { name: "Pixel 9", platform: "android" as const };
const crypto = {
  randomBytes: (count: number) => new Uint8Array(count).fill(7),
  sha256Base64: async () => "Y2hhbGxlbmdl",
};

test("password sign-in exchanges credentials for a token and stores it", async () => {
  const tokens = memoryTokens();
  const server = fakeServer(() => json(TOKEN_RESPONSE));
  const api = createApiClient({ baseUrl: "https://rw.test", getToken: tokens.get, fetch: server.fetchImpl });

  const response = await signInWithPassword({ api, tokens, device, baseUrl: "https://rw.test" }, "ada@test", "pw");

  expect(response.user.id).toBe("u1");
  expect(tokens.value).toBe("rwd_device");
  expect(server.requests[0]?.url).toBe("https://rw.test/api/v1/auth/token");
  expect(JSON.parse(String(server.requests[0]?.init.body))).toEqual({
    grantType: "password",
    email: "ada@test",
    password: "pw",
    device,
  });
});

test("browser sign-in verifies state, then redeems the code with the PKCE verifier", async () => {
  const tokens = memoryTokens();
  const server = fakeServer(() => json(TOKEN_RESPONSE));
  const api = createApiClient({ baseUrl: "https://rw.test", fetch: server.fetchImpl });
  let opened = "";
  const browser = {
    open: async (url: string) => {
      opened = url;
      const state = new URL(url).searchParams.get("state");
      return `readwise://auth?code=rwc_abcdefghijklmnop&state=${state}`;
    },
  };

  await signInWithBrowser({ api, tokens, device, baseUrl: "https://rw.test", crypto, browser, redirectUri: "readwise://auth" });

  expect(opened).toContain("https://rw.test/mobile/authorize?redirect_uri=readwise%3A%2F%2Fauth&code_challenge=Y2hhbGxlbmdl");
  const body = JSON.parse(String(server.requests[0]?.init.body));
  expect(body).toMatchObject({ grantType: "authorization_code", code: "rwc_abcdefghijklmnop", redirectUri: "readwise://auth" });
  expect(body.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(tokens.value).toBe("rwd_device");
});

test("browser sign-in reports cancellation and tampered redirects without calling the API", async () => {
  const tokens = memoryTokens();
  const server = fakeServer(() => json(TOKEN_RESPONSE));
  const api = createApiClient({ baseUrl: "https://rw.test", fetch: server.fetchImpl });
  const deps = { api, tokens, device, baseUrl: "https://rw.test", crypto, redirectUri: "readwise://auth" };

  await expect(signInWithBrowser({ ...deps, browser: { open: async () => null } })).rejects.toMatchObject({
    reason: "cancelled",
  });
  await expect(
    signInWithBrowser({ ...deps, browser: { open: async () => "readwise://auth?code=rwc_x&state=forged" } }),
  ).rejects.toBeInstanceOf(SignInError);
  expect(server.requests).toHaveLength(0);
  expect(tokens.value).toBeNull();
});

test("sign-out revokes with the bearer token and always clears it locally", async () => {
  const tokens = memoryTokens();
  tokens.value = "rwd_device";
  const server = fakeServer(() => json({ error: "offline" }, 503));
  const api = createApiClient({ baseUrl: "https://rw.test", getToken: tokens.get, fetch: server.fetchImpl });

  await signOut({ api, tokens });

  expect(server.requests[0]?.init.method).toBe("DELETE");
  expect((server.requests[0]?.init.headers as Record<string, string>).Authorization).toBe("Bearer rwd_device");
  expect(server.requests[0]?.init.credentials).toBe("omit");
  expect(tokens.value).toBeNull();
});
