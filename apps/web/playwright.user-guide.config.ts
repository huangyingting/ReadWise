import "./e2e/support/user-guide-env";

import { defineConfig } from "@playwright/test";

import baseConfig from "./playwright.config";

/**
 * Captures the screenshots in `docs/user-guide/` (`npm run docs:screenshots`).
 * Reuses the E2E server setup with its own database, port, and build directory,
 * and matches only `*.capture.ts`, so `playwright test` never runs it.
 */
export default defineConfig({
  ...baseConfig,
  testMatch: /\.capture\.ts$/,
  timeout: 600_000,
  use: {
    ...baseConfig.use,
    viewport: { width: 1280, height: 800 },
    colorScheme: "light",
    screenshot: "off",
    trace: "off",
  },
  webServer: {
    ...(Array.isArray(baseConfig.webServer) ? baseConfig.webServer[0] : baseConfig.webServer)!,
    // Reuse a screenshot server that is already running (handy while iterating on captures).
    reuseExistingServer: true,
    env: {
      ...(Array.isArray(baseConfig.webServer) ? baseConfig.webServer[0] : baseConfig.webServer)!.env,
      // Self-service registration, so the guide shows the sign-up form.
      ACCOUNT_ADMISSION_MODE: "public",
      NEXT_DIST_DIR: ".next-user-guide",
    },
  },
});
