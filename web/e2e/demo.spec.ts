import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const noAxeProblems = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
};
const list = (page: Page) => page.getByRole("region", { name: "Jobs that fit you" });

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (err) => { throw err; });
});

test("the front page shows real jobs and changes them with the country", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Software jobs that fit you");
  const jobs = page.getByRole("region", { name: "Open jobs right now" });
  await expect(jobs.getByRole("listitem")).toHaveCount(5);
  const before = await jobs.getByRole("listitem").first().textContent();
  await jobs.getByLabel("Country").selectOption("US");
  await expect(jobs.getByRole("listitem").first()).not.toHaveText(before!);
  await noAxeProblems(page);
});

test("the demo goes from a job to its answers to the list of applications", async ({ page, isMobile }) => {
  await page.goto("/demo");
  if (isMobile) await list(page).getByRole("listitem").first().getByRole("link").click();
  await expect(page.getByRole("heading", { name: "What they ask for" })).toBeVisible();
  await noAxeProblems(page);

  await page.getByRole("link", { name: "Get my answers ready" }).click();
  await expect(page.getByRole("heading", { name: "Ready to copy" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("maya@example.com")).toBeVisible();
  await noAxeProblems(page);

  await page.getByRole("button", { name: "I sent it" }).click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Applications/ }).click();
  await expect(page.getByText("sent today")).toBeVisible();
  await noAxeProblems(page);
});

test("search, the phone's back button and the profile work", async ({ page, isMobile }) => {
  await page.goto("/demo");
  await page.getByLabel("Search jobs").fill("zzzz-no-such-job");
  await expect(page.getByText("No jobs match all of this")).toBeVisible();
  await page.getByLabel("Search jobs").fill("");
  await expect(list(page).getByRole("listitem").first()).toBeVisible();
  if (isMobile) {
    await list(page).getByRole("listitem").first().getByRole("link").click();
    await expect(list(page)).toBeHidden();
    await page.goBack();
    await expect(list(page)).toBeVisible();
  }
  await page.goto("/demo?view=profile");
  await page.getByRole("button", { name: "Remove Python" }).click();
  await expect(page.getByRole("button", { name: "Remove Python" })).toBeHidden();
  await page.getByLabel("Add a skill").fill("python");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove Python" })).toBeVisible();
  await noAxeProblems(page);
});

test("signed-out visitors cannot reach the account or anyone's data", async ({ page, request }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/auth\/sign-in/);
  await noAxeProblems(page);
  for (const path of ["/api/jobs?as=me", "/api/jobs/x?as=me", "/api/jobs/x/form?as=me", "/api/scan"]) expect((await request.get(path)).status()).toBe(401);
});
