import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import pg from "pg";
import { noAxeProblems } from "./axe";

const url = process.env.STAND_IN_DATABASE_URL;
test.skip(!url, "Needs the local sign-in stand-in and throwaway Postgres");

test("find, edit and reuse an answer across ten jobs, then resume a draft", async ({ page, context }) => {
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
  try {
    await db.query("insert into profiles(user_id,ready_at,skills) values ($1,now(),'{Python}')", [id]);
    await db.query(
      "insert into saved_answers(user_id,qkey,question,answer) values($1,'phone','Phone','Test answer'),($1,'visa @review-unknown','Visa','Review me')",
      [id],
    );
    await db.query(
      `insert into jobs(id,ats,board,ats_job_id,company,domain,title,url,apply_url,level,content_hash)
      select $1||n,'lever','example',n,'Example','example.org','Role '||n,'https://example.org','https://example.org','mid','hash' from generate_series(1,11) n`,
      [id],
    );
    await db.query(
      `insert into applications(user_id,job_id,stage,company,domain,title,url)
      select $1,id,'saved',company,domain,title,url from jobs where id like $1||'%'`,
      [id],
    );
    await page.goto("/app?view=profile");
    await page.getByRole("searchbox", { name: "Search saved answers" }).fill("phone");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Edit answer").fill("New answer");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("New answer", { exact: true })).toBeVisible();
    await expect(page.getByRole("status").getByText("Answer updated.", { exact: true })).toBeVisible();
    await noAxeProblems(page);
    await page.goto("/app?view=applications");
    await page.getByRole("button", { name: "Select first 10" }).click();
    await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(10);
    await page.getByRole("button", { name: "Prepare 10 jobs" }).click();
    await expect(page.getByRole("heading", { name: "Drafts and schedules 10" })).toBeVisible();
    await page.locator("summary").first().click();
    await expect(page.locator("details[open]").first().getByRole("textbox", { name: /Phone/ })).toHaveValue("New answer");
    await noAxeProblems(page);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Drafts and schedules 10" })).toBeVisible();
    await page.locator("summary").first().click();
    await expect(page.locator("[data-ascend-form][open] [data-ascend-key=phone]")).toHaveValue("New answer");
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "I submitted on the employer site" }).click();
    await expect(page.getByRole("heading", { name: "Drafts and schedules 9" })).toBeVisible();
    await page.goto("/app?view=schedule");
    await expect(page.getByText("Marked applied · Delivery unverified")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  } finally {
    await db.query("delete from profiles where user_id=$1", [id]);
    await db.query("delete from jobs where id like $1||'%'", [id]);
    await db.end();
  }
});
