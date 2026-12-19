/**
 * PKCE (RFC 7636) helpers for the browser sign-in hand-off. The crypto
 * primitives are injected so the encoding logic stays testable.
 */

export type PkceCrypto = {
  randomBytes(count: number): Uint8Array;
  /** SHA-256 of `input`, standard base64 encoded. */
  sha256Base64(input: string): Promise<string>;
};

export type PkcePair = { verifier: string; challenge: string };

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Standard base64 of raw bytes (no padding handling needed by callers). */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const triple = (a << 16) | (b << 8) | c;
    out += BASE64_ALPHABET[(triple >> 18) & 63];
    out += BASE64_ALPHABET[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? BASE64_ALPHABET[(triple >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? BASE64_ALPHABET[triple & 63] : "=";
  }
  return out;
}

/** base64 → base64url without padding. */
export function toBase64Url(base64: string): string {
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A 43-character verifier (32 random bytes) and its S256 challenge. */
export async function createPkcePair(crypto: PkceCrypto): Promise<PkcePair> {
  const verifier = toBase64Url(bytesToBase64(crypto.randomBytes(32)));
  const challenge = toBase64Url(await crypto.sha256Base64(verifier));
  return { verifier, challenge };
}

/** An opaque random `state` value for CSRF protection of the redirect. */
export function createState(crypto: Pick<PkceCrypto, "randomBytes">): string {
  return toBase64Url(bytesToBase64(crypto.randomBytes(16)));
}
