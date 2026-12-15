import Constants from "expo-constants";
import { Platform } from "react-native";
import { formatClientTag } from "@readwise/contracts";

/**
 * Build-time configuration. `EXPO_PUBLIC_*` values are inlined by the bundler
 * (see eas.json for per-profile values).
 */

/** Origin of the ReadWise server, without a trailing slash. */
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000").replace(/\/+$/, "");

/**
 * Names this app and its version to the server in `x-readwise-client`
 * (#1344), e.g. `android/1.0.0`, so errors and logs show which app release
 * made a call.
 */
export function clientTag(): string {
  const platform = Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "other";
  return formatClientTag({ client: platform, appVersion: Constants.expoConfig?.version ?? "0.0.0" });
}
