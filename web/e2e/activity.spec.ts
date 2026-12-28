import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import pg from "pg";
import { noAxeProblems } from "./axe";

const url = process.env.STAND_IN_DATABASE_URL;
test.skip(!url, "Requires isolated Postgres and the local sign-in stand-in");

test("plan a message, filter the week and confirm a manual LinkedIn send", async ({ page, context }) => {
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  const id = randomUUID();
  await context.addCookies([
    {
      name: "__Secure-neon-auth.session_token",
      value: id,
      domain: "localhost",
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  try {
    await db.query("insert into profiles(user_id,ready_at,skills) values ($1,now(),'{Python}')", [id]);
    await db.query(
      `insert into applications(user_id,job_id,company,domain,title,url,stage) values
      ($1,$1,'Example','example.org','Product engineer','','saved'),
      ($1,$1||'-2','Sample','example.org','Analyst','','applied')`,
      [id],
    );
    await page.goto("/app?view=messages");
    await page.getByRole("button", { name: "New message" }).click();
    await page.getByRole("button", { name: "LinkedIn", exact: true }).click();
    await page.getByLabel("LinkedIn profile of recipient").fill("https://www.linkedin.com/in/test-contact?ref=abc");
    await page.getByRole("button", { name: "Draft from profile" }).click();
    await expect(page.getByLabel("Message text")).toHaveValue(/Python/);
    const tomorrow = await page.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(11, 0, 0, 0);
      return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    });
    await page.getByLabel(/Remind me on/).fill(tomorrow);
    await fits();
    await noAxeProblems(page);
    await page.getByRole("button", { name: "Set reminder" }).click();
    await expect(page.getByText("Reminder", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Schedule", exact: true }).click();
    await page.getByRole("button", { name: /, 1 scheduled$/ }).click();
    await page.getByRole("searchbox", { name: "Search activity" }).fill("missing");
    await expect(page.getByText("No matches")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.getByText("Reminder", { exact: true }).click();
    await expect(page.getByRole("link", { name: "Open LinkedIn" })).toHaveAttribute(
      "href",
      "https://www.linkedin.com/in/test-contact",
    );
    await fits();
    await noAxeProblems(page);
    await page.getByRole("button", { name: "Cancel reminder" }).click();
    await page.getByText("Draft", { exact: true }).click();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Mark sent" }).click();
    await expect(page.getByText("Marked sent", { exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: /History 1/ }).click();
    await expect(page.getByText("Marked sent", { exact: true })).toBeVisible();
    expect((await db.query("select stage from applications where user_id=$1 and job_id=$1", [id])).rows[0].stage).toBe("saved");
  } finally {
    await db.query("delete from profiles where user_id=$1", [id]);
    await db.end();
  }
});
