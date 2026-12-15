import { ApiError, CLIENT_HEADER, endpoints, parseClientTag } from "@readwise/contracts";
import { createMobileApiClient } from "@/api/client";
import { appRelease, clientTag } from "@/config";
import { errorMessage } from "@/ui/primitives";

const mockApplication: { nativeApplicationVersion: string | null; nativeBuildVersion: string | null } = {
  nativeApplicationVersion: "1.2.0",
  nativeBuildVersion: "57",
};
jest.mock("expo-application", () => ({
  get nativeApplicationVersion() {
    return mockApplication.nativeApplicationVersion;
  },
  get nativeBuildVersion() {
    return mockApplication.nativeBuildVersion;
  },
}));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { version: "1.0.0" } } }));

describe("support references (#1344)", () => {
  it("adds the request reference to server errors only", () => {
    const server = new ApiError(500, "Internal server error", "1a2b3c4d-5e6f-4a1b-8c9d-0e1f2a3b4c5d");
    expect(errorMessage(server)).toBe("Internal server error (Ref: 1a2b3c4d)");
    expect(errorMessage(new ApiError(502, "", "feedbeef-0000-4000-8000-000000000000"), "Could not load.")).toBe("Could not load. (Ref: feedbeef)");
    expect(errorMessage(new ApiError(429, "Too many requests", "1a2b3c4d"))).toBe("Too many requests");
    expect(errorMessage(new TypeError("Network request failed"))).toBe("Something went wrong.");
  });

  it("names the app and its version on every request", async () => {
    expect(parseClientTag(clientTag())).not.toBeNull();
    const seen: Record<string, string>[] = [];
    const api = createMobileApiClient({
      baseUrl: "https://rw.test",
      tokens: { get: async () => "rwd_t", set: async () => undefined, clear: async () => undefined },
      onUnauthorized: () => undefined,
      fetch: (async (_url: string, init: RequestInit) => {
        seen.push(init.headers as Record<string, string>);
        return new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200 });
      }) as typeof fetch,
    });
    await api.call(endpoints.getFeed, {});
    expect(seen[0]?.[CLIENT_HEADER]).toBe(clientTag());
  });
});

describe("app release", () => {
  afterEach(() => {
    mockApplication.nativeApplicationVersion = "1.2.0";
    mockApplication.nativeBuildVersion = "57";
  });

  it("includes the native build number, which EAS increments between store builds", () => {
    expect(appRelease()).toBe("1.2.0+57");
    expect(clientTag()).toMatch(/\/1\.2\.0\+57$/);
  });

  it("falls back to app.json's version without native values", () => {
    mockApplication.nativeApplicationVersion = null;
    mockApplication.nativeBuildVersion = null;
    expect(appRelease()).toBe("1.0.0");
  });
});
