import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { db } from "../src/lib/db";
test.skip(process.env.DEMO_MODE !== "true", "Demo only");
test.afterAll(async () => db.$disconnect());
test("login, dashboard, navigation, keyboard search, filters and playback", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Call outcomes")).toBeVisible();
  await expect(page.locator(".trend svg").first()).toBeVisible();
  await page.screenshot({ path: "test-results/dashboard.png" });
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  console.log(
    "Accessibility findings",
    axe.violations.map((v) => [v.id, v.nodes[0].target]),
  );
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search workspace").last().fill("Ananya");
  await expect(
    page.getByRole("dialog").getByRole("link").first(),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Recent Calls", exact: true }).click();
  await page.getByLabel("All statuses").selectOption("Answered");
  await expect(
    page.locator("tbody tr").first().getByText("Answered"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Play recording" }).first().click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.getByLabel("Playback speed").selectOption("1.5");
  await page.getByRole("button", { name: "Pause" }).click();
  await page.getByText("Full page").click();
  await expect(page.getByText("Staff notes")).toBeVisible();
  await page.goto("/calls/history?transcript=PENDING&recording=Available");
  await page.locator("tbody a").first().click();
  await page
    .getByRole("button", { name: "Generate transcript", exact: true })
    .click();
  await expect(page.getByPlaceholder("Search transcript")).toBeVisible();
  await expect(page.locator("article").first()).toContainText(
    "admission process",
  );
  for (const url of [
    "calls/history",
    "leads",
    "follow-ups",
    "analytics",
    "team",
    "integrations",
    "help",
    "profile",
    "exports",
  ]) {
    await page.goto("/" + url);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.locator("main .skeleton")).toHaveCount(0);
    if (url === "follow-ups") {
      await page.getByLabel("List", { exact: true }).selectOption("Calendar");
      await expect(page.locator(".month")).toBeVisible();
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(page.locator(".month")).toBeVisible();
    }
    if (url === "analytics")
      await expect(page.getByText("Calls by hour (IST)")).toBeVisible();
    await expect(page.locator("main [role=alert]")).toHaveCount(0);
    if (url === "integrations")
      await expect(page.getByText("Simulated timeout").first()).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await expect(page.getByText("Call outcomes")).toBeVisible();
  await page.screenshot({ path: "test-results/mobile.png", fullPage: true });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});
test("create lead, reject duplicate, schedule and complete callback", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("New enquiry").click();
  const phone = "0000" + Date.now().toString().slice(-6);
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Contact name").fill("Test Applicant");
  await modal.getByLabel("Phone").fill(phone);
  await modal.getByLabel("Interested course").fill("BBA");
  await modal.getByText("Create lead").click();
  await expect(modal).toHaveCount(0);
  await page.goto("/leads?q=" + phone);
  await page.getByText("Test Applicant", { exact: false }).first().click();
  await page.getByText("Schedule follow-up").click();
  await modal.getByText("Schedule follow-up").last().click();
  await expect(modal).toHaveCount(0);
  await page.getByText("Admissions callback").click();
  await page.getByText("Mark completed").click();
  await expect(page.locator(".badge.completed")).toBeVisible();
  const lead = await db.lead.findFirstOrThrow({
    where: { contact: { phone: "+91" + phone } },
  });
  const repeat = await page.request.post("/api/leads", {
    data: {
      phone,
      name: "Test Applicant",
      course: "BBA",
      source: "Walk-in",
      status: "NEW_ENQUIRY",
      intent: "UNKNOWN",
    },
    headers: { origin: process.env.APP_URL! },
  });
  expect(repeat.status()).toBe(409);
  await db.followUp.deleteMany({ where: { leadId: lead.id } });
  await db.lead.delete({ where: { id: lead.id } });
  await db.notification.deleteMany({ where: { href: "/leads/" + lead.id } });
  await db.contact.delete({ where: { id: lead.contactId } });
});
test("staff account, keyboard navigation, dark theme and restricted media", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Work email").fill("staff@demo.test");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Call outcomes")).toBeVisible();
  await expect(page.getByText("Team Members")).toHaveCount(0);
  await page.getByLabel("Toggle theme").click();
  await expect(page.locator("html")).toHaveClass("dark");
  await page.getByLabel("Toggle sidebar").click();
  await page.goto("/calls/history?recording=Available");
  await expect(page.locator(".shell")).toHaveClass(/mini/);
  await page.locator("tbody a").first().click();
  await expect(page.getByText("Staff notes")).toBeVisible();
  await expect(page.getByText("Download", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Transcript", { exact: true })).toHaveCount(0);
  const id = page.url().split("/").pop();
  const response = await page.request.get(
    "/api/calls/" + id + "/recording/download",
  );
  expect(response.status()).toBe(403);
  await page.screenshot({ path: "test-results/dark.png" });
  await page.goto("/integrations");
  await expect(page.getByText("Access denied")).toBeVisible();
  await page.getByLabel("Profile menu").click();
  await page.getByText("Sign out").click();
  await expect(page).toHaveURL(/login$/);
});
test("removed admin surfaces stay inaccessible", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Call outcomes")).toBeVisible();
  await expect(page.locator(".trend svg").first()).toBeVisible();
  await expect(page.locator(".pie svg").first()).toBeVisible();
  await page.screenshot({ path: "test-results/dashboard.png" });
  await page.getByRole("link", { name: "Integrations", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Processing log" }),
  ).toBeVisible();
  await expect(page.getByText("Audit history", { exact: true })).toHaveCount(0);
  await expect(page.locator('a[href="/settings"]')).toHaveCount(0);
  const response = await page.request.get("/api/integrations");
  expect(response.ok()).toBeTruthy();
  expect((await response.json()).data).not.toHaveProperty("audit");
  const removed = await page.request.get("/settings");
  expect(removed.status()).toBe(404);
});
