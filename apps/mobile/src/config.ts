import * as Application from "expo-application";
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
 * The installed release: the app version plus the native build number, e.g.
 * `1.0.0+12`. EAS increments only the build number between store builds
 * (`appVersionSource: remote`), so the version alone would not tell releases
 * apart. Falls back to `app.json`'s version where native values are missing.
 */
export function appRelease(): string {
  const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? "0.0.0";
  const build = Application.nativeBuildVersion;
  return build ? `${version}+${build}` : version;
}

/**
 * Names this app and its release to the server in `x-readwise-client`
 * (#1344), e.g. `android/1.0.0+12`, so errors and logs show which app build
 * made a call.
 */
export function clientTag(): string {
  const platform = Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "other";
  return formatClientTag({ client: platform, appVersion: appRelease() });
}
