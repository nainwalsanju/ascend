import { randomUUID } from "node:crypto";
import pg from "pg";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { noAxeProblems } from "./axe";

const list = (page: Page) => page.getByRole("region", { name: "Jobs that fit you" });

// Source credits are separate links below the results.
const jobLinks = (region: Locator) => region.getByRole("listitem").getByRole("link");

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (err) => {
    throw err;
  });
});

test("the front page shows current jobs and opens interview prep", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("From job search");
  const example = page.getByRole("group", { name: "Explore an example application" });
  await page.getByRole("link", { name: "See interview prep" }).click();
  await expect(page.getByText(/Practice questions based on the post/)).toBeVisible();
  await page.goto("/");
  await example.getByRole("button", { name: /Assessment/ }).click();
  await expect(page.getByText("Take-home exercise")).toBeVisible();
  const jobs = page.getByRole("region", { name: "Search open jobs" });
  const count = await jobs.locator("strong").innerText();
  const available = Number(count.replaceAll(",", ""));
  expect(available).toBeGreaterThan(0);
  await expect(jobLinks(jobs)).toHaveCount(Math.min(6, available));
  await noAxeProblems(page);
});

test("the front page filters jobs by word, kind of work and country", async ({ page }) => {
  const url = process.env.STAND_IN_DATABASE_URL;
  test.skip(!url, "Requires the local sign-in stand-in and its throwaway database");
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  // The live feed may have no housekeeping jobs, or the same worldwide job first in both countries.
  const board = randomUUID();
  try {
    await db.query(
      `insert into jobs(id,ats,board,ats_job_id,company,domain,title,url,apply_url,level,content_hash,countries,roles)
       select source || ':' || $1 || ':' || n, source, $1, n, 'Fixture ' || $1, '', title,
         'https://example.invalid/job','https://example.invalid/apply','mid','sample',array[country],array[role]
       from (values
         ('1','Housekeeping lead','IN','hospitality','himalayas'),
         ('2','Housekeeping software developer','IN','backend','lever'),
         ('3','Housekeeping supervisor','US','hospitality','lever'),
         ('4','Kitchen manager','IN','hospitality','lever')
       ) as listings(n,title,country,role,source)`,
      [board],
    );
    await page.goto("/");
    const jobs = page.getByRole("region", { name: "Search open jobs" });
    const links = jobLinks(jobs);
    const credit = jobs.getByRole("link", { name: "Himalayas", exact: true });
    await jobs.getByLabel("Job title, company or city").fill("housekeeping " + board);
    await expect(links).toHaveCount(2);
    await expect(links.filter({ hasText: "Housekeeping software developer" })).toHaveCount(1);
    await jobs.getByLabel("Kind of work").selectOption("Hotels, shops and food");
    await expect(links).toHaveCount(1);
    await expect(links).toContainText("Housekeeping lead");
    await expect(credit).toHaveAttribute("href", "https://himalayas.app");
    await jobs.getByLabel("Country you can work in").selectOption("US");
    await expect(links).toContainText("Housekeeping supervisor");
    await expect(credit).toHaveCount(0);
    await noAxeProblems(page);
  } finally {
    await db.query("delete from jobs where board = $1 and ats in ('lever','himalayas')", [board]);
    await db.end();
  }
});

test("the demo goes from a job to its answers to the list of applications", async ({ page, isMobile }) => {
  await page.goto("/demo");
  if (isMobile) await list(page).getByRole("listitem").first().getByRole("link").click();
  await expect(page.getByRole("heading", { name: "What they ask for" })).toBeVisible();
  // A phone navigates to the job first. Next can stream its metadata after the content.
  await expect(page).toHaveTitle(/Demo.*Ascend/);
  await noAxeProblems(page);

  await page.getByRole("link", { name: "Get my answers ready" }).click();
  await expect(page.getByRole("heading", { name: "Ready to copy" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("maya@example.com")).toBeVisible();
  await noAxeProblems(page);

  await page.getByRole("button", { name: "I sent it" }).click();
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: /Applications/ })
    .click();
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
  for (const path of ["/api/jobs?as=me", "/api/jobs/x?as=me", "/api/jobs/x/form?as=me", "/api/scan"])
    expect((await request.get(path)).status()).toBe(401);
});
