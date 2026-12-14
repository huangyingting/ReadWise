/**
 * Points the shared Playwright config at the user-guide screenshot server
 * before `playwright.config.ts` reads these variables. Imported first by
 * `playwright.user-guide.config.ts`, so its own database and port never touch
 * the E2E suite's `e2e.db` or port 3100.
 */
process.env.PLAYWRIGHT_DATABASE_URL ??= "file:./e2e-user-guide.db";
process.env.PLAYWRIGHT_BASE_URL ??= "http://127.0.0.1:3200";
