/**
 * Device token storage. The bearer token lives only in the platform keychain
 * (iOS Keychain / Android Keystore), never in AsyncStorage or logs.
 */
import * as SecureStore from "expo-secure-store";

const TOKEN_KEY = "readwise.deviceToken";

export type TokenStore = {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
};

export const secureTokenStore: TokenStore = {
  get: () => SecureStore.getItemAsync(TOKEN_KEY),
  set: (token) => SecureStore.setItemAsync(TOKEN_KEY, token, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
  clear: () => SecureStore.deleteItemAsync(TOKEN_KEY),
};
