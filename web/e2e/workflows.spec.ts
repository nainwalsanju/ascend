import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import pg from "pg";
import { noAxeProblems } from "./axe";

const url = process.env.STAND_IN_DATABASE_URL;
test.skip(!url, "Requires isolated Postgres and the local sign-in stand-in");
test("a daily match becomes a private interview with a reply and a calendar file", async ({ page, context }, info) => {
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  const user = randomUUID(),
    hr = randomUUID(),
    company = randomUUID(),
    job = "ascend:" + randomUUID();
  const signIn = async (value: string) => {
    await context.clearCookies();
    await context.addCookies([
      {
        name: "__Secure-neon-auth.session_token",
        value,
        domain: "localhost",
        path: "/",
        secure: true,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
  };
  async function capture(name: string) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    if (process.env.ASCEND_PROOF)
      await page.screenshot({ path: process.env.ASCEND_PROOF + "/" + info.project.name + "-" + name + ".png", fullPage: true });
    await noAxeProblems(page);
  }
  try {
    await db.query(
      "insert into companies(id,name,website,city,country,status) values($1,'Summit Labs',$2,'Pune','IN','approved')",
      [company, company + ".example"],
    );
    await db.query("insert into company_people(user_id,company_id,email) values($1,$2,'team@example.invalid')", [hr, company]);
    await db.query(
      `insert into profiles(user_id,facts,skills,search,ready_at,resume_name) values($1,
      '{"first_name":"Sam","last_name":"Example","email":"sam@example.invalid"}','{Python,SQL}',
      '{"roles":["backend"],"workIn":["IN"],"levels":["mid"],"remoteOnly":true}',now(),'resume.pdf')`,
      [user],
    );
    await db.query("insert into resume_files(user_id,name,pdf) values($1,'resume.pdf',$2)", [user, Buffer.from("synthetic")]);
    await db.query(
      `insert into jobs(id,ats,board,ats_job_id,company,domain,title,url,apply_url,description,level,location,
      content_hash,company_id,countries,roles,remote,skills,employment,expires_at,pay_min,pay_max,pay_currency)
      values($1,'ascend','sample',$1,'Summit Labs','','Platform engineer','','','Build reliable data pipelines for booking systems.','mid','Pune, India',
      'v1',$2,'{IN}','{backend}',true,'{Python,SQL}','full_time',now()+interval '1 week',1,2,'USD')`,
      [job, company],
    );
    await signIn(user);
    await page.goto("/app?view=tasks");
    await page.getByText("Set up automation").click();
    await page.getByLabel("Daily action").selectOption("apply");
    await page.getByLabel("Daily job limit").selectOption("1");
    const save = page.getByRole("button", { name: "Save automation" });
    await expect(save).toBeDisabled();
    await page.getByLabel(/I authorize/).check();
    await page.getByRole("button", { name: "Sun", exact: true }).click();
    await expect(save).toBeDisabled();
    await page.getByLabel("Match and apply at").fill("12:15");
    await page.getByLabel("I authorize", { exact: false }).check();
    await capture("consent");
    await save.click();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByText(/Applied on Ascend/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Ran today" })).toBeDisabled();
    await signIn(hr);
    await page.goto("/hire?view=tasks");
    await page.getByRole("link", { name: "Open applicant" }).click();
    await page.getByLabel(/Stage for Sam/).selectOption("interview");
    await expect(page.getByText("Moved. Sam can see this.")).toBeVisible();
    await page.getByText("Interview guide", { exact: true }).click();
    const next = await page.evaluate(() => {
      const t = new Date(Date.now() + 86400000 * 3);
      t.setHours(15, 0, 0, 0);
      return new Date(+t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    });
    await page.getByLabel(/Start time/).fill(next);
    await page.getByLabel("Joining instructions").fill("Join the team in room two.");
    await capture("interview");
    await page.getByRole("button", { name: "Propose interview" }).click();
    await expect(page.getByText("Interview proposal", { exact: true })).toBeVisible();
    await page.getByText("Assign an assessment").click();
    await page.getByLabel("Exercise title").fill("Design a report");
    await page.getByLabel("Assessment link").fill("https://example.invalid/exercise");
    await page.getByLabel("Deadline in your local time").fill(next);
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Share assessment" }).click();
    await expect(page.getByRole("heading", { name: "Design a report" })).toBeVisible();
    await signIn(user);
    await page.goto("/app");
    await page.getByText("Add employer update").click();
    await page.getByLabel("Tracked role").selectOption(job);
    await page.getByLabel("Employer message").fill("Interview invitation https://example.invalid/invite");
    await expect(page.getByLabel("Update type")).toHaveValue("interview");
    await expect(page.getByLabel("Link (optional)")).toHaveValue("https://example.invalid/invite");
    await page.getByLabel(/Date and time \(local/).fill(next);
    await page.getByRole("button", { name: "Save private update" }).click();
    await expect(page.getByText(/Interview · Imported/)).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Mark complete", exact: true }).click();
    await expect(page.getByText("Reported complete")).toBeVisible();
    await page.getByLabel("Reply to hiring team").fill("See you there.");
    await capture("tasks");
    await page.getByRole("button", { name: "Accept interview" }).click();
    await expect(page.getByText("Interview confirmed", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Save to calendar" })).toHaveAttribute("href", /^data:text\/calendar/);
    await page.getByRole("link", { name: "Interview prep" }).click();
    await expect(page.getByText(/Practice questions based on the post/)).toBeVisible();
    await signIn(hr);
    await page.goto("/hire?view=tasks");
    await expect(page.getByText(/Interview confirmed/)).toBeVisible();
    await expect(page.getByText(/Design a report · Reported complete/)).toBeVisible();
    await expect(page.getByText(/Imported/)).toHaveCount(0);
    await capture("hiring");
    await page.getByRole("link", { name: "Open interview" }).click();
    await expect(page.getByText(/Applicant reply.*See you there/)).toBeVisible();
    expect((await db.query("select count(*)::int n from candidate_deliveries where user_id=$1", [user])).rows[0].n).toBe(1);
  } finally {
    await db.query("delete from companies where id=$1", [company]);
    await db.query("delete from profiles where user_id=any($1)", [[user, hr]]);
    await db.end();
  }
});
