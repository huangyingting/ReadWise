import { test, expect, TEST_ARTICLE_ID } from "./support/fixtures";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import {
  addSessionCookie,
  createSessionForUser,
  createUserWithSession,
  seedTeacherClassroom,
} from "./support/seed";
import { selectDropdownOption } from "./support/select-dropdown";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100";
const INVALID_ATTRIBUTE_WARNING_PATTERNS = [
  "non-boolean attribute `invalid`",
  "non-boolean attribute invalid",
];

type SessionSeed = {
  sessionToken: string;
  expires: Date;
};

async function openSessionPage(
  browser: Browser,
  session: SessionSeed,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: BASE_URL });
  await addSessionCookie(context, session.sessionToken, session.expires);
  const page = await context.newPage();
  return { context, page };
}

async function expectSeededReader(page: Page) {
  await expect(page).toHaveURL(new RegExp(`/reader/${TEST_ARTICLE_ID}$`));
  await expect(
    page.getByRole("heading", { name: "E2E Critical Reading Smoke Article" }),
  ).toBeVisible();
}

function capturePageErrors(page: Page): string[] {
  const messages: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      messages.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    messages.push(error.message);
  });
  return messages;
}

function invalidAttributeWarnings(messages: string[]): string[] {
  return messages.filter((message) =>
    INVALID_ATTRIBUTE_WARNING_PATTERNS.some((pattern) =>
      message.toLowerCase().includes(pattern),
    ),
  );
}

function isExpectedIntentional500(message: string): boolean {
  return (
    message.includes("Failed to load resource: the server responded with a status of 500") ||
    message.includes("500 (Internal Server Error)")
  );
}

test("shows onboarding for an authenticated reader without a profile", async ({
  signIn,
  page,
}) => {
  await signIn({
    onboarded: false,
  });

  await page.goto("/onboarding");
  await expect(
    page.getByRole("heading", { name: "Welcome to ReadWise" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your English level" })).toBeVisible();

  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/onboarding$/);
});

test("opens dashboard, browse, reader, and admin with a seeded admin session", async ({
  adminPage: page,
}) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "For You" })).toBeVisible();
  await expect(page.getByRole("link", { name: /E2E Critical Reading/ })).toBeVisible();

  await page.goto("/browse");
  await expect(page.getByRole("heading", { name: "Browse" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "All categories" })).toBeVisible();
  const articleLink = page.getByRole("link", { name: /E2E Critical Reading/ }).first();
  await expect(articleLink).toHaveAttribute("href", `/reader/${TEST_ARTICLE_ID}`);

  await page.goto(`/reader/${TEST_ARTICLE_ID}`);
  await expectSeededReader(page);
  await expect(page.getByLabel("Display settings")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Practice tools", exact: true }),
  ).toBeVisible();

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Overview")).toBeVisible();
  await expect(page.getByText(/Signed in as/)).toBeVisible();
});

test("assignment lifecycle round trip updates student and teacher progress", async ({
  browser,
  playwright,
}, testInfo) => {
  test.setTimeout(240_000);
  const { teacher, student, classroom } = await seedTeacherClassroom();
  const [teacherSession, studentSession, outsiderSession] = await Promise.all([
    createSessionForUser(teacher.id),
    createSessionForUser(student.id),
    createUserWithSession({ role: "Reader" }),
  ]);

  // `next dev` compiles each route on first hit, and a cold compile while
  // another page is open can trigger a Fast Refresh full reload that aborts the
  // next navigation. Compile the pages this test visits up front.
  const prewarm = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    extraHTTPHeaders: { cookie: `next-auth.session-token=${teacherSession.sessionToken}` },
  });
  for (const path of ["/settings", "/assignments", `/teacher/classrooms/${classroom.id}`, `/reader/${TEST_ARTICLE_ID}`, "/forbidden"]) {
    await prewarm.get(path, { timeout: 120_000 });
  }
  await prewarm.dispose();

  const teacherActor = await openSessionPage(browser, teacherSession);
  const studentActor = await openSessionPage(browser, studentSession);
  const outsiderActor = await openSessionPage(browser, outsiderSession);

  const { context: teacherContext, page: teacherPage } = teacherActor;
  const { context: studentContext, page: studentPage } = studentActor;
  const { context: outsiderContext, page: outsiderPage } = outsiderActor;
  const teacherPageErrors = capturePageErrors(teacherPage);
  const studentPageErrors = capturePageErrors(studentPage);
  const outsiderPageErrors = capturePageErrors(outsiderPage);

  try {
    await teacherPage.goto("/settings");
    const englishLevelSelect = teacherPage.getByLabel("English level");
    await expect(englishLevelSelect).toBeVisible();
    await selectDropdownOption(
      teacherPage,
      "English level",
      "Select a level…",
    );
    // Skip native constraint validation so the form's own level check runs.
    // Target the profile form once it is hydrated: other forms on the page
    // can render before it.
    const saveProfile = teacherPage.getByRole("button", {
      name: "Save profile & reading preferences",
    });
    await teacherPage
      .locator("form", { has: saveProfile })
      .evaluate((form) => form.setAttribute("novalidate", "true"));
    await saveProfile.click();
    const levelError = teacherPage.getByText("Please select your English level.");
    await expect(levelError).toBeVisible();
    await expect(englishLevelSelect).toHaveAttribute("aria-invalid", "true");
    const levelErrorId = await levelError.getAttribute("id");
    expect(levelErrorId).toBeTruthy();
    const levelDescribedBy = (await englishLevelSelect.getAttribute("aria-describedby")) ?? "";
    expect(levelDescribedBy.split(/\s+/)).toContain(levelErrorId!);
    await englishLevelSelect.focus();
    await expect(englishLevelSelect).toBeFocused();

    await studentPage.goto("/assignments");
    await expect(studentPage.getByRole("heading", { name: "Assignments" })).toBeVisible();
    await expect(studentPage.getByText("No assignments yet")).toBeVisible();

    await studentPage.goto(`/teacher/classrooms/${classroom.id}`);
    await expect(studentPage).toHaveURL(/\/forbidden$/);

    await teacherPage.route(
      `**/api/v1/classrooms/${classroom.id}/article-options*`,
      async (route) => {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "Search temporarily unavailable" }),
        });
      },
      { times: 2 },
    );
    await teacherPage.goto(`/teacher/classrooms/${classroom.id}`);
    await expect(teacherPage.getByRole("heading", { name: "E2E Reading Group" })).toBeVisible();
    await teacherPage.getByRole("button", { name: "Assign reading" }).click();
    await expect(
      teacherPage.getByRole("dialog", { name: "Assign a reading" }),
    ).toBeVisible();
    const articleSearchError = teacherPage.getByText(
      "Could not refresh article results. Showing recent matches.",
    );
    await expect(articleSearchError).toBeVisible();
    const articleSearchInput = teacherPage.getByLabel("Find article");
    await expect(articleSearchInput).toHaveAttribute("aria-invalid", "true");
    const articleSearchErrorId = await articleSearchError.getAttribute("id");
    expect(articleSearchErrorId).toBeTruthy();
    const articleSearchDescribedBy = (await articleSearchInput.getAttribute("aria-describedby")) ?? "";
    expect(articleSearchDescribedBy).toContain("article-picker-help");
    expect(articleSearchDescribedBy.split(/\s+/)).toContain(articleSearchErrorId!);
    await articleSearchInput.focus();
    await expect(articleSearchInput).toBeFocused();
    const instructionsField = teacherPage.getByLabel("Instructions (optional)");
    await instructionsField.focus();
    await expect(instructionsField).toBeFocused();
    await expect(teacherPage.getByText("No assignments yet.")).toBeVisible();

    await teacherPage
      .getByRole("button", { name: /E2E Critical Reading Smoke Article/ })
      .click();
    await teacherPage.getByLabel("Instructions (optional)").fill("Read and summarize the article.");
    const assignmentResponsePromise = teacherPage.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/v1/classrooms/${classroom.id}/assignments`),
    );
    await teacherPage.getByRole("button", { name: "Assign article" }).click();
    const assignmentResponse = await assignmentResponsePromise;
    expect(assignmentResponse.status()).toBe(201);
    const assignmentPayload = (await assignmentResponse.json()) as {
      assignment: { id: string };
    };

    const teacherPendingRow = teacherPage
      .locator("li")
      .filter({ hasText: "E2E Critical Reading Smoke Article" })
      .filter({ hasText: /1 not started/ })
      .first();
    await expect(teacherPendingRow).toBeVisible({ timeout: 60_000 });

    await studentPage.goto("/assignments");
    const studentAssignmentRow = studentPage
      .locator("li")
      .filter({ hasText: "E2E Critical Reading Smoke Article" })
      .first();
    const assignmentLink = studentAssignmentRow.getByRole("link", {
      name: "E2E Critical Reading Smoke Article",
    });
    await expect(assignmentLink).toBeVisible({ timeout: 60_000 });
    await expect(assignmentLink).toHaveAttribute("href", `/reader/${TEST_ARTICLE_ID}`);
    await expect(studentAssignmentRow).toContainText("Read and summarize the article.");

    await studentPage.goto(`/reader/${TEST_ARTICLE_ID}`);
    await expectSeededReader(studentPage);

    await studentPage.goto("/assignments");
    const markComplete = studentAssignmentRow.getByRole("button", {
      name: "Mark complete",
    });

    let releaseFailureRequest: () => void = () => {};
    const failureRequestGate = new Promise<void>((resolve) => {
      releaseFailureRequest = () => resolve();
    });
    await studentPage.route(
      "**/api/v1/assignments/*/completion",
      async (route) => {
        await failureRequestGate;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "Temporary completion outage" }),
        });
      },
      { times: 1 },
    );
    await markComplete.click();
    await expect(studentAssignmentRow.getByRole("button", { name: "Saving…" })).toBeVisible();
    releaseFailureRequest();
    await expect(studentAssignmentRow.getByText("Temporary completion outage")).toBeVisible();
    await expect(markComplete).toBeVisible();

    let releaseSuccessRequest: () => void = () => {};
    const successRequestGate = new Promise<void>((resolve) => {
      releaseSuccessRequest = () => resolve();
    });
    await studentPage.route(
      "**/api/v1/assignments/*/completion",
      async (route) => {
        await successRequestGate;
        await route.continue();
      },
      { times: 1 },
    );
    await markComplete.click();
    await expect(studentAssignmentRow.getByRole("button", { name: "Saving…" })).toBeVisible();
    releaseSuccessRequest();
    await expect(studentAssignmentRow.getByText("Completed").first()).toBeVisible({
      timeout: 60_000,
    });
    await expect(studentAssignmentRow.getByRole("button", { name: "Mark complete" })).toHaveCount(0);

    await teacherPage.reload();
    const teacherCompleteRow = teacherPage
      .locator("li")
      .filter({ hasText: "E2E Critical Reading Smoke Article" })
      .filter({ hasText: /1 completed/ })
      .first();
    await expect(teacherCompleteRow).toBeVisible({ timeout: 60_000 });

    await outsiderPage.goto("/assignments");
    await expect(outsiderPage.getByRole("heading", { name: "Assignments" })).toBeVisible();
    await expect(outsiderPage.getByText("No assignments yet")).toBeVisible();

    const outsiderAttempt = await outsiderPage.request.post(
      `/api/v1/assignments/${assignmentPayload.assignment.id}/completion`,
      { data: { status: "COMPLETED" } },
    );
    expect(outsiderAttempt.status()).toBe(404);

    const allPageErrors = [
      ...teacherPageErrors,
      ...studentPageErrors,
      ...outsiderPageErrors,
    ];
    const unexpectedPageErrors = allPageErrors.filter(
      (message) => !isExpectedIntentional500(message),
    );
    expect(unexpectedPageErrors).toEqual([]);
    expect(invalidAttributeWarnings(allPageErrors)).toEqual([]);
  } finally {
    await Promise.all([
      teacherContext.close(),
      studentContext.close(),
      outsiderContext.close(),
    ]);
  }
});

test.describe("mobile-ish reader", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
  });

  test("keeps core reading controls usable on a narrow viewport", async ({
    signIn,
    mobilePage: page,
  }) => {
    await signIn();

    await page.goto(`/reader/${TEST_ARTICLE_ID}`);
    await expectSeededReader(page);

    await page.getByLabel("Display settings").click();
    await expect(
      page.getByRole("dialog", { name: "Display settings" }),
    ).toBeVisible();
    await expect(page.getByLabel("Increase text size")).toBeVisible();

    const horizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(horizontalOverflow).toBeLessThanOrEqual(1);
  });
});
