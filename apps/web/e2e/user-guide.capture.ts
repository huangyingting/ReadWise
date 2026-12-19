/**
 * Captures the screenshots embedded in `docs/user-guide/`.
 *
 * Run with `npm run docs:screenshots` (root). It starts an isolated dev server
 * on its own database (or reuses one already listening on its port), seeds the
 * demo dataset from `support/user-guide-data.ts`, and overwrites
 * `docs/user-guide/*.png`. Not part of the E2E suite: the default Playwright
 * config only matches `*.spec.ts`.
 *
 * The Android screenshots run too when `ANDROID_SERIAL` names an emulator with
 * the release APK installed, built with `EXPO_PUBLIC_API_URL` pointing at this
 * server as the emulator sees it (`http://10.0.2.2:3200`).
 */
import path from "node:path";
import { test, expect, type Browser, type Locator, type Page } from "@playwright/test";

import { AndroidDevice } from "./support/android";
import { addSessionCookie, disconnectDb } from "./support/seed";
import {
  DEMO_ASSIGNMENT_ID,
  DEMO_CLASSROOM_ID,
  DEMO_PASSWORD,
  DEMO_READER_ARTICLE_ID,
  DEMO_TEXT_SET_ID,
  DEMO_USERS,
  createDemoSession,
  setTodayReadingDone,
  seedUserGuideData,
} from "./support/user-guide-data";

const OUTPUT_DIR = path.resolve(__dirname, "../../../docs/user-guide");
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const READER = `/reader/${DEMO_READER_ARTICLE_ID}`;
const CLASSROOM = `/teacher/classrooms/${DEMO_CLASSROOM_ID}`;

type Persona = keyof typeof DEMO_USERS | "visitor";

async function openAs(browser: Browser, persona: Persona, viewport = DESKTOP): Promise<Page> {
  const context = await browser.newContext({ viewport, colorScheme: "light", reducedMotion: "reduce" });
  // Hide the `next dev` indicator so captures look like the production app.
  await context.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none !important; }";
      document.head.append(style);
    });
  });
  if (persona !== "visitor") {
    const session = await createDemoSession(DEMO_USERS[persona].id);
    await addSessionCookie(context, session.sessionToken, session.expires);
  }
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  return page;
}

/** Waits for data, fonts, and hydration to settle before a capture or interaction. */
async function settle(page: Page): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    await page.waitForLoadState("networkidle").catch(() => undefined);
    try {
      await page.evaluate(() => document.fonts.ready);
      break;
    } catch (error) {
      // A `next dev` Fast Refresh reload can replace the page mid-wait; settle again.
      if (attempt >= 2 || !String(error).includes("Execution context was destroyed")) throw error;
    }
  }
  await page.waitForTimeout(500);
}

async function shoot(page: Page, name: string): Promise<void> {
  await settle(page);
  await page.screenshot({ path: path.join(OUTPUT_DIR, `${name}.png`), animations: "disabled", caret: "hide" });
}

/**
 * Opens a page. `next dev` compiles routes on first hit, and a compile can
 * trigger a Fast Refresh reload that aborts the navigation, so retry once.
 */
async function visit(page: Page, url: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(url, { timeout: 180_000 });
      break;
    } catch (error) {
      if (attempt >= 2 || !String(error).includes("ERR_ABORTED")) throw error;
    }
  }
  await expect(page.locator("main, form").first()).toBeVisible({ timeout: 60_000 });
  await settle(page);
}

/** Scrolls so `target` sits `offset` pixels below the top of the viewport. */
async function scrollTo(page: Page, target: Locator, offset = 120): Promise<void> {
  await target.first().evaluate((element, top) => {
    window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - top, behavior: "instant" });
  }, offset);
  await page.waitForTimeout(300);
}

/**
 * Scrolls `text` (inside the article body) so it sits `top` pixels below the top
 * of the viewport, and returns its viewport position for clicks and drags on prose.
 */
async function textRect(page: Page, text: string, top = 300): Promise<{ x1: number; y1: number; x2: number; y2: number }> {
  const rect = await page.evaluate(([needle, offset]) => {
    const walker = document.createTreeWalker(document.querySelector("article") ?? document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const index = node.textContent?.indexOf(needle) ?? -1;
      if (index < 0) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + needle.length);
      window.scrollBy({ top: range.getBoundingClientRect().top - offset, behavior: "instant" });
      const rects = range.getClientRects();
      const first = rects[0]!;
      const last = rects[rects.length - 1]!;
      return { x1: first.x + 2, y1: first.y + first.height / 2, x2: last.right - 2, y2: last.y + last.height / 2 };
    }
    return null;
  }, [text, top] as const);
  if (!rect) throw new Error(`Text not found in the article: ${text}`);
  return rect;
}

/** Clicks `target` until `ready` appears; a click that lands before hydration does nothing. */
async function clickUntil(target: Locator, ready: Locator): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    await target.click();
    if (await ready.waitFor({ timeout: 15_000 }).then(() => true, () => false)) return;
  }
  await ready.waitFor();
}

async function openReader(page: Page, url = READER): Promise<void> {
  await visit(page, url);
  const hint = page.getByRole("button", { name: "Dismiss hint" });
  if (await hint.isVisible()) await hint.click();
}

async function openPracticeTab(page: Page, tab: string, readyText: RegExp): Promise<void> {
  const panel = page.getByRole("tab", { name: tab });
  if (!(await panel.isVisible())) await page.locator('[aria-label="Practice tools"]').first().click();
  await panel.click();
  await page.getByText(readyText).first().waitFor({ timeout: 90_000 });
  await page.mouse.move(0, DESKTOP.height - 1);
}

test.beforeAll(async () => {
  await seedUserGuideData();
});

test.afterAll(async () => {
  await disconnectDb();
});

test("getting started", async ({ browser }) => {
  const visitor = await openAs(browser, "visitor");
  await visit(visitor, "/");
  await shoot(visitor, "public-home");
  await visit(visitor, "/signin");
  await shoot(visitor, "sign-in");
  await visit(visitor, "/register");
  await shoot(visitor, "register");

  const page = await openAs(browser, "newcomer");
  await visit(page, "/onboarding");
  await page.locator("label:has(input[value='B1'])").click();
  await shoot(page, "onboarding-level");
  const next = page.getByRole("button", { name: "Next", exact: true });
  await next.click();
  await page.getByRole("heading", { name: /Confirm your level/ }).waitFor();
  await page.locator("label", { hasText: "Both physical health and mental well-being" }).click();
  await page.locator("label", { hasText: "The ticket prices" }).click();
  await page.locator("label", { hasText: "It provides more flexibility" }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shoot(page, "onboarding-level-check");
  await next.click();
  for (const topic of ["Science", "Environment", "Travel"]) await page.getByRole("button", { name: topic }).click();
  await shoot(page, "onboarding-topics");
  await next.click();
  await next.click();
  await page.getByRole("button", { name: "Finish setup" }).click();
  await page.waitForURL(/\/welcome$/, { timeout: 120_000 });
  await page.getByText(/Loading a short placement passage/).waitFor({ state: "hidden", timeout: 60_000 }).catch(() => undefined);
  await shoot(page, "welcome-tour");
});

test("dashboard, Today, and finding articles", async ({ browser }) => {
  const page = await openAs(browser, "learner");
  await visit(page, "/dashboard");
  await shoot(page, "dashboard");
  await scrollTo(page, page.getByText("Your progress"), 24);
  await shoot(page, "dashboard-progress");

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole("button", { name: /Search/ }).first().click();
  await page.keyboard.type("bees");
  await page.getByRole("option", { name: /Honeybees/ }).first().waitFor({ timeout: 60_000 });
  await shoot(page, "command-palette");
  await page.keyboard.press("Escape");

  await visit(page, "/today");
  await shoot(page, "today");
  await scrollTo(page, page.getByText("Today's steps"), 24);
  await shoot(page, "today-steps");

  await setTodayReadingDone(DEMO_USERS.learner.id, true);
  await visit(page, "/today");
  await page.getByLabel("Your sentence").fill("Bees cool their hive the way we use fans and wet towels on a hot day.");
  await scrollTo(page, page.getByText("Bonus: reflect on your reading"), 140);
  await shoot(page, "today-reflection");
  await setTodayReadingDone(DEMO_USERS.learner.id, false);

  for (const [url, name] of [
    ["/browse", "browse"],
    ["/series", "series"],
    ["/lists", "saved-articles"],
    ["/import", "import-article"],
  ] as const) {
    await visit(page, url);
    await shoot(page, name);
  }
});

test("reading an article", async ({ browser }) => {
  const page = await openAs(browser, "learner");
  await openReader(page);
  await shoot(page, "reader");

  const word = await textRect(page, "steady", 180);
  await page.mouse.click((word.x1 + word.x2) / 2, word.y1);
  await page.getByText("Unchanging or constant").waitFor();
  await shoot(page, "reader-word-lookup");
  await page.keyboard.press("Escape");

  const phrase = await textRect(page, "Scientists call this behaviour fanning");
  await page.mouse.move(phrase.x1, phrase.y1);
  await page.mouse.down();
  await page.mouse.move(phrase.x2, phrase.y2, { steps: 8 });
  await page.mouse.up();
  await page.getByText("Add note").waitFor();
  await shoot(page, "reader-selection-tools");
  await page.keyboard.press("Escape");

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('[aria-label="Display settings"]').first().click();
  await page.getByText("Reading mode", { exact: false }).first().waitFor();
  await shoot(page, "reader-display-settings");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Enable bilingual view" }).click();
  await page.getByText(/蜂巢/).first().waitFor({ timeout: 90_000 });
  await scrollTo(page, page.getByText(/Chinese \(Simplified\)/), 140);
  await shoot(page, "reader-bilingual");
  await page.getByRole("button", { name: /bilingual view/i }).first().click();

  await openReader(page, `${READER}?level=A2`);
  await scrollTo(page, page.getByText("Reading level"), 140);
  await shoot(page, "reader-levels");

  await openReader(page);
  await scrollTo(page, page.getByText(/How was the difficulty/i), 100);
  await shoot(page, "reader-after-reading");

  await clickUntil(page.getByRole("button", { name: "Report a problem" }), page.getByLabel("What's wrong with this article?"));
  await page.getByLabel("Details (optional)").fill("The last paragraph stops in the middle of a sentence.");
  await scrollTo(page, page.getByText(/How was the difficulty/i), 100);
  await shoot(page, "reader-report-problem");
});

test("practice tools", async ({ browser }) => {
  const page = await openAs(browser, "learner");
  await openReader(page);
  await openPracticeTab(page, "Words", /colony/);
  await shoot(page, "practice-words");

  await openPracticeTab(page, "Quiz", /Why do bees beat their wings/);
  for (const answer of ["To move hot air out of the hive", "It takes heat away as it evaporates", "They have already copied the hive design"]) {
    await page.locator("label", { hasText: answer }).first().click();
  }
  await page.getByRole("button", { name: "Check answers" }).click();
  await page.getByRole("button", { name: "Try again" }).waitFor();
  await page.getByText(/You scored/).evaluate((summary) => summary.scrollIntoView({ block: "center", behavior: "instant" }));
  await shoot(page, "practice-quiz");

  await openPracticeTab(page, "Write", /Describe a time/);
  await page.getByRole("textbox").last().fill("At my old school, our class planned a clean-up day for the park. Some of us made posters, others brought gloves and bags, and two students asked a local shop for drinks.");
  await shoot(page, "practice-write");

  await openPracticeTab(page, "Notes", /Highlights & notes/);
  await shoot(page, "practice-notes");

  await openPracticeTab(page, "Ask", /like a fan in a room/);
  await shoot(page, "practice-ask");
});

test("study, progress, and settings", async ({ browser }) => {
  const page = await openAs(browser, "learner");
  await visit(page, "/study");
  await shoot(page, "study");
  await scrollTo(page, page.getByText("Your weekly study plan"), 24);
  await shoot(page, "study-plan");
  await page.evaluate(() => window.scrollTo(0, 0));

  await clickUntil(page.getByRole("button", { name: /Review \d+ due/ }).first(), page.getByRole("button", { name: "Show answer" }));
  await shoot(page, "flashcard-front");
  // Space flips the card (the documented review shortcut).
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: /Good/ }).first().waitFor();
  await shoot(page, "flashcard-back");

  await visit(page, "/study");
  await clickUntil(page.getByRole("button", { name: /Cloze review/ }).first(), page.getByLabel("Your answer"));
  await shoot(page, "cloze-review");

  for (const [url, name] of [
    ["/study/words", "vocabulary-journal"],
    ["/notes", "notes"],
    ["/progress", "progress"],
    ["/assignments", "student-assignments"],
    ["/join-class", "join-class"],
    ["/settings", "settings"],
  ] as const) {
    await visit(page, url);
    await shoot(page, name);
  }
  await visit(page, "/progress");
  await scrollTo(page, page.getByText("Reading activity"), 24);
  await shoot(page, "progress-activity");
  await visit(page, "/settings#privacy");
  await scrollTo(page, page.locator("#privacy"), 24);
  await shoot(page, "settings-privacy");
});

test("teaching", async ({ browser }) => {
  const page = await openAs(browser, "teacher");
  await visit(page, "/teacher");
  await shoot(page, "teaching");
  await visit(page, CLASSROOM);
  await shoot(page, "classroom");
  await scrollTo(page, page.getByText("Student progress"), 24);
  await shoot(page, "classroom-student-progress");

  await page.evaluate(() => window.scrollTo(0, 0));
  await clickUntil(page.getByRole("button", { name: "Assign reading" }), page.getByRole("dialog"));
  await settle(page);
  await shoot(page, "assign-reading");
  await page.keyboard.press("Escape");

  for (const [url, name] of [
    [`${CLASSROOM}/assignments/${DEMO_ASSIGNMENT_ID}/responses`, "written-responses"],
    [`${CLASSROOM}/assignments/${DEMO_ASSIGNMENT_ID}/annotations`, "class-annotations"],
    ["/teacher/text-sets", "text-sets"],
    [`/teacher/text-sets/${DEMO_TEXT_SET_ID}`, "text-set"],
  ] as const) {
    await visit(page, url);
    await shoot(page, name);
  }

  await openReader(page);
  await scrollTo(page, page.getByText("Educator tools"), 140);
  await shoot(page, "reader-educator-tools");
  await clickUntil(page.getByRole("button", { name: "Apply to your lesson" }), page.getByRole("dialog"));
  await page.getByText("Discussion questions").waitFor({ timeout: 90_000 });
  await shoot(page, "lesson-sheet");
});

test("administration", async ({ browser }) => {
  const page = await openAs(browser, "admin");
  for (const [url, name] of [
    ["/admin", "admin-dashboard"],
    ["/admin/articles", "admin-articles"],
    [`/admin/articles/${DEMO_READER_ARTICLE_ID}`, "admin-article"],
    ["/admin/reports", "admin-reports"],
    ["/admin/members", "admin-members"],
    ["/admin/organizations", "admin-organizations"],
    ["/admin/jobs", "admin-jobs"],
    ["/admin/operations", "admin-operations"],
    ["/admin/errors", "admin-errors"],
    ["/admin/errors/demo-error-render", "admin-error"],
    ["/admin/analytics", "admin-analytics"],
  ] as const) {
    await visit(page, url);
    await shoot(page, name);
  }
  await scrollTo(page, page.getByRole("heading", { name: "Web and app" }), 140);
  await shoot(page, "admin-analytics-platforms");
});

test("phone browser", async ({ browser }) => {
  const page = await openAs(browser, "learner", PHONE);
  await visit(page, "/dashboard");
  await shoot(page, "phone-dashboard");
  await openReader(page);
  await shoot(page, "phone-reader");
});

test("android app", async () => {
  const serial = process.env.ANDROID_SERIAL;
  test.skip(!serial, "Set ANDROID_SERIAL to capture the Android screenshots");
  test.setTimeout(900_000);
  const device = new AndroidDevice(serial!);
  const out = (name: string) => path.join(OUTPUT_DIR, `${name}.png`);
  const SLOW = 180_000;

  device.prepareDisplay();
  try {
    device.launchFresh();
    await device.find("Continue in browser", SLOW);
    await device.screenshot(out("mobile-sign-in"));
    await device.fill("Email", DEMO_USERS.learner.email);
    await device.fill("Password", DEMO_PASSWORD);
    device.hideKeyboard();
    await device.tap("Sign in");
    await device.find(/steps done/, SLOW);
    await device.screenshot(out("mobile-today"));

    await device.tap("Library");
    await device.find(/Matches your interest/, SLOW);
    await device.screenshot(out("mobile-library"));
    await device.tap("Words");
    await device.find("borrow", SLOW);
    await device.screenshot(out("mobile-words"));
    await device.tap("Study");
    await device.tap("Start review");
    await device.find("Show answer", SLOW);
    await device.screenshot(out("mobile-review"));
    await device.tap("Account");
    await device.find("Sign out", SLOW);
    await device.screenshot(out("mobile-account"));

    await device.tap("Today");
    await device.tap(/How Honeybees Keep Their Hive Cool, level/);
    await device.find("Reading tools", SLOW);
    // The reader reopens at the saved reading position; show the title instead.
    device.scrollToTop();
    // On a slow emulator a swipe can land as a tap on a word; close its sheet.
    if (device.nodes().some((node) => node.text === "Save word")) device.back();
    await device.screenshot(out("mobile-article"));
    // Long-press a word to select it, then highlight it and open the highlight sheet.
    // The paragraph's center can fall between two lines (selecting nothing),
    // so press there, then half a line above and below.
    for (const dy of [0, -20, 20]) {
      await device.longPress(/^On a hot summer afternoon/, dy);
      if (await device.find("Highlight", 10_000).then(() => true, () => false)) break;
      if (device.nodes().some((node) => node.text === "Save word")) device.back();
      if (dy === 20) throw new Error("No selection bar after long-pressing the first paragraph");
    }
    await device.tap("Highlight");
    await device.find("Delete highlight", SLOW);
    await device.screenshot(out("mobile-highlight"));
    await device.tap("Close");
    await device.tap("Reading tools");
    await device.find("Key words");
    await device.screenshot(out("mobile-reading-tools"));
    await device.tap("Key words");
    await device.find("colony", SLOW);
    await device.screenshot(out("mobile-key-words"));
    device.back();
    await device.tap("Reading tools");
    await device.tap("Translate");
    await device.tap("Chinese (Simplified)");
    await device.find(/蜂巢/, SLOW);
    await device.screenshot(out("mobile-translate"));
  } finally {
    device.restoreDisplay();
  }
});
