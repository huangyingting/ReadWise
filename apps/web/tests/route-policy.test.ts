/**
 * Route protection policy contract tests (REF-060).
 *
 * These tests act as a ratchet: if someone adds a new entry to
 * PROTECTED_PREFIXES without a corresponding matcher, or removes a required
 * CSP directive, they fail immediately — no grep needed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PROTECTED_PREFIXES,
  PROXY_MATCHER,
  SESSION_COOKIES,
} from "@/lib/auth/route-policy";
import { NextRequest } from "next/server";
import { config as proxyConfig, proxy } from "../src/proxy";
import { defaultLandingPath } from "@/lib/auth/learner-landing";
import {
  buildSecurityHeaders,
  CSP_DIRECTIVES,
  IMAGE_REMOTE_PATTERNS,
  SERVER_EXTERNAL_PACKAGES,
} from "@/lib/security/headers";

// ---------------------------------------------------------------------------
// Proxy behavior (cookie presence only; pages re-check the real session)
// ---------------------------------------------------------------------------

function request(path: string, cookie?: string): NextRequest {
  return new NextRequest(new URL(path, "http://app.test"), {
    headers: cookie ? { cookie: `${cookie}=token` } : {},
  });
}

const PASSED_THROUGH = "x-middleware-next";

test("proxy sends a signed-out request for a protected page to sign-in with its callback URL", () => {
  const res = proxy(request("/settings/profile?tab=goals"));
  assert.equal(res.status, 307);
  const location = new URL(res.headers.get("location") ?? "");
  assert.equal(location.pathname, "/signin");
  assert.equal(location.searchParams.get("callbackUrl"), "/settings/profile?tab=goals");
});

test("proxy lets a request with either session cookie reach a protected page", () => {
  for (const cookie of SESSION_COOKIES) {
    assert.equal(proxy(request("/dashboard", cookie)).headers.get(PASSED_THROUGH), "1");
  }
});

test("proxy redirects a signed-in visit to / to the default landing page and leaves signed-out visits alone", () => {
  const res = proxy(request("/", SESSION_COOKIES[0]));
  assert.equal(res.status, 307);
  assert.equal(new URL(res.headers.get("location") ?? "").pathname, defaultLandingPath());
  assert.equal(proxy(request("/")).headers.get(PASSED_THROUGH), "1");
});

test("proxy passes through paths outside the protected prefixes", () => {
  assert.equal(proxy(request("/privacy")).headers.get(PASSED_THROUGH), "1");
});

// ---------------------------------------------------------------------------
// Route / matcher drift detection
// ---------------------------------------------------------------------------

test("every protected prefix has a corresponding matcher entry", () => {
  for (const prefix of PROTECTED_PREFIXES) {
    const covered = PROXY_MATCHER.some(
      (pattern) =>
        pattern === prefix ||
        pattern.startsWith(`${prefix}/`) ||
        pattern.startsWith(`${prefix}:`),
    );
    assert.ok(covered, `No matcher entry covers protected prefix: ${prefix}`);
  }
});

test("proxy matcher contains the landing-page root entry", () => {
  assert.ok(
    (PROXY_MATCHER as readonly string[]).includes("/"),
    "Matcher must include '/' for the landing-page authenticated redirect",
  );
});

test("proxy config matcher stays in sync with route policy", () => {
  assert.deepEqual(proxyConfig.matcher, PROXY_MATCHER);
});

test("no matcher-only entries without a corresponding protected prefix", () => {
  // The landing-page "/" and the /:path* / root variants are expected extras.
  const prefixSet = new Set(PROTECTED_PREFIXES as readonly string[]);

  for (const pattern of PROXY_MATCHER) {
    if (pattern === "/") continue;
    // Strip /:path* or trailing segments to recover the prefix.
    const prefix = pattern.replace(/\/:path\*$/, "").replace(/\/:[^/]+.*$/, "");
    assert.ok(
      prefixSet.has(prefix),
      `Matcher entry "${pattern}" has no matching protected prefix ("${prefix}")`,
    );
  }
});

test("session cookies include both plain and Secure variants", () => {
  assert.ok(
    SESSION_COOKIES.some((c) => c.startsWith("__Secure-")),
    "Must have a __Secure- cookie name for HTTPS deployments",
  );
  assert.ok(
    SESSION_COOKIES.some((c) => !c.startsWith("__Secure-")),
    "Must have a plain cookie name for HTTP-local dev",
  );
});

// ---------------------------------------------------------------------------
// Security header / CSP contract
// ---------------------------------------------------------------------------

const REQUIRED_CSP_PREFIXES = [
  "default-src",
  "script-src",
  "style-src",
  "img-src",
  "font-src",
  "connect-src",
  "media-src",
  "worker-src",
  "object-src 'none'",
  "manifest-src",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
];

test("CSP_DIRECTIVES exports all required directives", () => {
  for (const required of REQUIRED_CSP_PREFIXES) {
    const found = CSP_DIRECTIVES.some((d) => d.startsWith(required));
    assert.ok(found, `CSP_DIRECTIVES must include a directive starting with: ${required}`);
  }
});

test("buildSecurityHeaders includes CSP with all required directives", () => {
  const headers = buildSecurityHeaders();
  const csp = headers.find((h) => h.key === "Content-Security-Policy");
  assert.ok(csp, "Content-Security-Policy header must be present");

  for (const required of REQUIRED_CSP_PREFIXES) {
    assert.ok(
      csp.value.includes(required),
      `CSP header value must include directive: ${required}`,
    );
  }
});

test("HSTS is absent in non-production", () => {
  const headers = buildSecurityHeaders({ production: false });
  assert.equal(
    headers.some((h) => h.key === "Strict-Transport-Security"),
    false,
    "Strict-Transport-Security must NOT be emitted in non-production",
  );
});

test("HSTS is present in production", () => {
  const headers = buildSecurityHeaders({ production: true });
  const hsts = headers.find((h) => h.key === "Strict-Transport-Security");
  assert.ok(hsts, "Strict-Transport-Security must be emitted in production");
  assert.ok(
    hsts.value.includes("max-age="),
    "HSTS value must include max-age",
  );
  assert.ok(
    hsts.value.includes("includeSubDomains"),
    "HSTS value must include includeSubDomains",
  );
});

test("buildSecurityHeaders includes required baseline headers", () => {
  const headers = buildSecurityHeaders();
  const keys = new Set(headers.map((h) => h.key));

  for (const required of [
    "X-Content-Type-Options",
    "X-Frame-Options",
    "Referrer-Policy",
    "Permissions-Policy",
    "Content-Security-Policy",
  ]) {
    assert.ok(keys.has(required), `Baseline header must be present: ${required}`);
  }
});

test("Permissions-Policy allows first-party microphone and denies camera and geolocation", () => {
  const policy = buildSecurityHeaders().find((h) => h.key === "Permissions-Policy");
  assert.ok(policy, "Permissions-Policy header must be present");
  const directives = policy.value.split(",").map((d) => d.trim());
  // Pronunciation practice needs getUserMedia on our own origin only.
  assert.ok(directives.includes("microphone=(self)"));
  assert.ok(directives.includes("camera=()"));
  assert.ok(directives.includes("geolocation=()"));
});

// ---------------------------------------------------------------------------
// Image remote patterns and server external packages
// ---------------------------------------------------------------------------

test("image remote patterns cover expected OAuth CDNs", () => {
  const hostnames = IMAGE_REMOTE_PATTERNS.map((p) => p.hostname);
  assert.ok(hostnames.includes("lh3.googleusercontent.com"), "Google avatar CDN must be listed");
  assert.ok(
    hostnames.includes("avatars.githubusercontent.com"),
    "GitHub avatar CDN must be listed",
  );
  // All patterns must use https only (no wildcard protocol).
  for (const p of IMAGE_REMOTE_PATTERNS) {
    assert.equal(p.protocol, "https", `Pattern for ${p.hostname} must use protocol: https`);
  }
});

test("server external packages include platform SDKs and the Node-only classifier", () => {
  assert.ok(
    SERVER_EXTERNAL_PACKAGES.includes("@opentelemetry/sdk-node"),
    "OTel SDK must be externalized",
  );
  assert.ok(
    SERVER_EXTERNAL_PACKAGES.includes("@azure/storage-blob"),
    "Azure Blob Storage SDK must be externalized",
  );
  assert.ok(
    SERVER_EXTERNAL_PACKAGES.includes("natural"),
    "Natural must be externalized so unused optional native classifiers are not bundled",
  );
});

test("sessionTokenFromRequest reads either NextAuth session cookie", async () => {
  const { sessionTokenFromRequest } = await import("@/lib/auth/route-policy");
  const withCookie = (cookie?: string) => new Request("http://test/", cookie ? { headers: { cookie } } : {});
  assert.equal(sessionTokenFromRequest(withCookie("theme=dark; next-auth.session-token=abc-123; x=1")), "abc-123");
  assert.equal(sessionTokenFromRequest(withCookie("__Secure-next-auth.session-token=sec%3D1")), "sec=1");
  assert.equal(sessionTokenFromRequest(withCookie("next-auth.csrf-token=zzz")), null);
  assert.equal(sessionTokenFromRequest(withCookie()), null);
});
