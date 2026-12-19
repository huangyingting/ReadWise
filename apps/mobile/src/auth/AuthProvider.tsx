import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useQueryClient } from "@tanstack/react-query";
import type { ApiClient } from "@readwise/contracts";
import { createMobileApiClient } from "@/api/client";
import { API_BASE_URL } from "@/config";
import { secureTokenStore } from "./token-store";
import * as session from "./session";

type Status = "loading" | "signedOut" | "signedIn";

type AuthContextValue = {
  status: Status;
  api: ApiClient;
  signInWithPassword(email: string, password: string): Promise<void>;
  signInWithBrowser(): Promise<void>;
  signOut(): Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const pkceCrypto = {
  randomBytes: (count: number) => Crypto.getRandomBytes(count),
  sha256Base64: (input: string) =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, { encoding: Crypto.CryptoEncoding.BASE64 }),
};

const browser: session.BrowserSession = {
  async open(url, redirectUri) {
    const result = await WebBrowser.openAuthSessionAsync(url, redirectUri);
    return result.type === "success" ? result.url : null;
  },
};

function deviceInfo(): session.DeviceInfo {
  const platform = Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "other";
  const name = (Device.deviceName ?? Device.modelName ?? "ReadWise app").slice(0, 80);
  return { name, platform };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>("loading");

  const forget = useCallback(() => {
    queryClient.clear();
    setStatus("signedOut");
  }, [queryClient]);

  const api = useMemo(
    () =>
      createMobileApiClient({
        baseUrl: API_BASE_URL,
        tokens: secureTokenStore,
        onUnauthorized: () => {
          void secureTokenStore.clear().finally(forget);
        },
      }),
    [forget],
  );

  useEffect(() => {
    secureTokenStore
      .get()
      .then((token) => setStatus(token ? "signedIn" : "signedOut"))
      .catch(() => setStatus("signedOut"));
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    const deps = { api, tokens: secureTokenStore, device: deviceInfo(), baseUrl: API_BASE_URL };
    return {
      status,
      api,
      async signInWithPassword(email, password) {
        await session.signInWithPassword(deps, email, password);
        setStatus("signedIn");
      },
      async signInWithBrowser() {
        await session.signInWithBrowser({ ...deps, crypto: pkceCrypto, browser, redirectUri: Linking.createURL("auth") });
        setStatus("signedIn");
      },
      async signOut() {
        await session.signOut(deps);
        forget();
      },
    };
  }, [api, status, forget]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}

/** The authenticated API client (screens inside the signed-in area). */
export function useApi(): ApiClient {
  return useAuth().api;
}
