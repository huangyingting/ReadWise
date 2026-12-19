/**
 * Tests for the SSRF guard / IP-pinning helper (src/lib/scraper/ssrf.ts).
 * The DNS resolver is mocked so no real network/DNS is touched. Covers the
 * private/loopback/link-local/unique-local/metadata range checks (IPv4, IPv6
 * and IPv4-mapped IPv6) plus `resolveAndPin` validating EVERY resolved address
 * and rejecting a host that resolves to a private IP.
 */
process.env.LOG_LEVEL = "error";
import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";

// ---- mutable mocked resolver --------------------------------------------
let lookupResult: { address: string; family: number }[] = [];
let lookupThrows = false;

before(() => {
  const fakeDns = {
    promises: {
      lookup: async (_host: string, opts?: { all?: boolean }) => {
        if (lookupThrows) throw new Error("ENOTFOUND");
        // `{ all: true }` (resolveAndPin) expects an array; the single form
        // (assertSafeHostname) expects one `{ address, family }` record.
        if (opts && opts.all) return lookupResult;
        return lookupResult[0] ?? { address: "0.0.0.0", family: 4 };
      },
    },
  };
  mock.module("node:dns", { defaultExport: fakeDns, namedExports: fakeDns });
});

beforeEach(() => {
  lookupResult = [];
  lookupThrows = false;
});

function assertAddressPrivacy(
  addresses: string[],
  isPrivate: (address: string) => boolean,
  expected: boolean,
  label: "private" | "public",
) {
  for (const address of addresses) {
    assert.equal(isPrivate(address), expected, `${address} should be ${label}`);
  }
}

test("isPrivateIPv4 flags private/loopback/link-local/metadata ranges", async () => {
  const { isPrivateIPv4 } = await import("@/lib/scraper/ssrf");
  assertAddressPrivacy(
    [
      "0.0.0.0",
      "10.0.0.1",
      "127.0.0.1",
      "169.254.169.254", // cloud metadata
      "172.16.5.4",
      "172.31.255.255",
      "192.168.1.1",
      "192.0.2.5",
      "198.51.100.9",
      "203.0.113.7",
      "100.64.0.1",
      "224.0.0.1",
      "240.0.0.1",
      "not-an-ip",
    ],
    isPrivateIPv4,
    true,
    "private",
  );
  assertAddressPrivacy(
    ["8.8.8.8", "93.184.216.34", "1.1.1.1", "172.15.0.1", "172.32.0.1"],
    isPrivateIPv4,
    false,
    "public",
  );
});

test("isPrivateIPv6 flags loopback/unique-local/link-local", async () => {
  const { isPrivateIPv6 } = await import("@/lib/scraper/ssrf");
  assertAddressPrivacy(["::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "fe90::1", "febf::1", "fec0::1", "ff02::1", "2001:db8::1"], isPrivateIPv6, true, "private");
  assertAddressPrivacy(["2606:4700:4700::1111", "2001:4860:4860::8888"], isPrivateIPv6, false, "public");
  assertAddressPrivacy(["not-an-ip", "fe80:::1", "fe80::1%eth0"], isPrivateIPv6, true, "private");
});

test("isPrivateAddress catches IPv4-mapped IPv6 metadata/loopback", async () => {
  const { isPrivateAddress } = await import("@/lib/scraper/ssrf");
  assert.equal(isPrivateAddress("::ffff:169.254.169.254"), true);
  assert.equal(isPrivateAddress("::ffff:127.0.0.1"), true);
  assert.equal(isPrivateAddress("::ffff:a9fe:a9fe"), true);
  assert.equal(isPrivateAddress("::ffff:7f00:1"), true);
  assert.equal(isPrivateAddress("::7f00:1"), true);
  assert.equal(isPrivateAddress("::ffff:0:7f00:1"), true);
  assert.equal(isPrivateAddress("::ffff:8.8.8.8"), false);
  assert.equal(isPrivateAddress("::ffff:808:808"), false);
  assert.equal(isPrivateAddress("[::1]"), true);
});

test("resolveAndPin rejects all link-local and hex-mapped private IPv6 forms", async () => {
  const { resolveAndPin } = await import("@/lib/scraper/ssrf");
  for (const address of ["fe90::1", "febf::1", "::ffff:a9fe:a9fe", "::ffff:7f00:1"]) {
    lookupResult = [{ address: "93.184.216.34", family: 4 }, { address, family: 6 }];
    await assert.rejects(resolveAndPin("https://mixed.example/"), /private_address/, address);
  }
});

test("resolveAndPin returns a validated address for a public host", async () => {
  const { resolveAndPin } = await import("@/lib/scraper/ssrf");
  lookupResult = [{ address: "93.184.216.34", family: 4 }];
  const pin = await resolveAndPin("https://example.com/article");
  assert.deepEqual(pin, { ip: "93.184.216.34", family: 4 });
});

test("resolveAndPin rejects a host that resolves to a private IP (rebinding)", async () => {
  const { resolveAndPin } = await import("@/lib/scraper/ssrf");
  lookupResult = [{ address: "169.254.169.254", family: 4 }];
  await assert.rejects(resolveAndPin("https://rebind.example/"), /private_address/);
});

test("resolveAndPin rejects if ANY of multiple addresses is private", async () => {
  const { resolveAndPin } = await import("@/lib/scraper/ssrf");
  lookupResult = [
    { address: "93.184.216.34", family: 4 },
    { address: "127.0.0.1", family: 4 },
  ];
  await assert.rejects(resolveAndPin("https://mixed.example/"), /private_address/);
});

test("resolveAndPin pins the first validated address when all are public", async () => {
  const { resolveAndPin } = await import("@/lib/scraper/ssrf");
  lookupResult = [
    { address: "93.184.216.34", family: 4 },
    { address: "8.8.8.8", family: 4 },
  ];
  const pin = await resolveAndPin("https://multi.example/");
  assert.equal(pin.ip, "93.184.216.34");
  assert.equal(pin.family, 4);
});

test("resolveAndPin rejects non-http(s) schemes", async () => {
  const { resolveAndPin } = await import("@/lib/scraper/ssrf");
  await assert.rejects(resolveAndPin("file:///etc/passwd"), /unsupported_protocol/);
});

test("resolveAndPin throws when DNS resolution fails", async () => {
  const { resolveAndPin } = await import("@/lib/scraper/ssrf");
  lookupThrows = true;
  await assert.rejects(resolveAndPin("https://nxdomain.example/"), /dns_lookup_failed/);
});

test("assertSafeUrl rejects non-http(s) protocols", async () => {
  const { assertSafeUrl } = await import("@/lib/scraper/ssrf");
  for (const url of [
    "file:///etc/passwd",
    "ftp://example.com/x",
    "gopher://example.com/",
    "data:text/html,<script>alert(1)</script>",
  ]) {
    await assert.rejects(assertSafeUrl(url), /unsupported_protocol/, `${url} should be rejected`);
  }
});

test("assertSafeUrl rejects a malformed URL", async () => {
  const { assertSafeUrl } = await import("@/lib/scraper/ssrf");
  await assert.rejects(assertSafeUrl("http://"), /invalid_url/);
});

test("assertSafeUrl rejects a host resolving to a private/metadata IP", async () => {
  const { assertSafeUrl } = await import("@/lib/scraper/ssrf");
  lookupResult = [{ address: "169.254.169.254", family: 4 }];
  await assert.rejects(assertSafeUrl("https://rebind.example/"), /private_address/);
});

test("assertSafeUrl errors carry reason codes and redacted targets only", async () => {
  const { assertSafeUrl, resolveAndPin } = await import("@/lib/scraper/ssrf");

  const malformed = "http://exa mple.test/path?token=shortSecret";
  await assert.rejects(
    assertSafeUrl(malformed),
    (err) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /invalid_url/);
      assert.match(err.message, /\[unparseable-url\]/);
      assert.doesNotMatch(err.message, /shortSecret|exa mple/);
      return true;
    },
  );

  lookupResult = [{ address: "169.254.169.254", family: 4 }];
  await assert.rejects(
    resolveAndPin("https://user:pass@example.com/article?token=shortSecret#frag"),
    (err) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /private_address/);
      assert.match(err.message, /https:\/\/example\.com\/article\?\[redacted\]/);
      assert.doesNotMatch(err.message, /shortSecret|user:pass|frag/);
      return true;
    },
  );
});

test("assertSafeUrl resolves a public host without throwing", async () => {
  const { assertSafeUrl } = await import("@/lib/scraper/ssrf");
  lookupResult = [{ address: "93.184.216.34", family: 4 }];
  await assert.doesNotReject(assertSafeUrl("https://example.com/article"));
});
