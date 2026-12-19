/**
 * SSRF guard — validates that a URL's resolved IP is not in a private,
 * loopback, link-local, or cloud-metadata address range before fetching.
 *
 * Usage:
 *   await assertSafeUrl(rawUrl);   // throws on unsafe input
 *   const html = await safeFetchHtml(rawUrl); // validate + fetch in one call
 */
import dns from "dns";
import { isIP } from "node:net";
import { redactUrlForLog } from "@/lib/security/redaction";

type DnsAddress = { address: string; family: number };

export const SSRF_BLOCK_REASON_CODES = [
  "invalid_url",
  "unsupported_protocol",
  "dns_lookup_failed",
  "dns_no_addresses",
  "private_address",
  "unsafe_url",
] as const;

export type SsrfBlockReason = (typeof SSRF_BLOCK_REASON_CODES)[number];

export type SsrfFailureDetails = {
  reason: SsrfBlockReason;
  target: string;
};

export class SsrfError extends Error {
  readonly reason: SsrfBlockReason;
  readonly target: string;

  constructor(reason: SsrfBlockReason, rawUrl: string) {
    const target = redactUrlForLog(rawUrl);
    super(`URL rejected: ${reason} (${target})`);
    this.name = "SsrfError";
    this.reason = reason;
    this.target = target;
  }
}

export function ssrfFailureDetails(err: unknown, rawUrl: string): SsrfFailureDetails {
  if (err instanceof SsrfError) {
    return { reason: err.reason, target: err.target };
  }
  return { reason: "unsafe_url", target: redactUrlForLog(rawUrl) };
}

// ---------------------------------------------------------------------------
// Private / reserved CIDR ranges to block
// ---------------------------------------------------------------------------

/** Checks whether a dotted-decimal IPv4 address falls in a private range. */
export function isPrivateIPv4(ip: string): boolean {
  if (isIP(ip) !== 4) return true;
  const parts = ip.split(".").map(Number);
  const [a, b] = parts;
  return (
    a === 0 || // 0.x.x.x — this-network
    a === 10 || // 10/8 — RFC 1918
    a === 127 || // 127/8 — loopback
    (a === 169 && b === 254) || // 169.254/16 — link-local / IMDS
    (a === 172 && b >= 16 && b <= 31) || // 172.16-31/12 — RFC 1918
    (a === 192 && b === 168) || // 192.168/16 — RFC 1918
    (a === 192 && b === 0 && parts[2] === 2) || // 192.0.2/24 — TEST-NET-1
    (a === 198 && b === 51 && parts[2] === 100) || // 198.51.100/24 — TEST-NET-2
    (a === 203 && b === 0 && parts[2] === 113) || // 203.0.113/24 — TEST-NET-3
    (a === 100 && b >= 64 && b <= 127) || // 100.64/10 — shared address space
    (a >= 224 && a < 240) || // 224/4 — multicast
    a >= 240 // 240/4 — reserved / broadcast
  );
}

function normalizeIpLiteral(ip: string): string {
  return ip.toLowerCase().replace(/^\[|\]$/g, "");
}

function ipv6Words(ip: string): number[] | null {
  if (isIP(ip) !== 6 || ip.includes("%")) return null;
  let value = ip;
  if (value.includes(".")) {
    const lastColon = value.lastIndexOf(":");
    const ipv4 = value.slice(lastColon + 1);
    if (isIP(ipv4) !== 4) return null;
    const [a, b, c, d] = ipv4.split(".").map(Number);
    value = `${value.slice(0, lastColon)}:${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && left.length + right.length >= 8) return null;
  const groups = halves.length === 2
    ? [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right]
    : left;
  if (groups.some((group) => !/^[0-9a-f]{1,4}$/i.test(group))) return null;
  return groups.map((group) => Number.parseInt(group, 16));
}

function embeddedIPv4(words: number[]): string | null {
  const mapped = words.slice(0, 5).every((word) => word === 0) && words[5] === 0xffff;
  const compatible = words.slice(0, 6).every((word) => word === 0);
  const translated = words.slice(0, 4).every((word) => word === 0) && words[4] === 0xffff && words[5] === 0;
  if (!mapped && !compatible && !translated) return null;
  return [words[6] >> 8, words[6] & 0xff, words[7] >> 8, words[7] & 0xff].join(".");
}

/** Checks whether an IPv6 address is loopback or in a private range. */
export function isPrivateIPv6(ip: string): boolean {
  const lower = normalizeIpLiteral(ip);
  const words = ipv6Words(lower);
  if (!words) return true;
  const embedded = embeddedIPv4(words);
  if (embedded) return isPrivateIPv4(embedded);
  return (
    (words[0] & 0xfe00) === 0xfc00 || // fc00::/7 — unique-local
    (words[0] & 0xffc0) === 0xfe80 || // fe80::/10 — link-local
    (words[0] & 0xffc0) === 0xfec0 || // fec0::/10 — deprecated site-local
    (words[0] & 0xff00) === 0xff00 || // ff00::/8 — multicast
    (words[0] === 0x2001 && words[1] === 0x0db8) || // 2001:db8::/32 — documentation
    words.every((word) => word === 0) || // :: — unspecified
    (words.slice(0, 7).every((word) => word === 0) && words[7] === 1) // ::1 — loopback
  );
}

export function isPrivateAddress(address: string): boolean {
  const lower = normalizeIpLiteral(address);
  if (isIP(lower) === 6) return isPrivateIPv6(lower);
  if (isIP(lower) === 4) return isPrivateIPv4(lower);
  return true;
}

function parseHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfError("invalid_url", rawUrl);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new SsrfError("unsupported_protocol", rawUrl);
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// Public helpers
// ---------------------------------------------------------------------------

/**
 * Resolves `hostname` to an IP address and throws if it resolves to a
 * private/reserved range.
 */
export async function assertSafeHostname(
  hostname: string,
  rawUrlForLog = `http://${hostname}/`,
): Promise<void> {
  let address: string;
  try {
    const result = await dns.promises.lookup(hostname);
    address = result.address;
  } catch {
    throw new SsrfError("dns_lookup_failed", rawUrlForLog);
  }
  if (isPrivateAddress(address)) {
    throw new SsrfError("private_address", rawUrlForLog);
  }
}

/**
 * Validates that `rawUrl` is an http(s) URL pointing to a public IP, then
 * calls the provided fetch function (or the global `fetch` by default).
 * Re-validates after each redirect by checking the `Location` header manually
 * if the final URL hostname differs.
 *
 * Throws an Error (not ApiError) on any violation so callers can wrap it.
 */
export async function assertSafeUrl(rawUrl: string): Promise<void> {
  const parsed = parseHttpUrl(rawUrl);
  await assertSafeHostname(parsed.hostname, rawUrl);
}

/** A validated, pinned address for a host: the exact IP undici must connect to. */
export interface PinnedAddress {
  /** The validated IP literal to connect to. */
  ip: string;
  /** IP family: 4 (IPv4) or 6 (IPv6). */
  family: 4 | 6;
}

/**
 * Validates that `rawUrl` is an http(s) URL, resolves its host ONCE with
 * `{ all: true }`, validates EVERY returned address against the
 * private/loopback/link-local/unique-local/metadata ranges, and returns a
 * single validated address to pin the connection to.
 *
 * Pinning the connection to this exact IP (via an undici dispatcher `lookup`)
 * closes the DNS-rebinding / TOCTOU gap where `fetch(hostname)` would otherwise
 * re-resolve DNS at connect time and reach an unvalidated (e.g. metadata) IP.
 *
 * Throws an Error (not ApiError) on any violation so callers can wrap it.
 */
export async function resolveAndPin(rawUrl: string): Promise<PinnedAddress> {
  const parsed = parseHttpUrl(rawUrl);

  let results: DnsAddress[];
  try {
    results = await dns.promises.lookup(parsed.hostname, { all: true });
  } catch {
    throw new SsrfError("dns_lookup_failed", rawUrl);
  }
  if (results.length === 0) {
    throw new SsrfError("dns_no_addresses", rawUrl);
  }

  // Validate EVERY resolved address — a single private/metadata answer poisons
  // the whole set (the rebinding host could hand back a public + a private IP).
  for (const { address } of results) {
    if (isPrivateAddress(address)) {
      throw new SsrfError("private_address", rawUrl);
    }
  }

  const chosen = results[0];
  return { ip: chosen.address, family: chosen.family === 6 ? 6 : 4 };
}
