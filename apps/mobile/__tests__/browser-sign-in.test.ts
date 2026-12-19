import { buildAuthorizeUrl, parseAuthRedirect } from "@/auth/browser-sign-in";

test("buildAuthorizeUrl targets /mobile/authorize with an S256 challenge", () => {
  expect(
    buildAuthorizeUrl({ baseUrl: "https://rw.test", redirectUri: "readwise://auth", codeChallenge: "abc", state: "s 1" }),
  ).toBe(
    "https://rw.test/mobile/authorize?redirect_uri=readwise%3A%2F%2Fauth&code_challenge=abc&code_challenge_method=S256&state=s%201",
  );
});

test("parseAuthRedirect accepts a matching state and returns the code", () => {
  expect(parseAuthRedirect("readwise://auth?code=rwc_123&state=s1", "s1")).toEqual({ ok: true, code: "rwc_123" });
  expect(parseAuthRedirect("exp://10.0.0.2:8081/--/auth?state=s1&code=rwc_9#", "s1")).toEqual({ ok: true, code: "rwc_9" });
});

test("parseAuthRedirect rejects state mismatches, denials, and missing codes", () => {
  expect(parseAuthRedirect("readwise://auth?code=rwc_1&state=other", "s1")).toEqual({ ok: false, reason: "state_mismatch" });
  expect(parseAuthRedirect("readwise://auth?code=rwc_1", "s1")).toEqual({ ok: false, reason: "state_mismatch" });
  expect(parseAuthRedirect("readwise://auth?error=access_denied&state=s1", "s1")).toEqual({ ok: false, reason: "denied" });
  expect(parseAuthRedirect("readwise://auth?state=s1&x=%E0%A4%A", "s1")).toEqual({ ok: false, reason: "invalid" });
});
