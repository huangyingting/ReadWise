import { createHash } from "node:crypto";
import { bytesToBase64, createPkcePair, createState, toBase64Url } from "@/auth/pkce";

const nodeCrypto = {
  randomBytes: (count: number) => Uint8Array.from({ length: count }, (_, i) => (i * 37 + 11) % 256),
  sha256Base64: async (input: string) => createHash("sha256").update(input).digest("base64"),
};

test("bytesToBase64 matches the platform encoder, including padding", () => {
  for (const length of [0, 1, 2, 3, 4, 31, 32]) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 53 + 7) % 256);
    expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
  }
});

test("toBase64Url swaps the URL-unsafe alphabet and drops padding", () => {
  expect(toBase64Url("a+b/c==")).toBe("a-b_c");
});

test("createPkcePair returns a 43-char verifier and its S256 challenge (RFC 7636)", async () => {
  const { verifier, challenge } = await createPkcePair(nodeCrypto);
  expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
});

test("createState is URL-safe", () => {
  expect(createState(nodeCrypto)).toMatch(/^[A-Za-z0-9_-]{22}$/);
});
