/**
 * Dynamic config over app.json. Builds pointed at a plain-HTTP server (local
 * development: an emulator reaching the host at http://10.0.2.2:3000) allow
 * cleartext traffic on Android; HTTPS builds (preview, production) do not.
 */
import type { ConfigContext, ExpoConfig } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => {
  const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000";
  return {
    ...config,
    name: config.name ?? "ReadWise",
    slug: config.slug ?? "readwise",
    plugins: [
      ...(config.plugins ?? []),
      ["expo-build-properties", { android: { usesCleartextTraffic: apiUrl.startsWith("http://") } }],
    ],
  };
};
