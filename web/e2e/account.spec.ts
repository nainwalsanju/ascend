import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import pg from "pg";

// The whole life of an account against real sign-in. The emailed code is stored hashed, so the test, which has the
// whole database, finds it by trying every 6-digit code. Runs only when ACCOUNT_TEST_DATABASE_URL points at the database
// behind BASE_URL. It closes the account it makes.
const url = process.env.ACCOUNT_TEST_DATABASE_URL;
test.skip(!url, "needs ACCOUNT_TEST_DATABASE_URL");
test.describe.configure({ mode: "serial", timeout: 120_000 });

const db = new pg.Pool({ connectionString: url?.replace("sslmode=require", "sslmode=verify-full"), max: 1 });
test.afterAll(() => db.end());

const seen = new Set<string>();
const newestCode = async (email: string) => {
  let hash = "";
  await expect.poll(async () => {
    const { rows } = await db.query("select value from neon_auth.verification where identifier like '%' || $1 order by \"createdAt\" desc limit 1", [email]);
    hash = rows[0]?.value?.split(":")[0] ?? "";
    return hash !== "" && !seen.has(hash);
  }, { timeout: 15_000 }).toBe(true);
  seen.add(hash);
  for (let n = 0; n < 1_000_000; n++) {
    const code = String(n).padStart(6, "0");
    if (createHash("sha256").update(code).digest("base64url") === hash) return code;
  }
  throw new Error("the stored code is not a plain SHA-256 hash any more");
};
const go = (page: Page, name: RegExp) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();

test("sign up, set up, use it, come back, reset the password and close the account", async ({ page, browser }, info) => {
  const email = `ascend-check-${info.project.name}-${Date.now()}@example.com`;
  const [first, second] = ["first-password-1", "second-password-2"];

  await page.goto("/auth/sign-up");
  await page.getByLabel("Name").fill("Test Person");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(first);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.getByLabel("Code").fill("000000");
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await expect(page.getByText("That code is wrong or too old")).toBeVisible();
  await page.getByLabel("Code").fill(await newestCode(email));
  await page.getByRole("button", { name: "Confirm my email" }).click();

  // first visit
  await expect(page.getByRole("heading", { name: "Three things, then your jobs" })).toBeVisible({ timeout: 20_000 });
  expect((await new AxeBuilder({ page }).withTags(["wcag2aa", "wcag22aa"]).analyze()).violations.map((v) => v.id)).toEqual([]);
  await expect(page.getByRole("button", { name: "Show my jobs" })).toBeDisabled();
  const paper = await browser.newPage();
  await paper.setContent("<h1>Test Person</h1><p>Pune, India</p><p>+91 00000 00000</p><p>" + "Backend engineer who builds services with Python and Kafka. ".repeat(8) + "</p>");
  await page.getByLabel(/Choose your resume/).setInputFiles({ name: "Test_Resume.pdf", mimeType: "application/pdf", buffer: await paper.pdf() });
  await paper.close();
  for (const skill of ["Python", "Kafka"]) await expect(page.getByRole("button", { name: `Remove ${skill}` })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Remove India" })).toBeVisible(); // read from the resume
  await page.getByLabel("Add a skill").fill("redis");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove Redis" })).toBeVisible();
  await page.getByText("Backend", { exact: true }).click();
  await page.getByRole("button", { name: "Show my jobs" }).click();
  const list = page.getByRole("region", { name: "Jobs that fit you" });
  await expect(list.getByRole("listitem").first()).toBeVisible({ timeout: 20_000 });

  // save details, mark a job as sent, and find both again after a reload
  await go(page, /Profile/);
  await page.getByLabel("First name").fill("Testing");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Details saved.")).toBeVisible();
  await go(page, /Jobs/);
  await list.getByRole("listitem").first().getByRole("link").click();
  await page.getByRole("link", { name: "Get my answers ready" }).click();
  await page.getByRole("button", { name: "I sent it" }).click({ timeout: 20_000 });
  await expect(page.getByText("is in your applications.")).toBeVisible();
  await page.goto("/app?view=applications");
  await expect(page.getByText("sent today")).toBeVisible();
  await page.goto("/app?view=profile");
  await expect(page.getByLabel("First name")).toHaveValue("Testing");

  // sign out, wrong password, then a reset
  await go(page, /Account/);
  await expect(page.getByText("Running Ascend")).toHaveCount(0); // only the owner sees this
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/app");
  await expect(page).toHaveURL(/sign-in/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("do not match an account")).toBeVisible();
  await page.goto("/auth/reset");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send me a code" }).click();
  await page.getByLabel("Code").fill(await newestCode(email));
  await page.getByLabel("New password").fill(second);
  await page.getByRole("button", { name: "Set the new password" }).click();
  await expect(list.getByRole("listitem").first()).toBeVisible({ timeout: 20_000 });

  // close the account: the wrong password changes nothing, the right one removes everything
  await go(page, /Account/);
  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.getByLabel("Your password, to confirm").fill(first);
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByText("nothing was deleted")).toBeVisible();
  const { rows } = await db.query('select id from neon_auth."user" where email = $1', [email]);
  expect(rows).toHaveLength(1);
  await page.getByLabel("Your password, to confirm").fill(second);
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page).toHaveURL(/closed=1/, { timeout: 20_000 });
  expect((await db.query('select 1 from neon_auth."user" where email = $1', [email])).rows).toEqual([]);
  for (const table of ["profiles", "applications", "saved_answers"]) expect((await db.query(`select 1 from ${table} where user_id = $1`, [rows[0].id])).rows).toEqual([]);
});
