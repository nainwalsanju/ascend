import { expect, test, type Browser, type Page } from "@playwright/test";
import { noAxeProblems } from "./axe";
import pg from "pg";

// Both sides of hiring, from a new company to a hire, with four people signed in at once through e2e/sign-in-stand-in.mjs.
// Runs only when STAND_IN_DATABASE_URL points at the app's own throwaway database.
const url = process.env.STAND_IN_DATABASE_URL;

test.describe("the hiring demo", () => {
  test("shows who fits, moves people along and invites someone", async ({ page, isMobile }) => {
    await page.goto("/employers");
    await noAxeProblems(page);
    await page.getByRole("link", { name: "See it with sample people" }).click();
    await page.getByRole("link", { name: /Store manager/ }).click();
    if (isMobile) await page.getByRole("link", { name: /Ritu Deshmukh/ }).click();
    await expect(page.getByRole("heading", { name: "Ritu Deshmukh" })).toBeVisible();
    await noAxeProblems(page);
    await page.getByLabel("Stage for Ritu Deshmukh").selectOption("Interview");
    await expect(page.getByText("Moved. Ritu can see this.")).toBeVisible();

    await page.goto("/demo/hire?view=jobs&job=ascend%3Astore&tab=find");
    await page.getByLabel("Search people").fill("cashier");
    await expect(page.getByText("1 person fits")).toBeVisible();
    if (isMobile) await page.getByRole("link", { name: /Cashier/ }).click();
    await page.getByLabel("Invite them to this job").fill("You know our till system already. Would you like to grow into a manager?");
    await page.getByRole("button", { name: "Send invitation" }).scrollIntoViewIfNeeded();
    await noAxeProblems(page);
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.getByText("Invitation sent.")).toBeVisible();
  });

  test("posts a job and picks out its skills", async ({ page }) => {
    await page.goto("/demo/hire?view=jobs&new=1");
    await page.getByLabel("Job title").fill("Staff nurse");
    await page.getByLabel("Kind of work").selectOption("Healthcare");
    await page.getByLabel("Lowest pay").fill("28000");
    await page.getByLabel("Highest pay").fill("36000");
    await page.getByLabel("About the job").fill("Look after eighteen beds on the day shift with two other nurses. You need a nursing degree and first aid training. Patient care comes before paperwork here.");
    await expect(page.getByRole("button", { name: "Remove Nursing" })).toBeVisible();
    await noAxeProblems(page);
    await page.getByRole("button", { name: "Post this job" }).click();
    await expect(page.getByRole("heading", { name: "Staff nurse" })).toBeVisible();
    await expect(page.getByText("₹28,000 to 36,000 a month")).toBeVisible();
  });
});

test("signed-out visitors who come to hire are asked to sign up, then return to hiring", async ({ page, request }) => {
  await page.goto("/hire?view=company");
  await expect(page).toHaveURL(/\/auth\/sign-up\?next=%2Fhire/);
  await expect(page.getByText("Use your work email")).toBeVisible();
  expect((await request.get("/hire/resume/00000000-0000-0000-0000-000000000000")).url()).toContain("/auth/");
});

test("a company and a person find each other", async ({ browser }, info) => {
  test.skip(!url, "needs STAND_IN_DATABASE_URL and the sign-in stand-in");
  test.setTimeout(120_000);
  const db = new pg.Pool({ connectionString: url, max: 1 });
  const run = `${info.project.name}-${Date.now()}`;
  const [boss, owner, ravi, stranger] = await Promise.all(["boss", "owner", "ravi", "stranger"].map((who) => signedIn(browser, `${who}-${run}`, info.project.use)));
  await db.query("insert into profiles (user_id, is_owner, ready_at, search) values ($1, true, now(), $2)", [`owner-${run}`, JSON.stringify({ roles: [], levels: [], workIn: ["IN"], remoteOnly: false })]);

  // a new company writes a post, which stays hidden
  const company = `Test Clinic ${run}`;
  await boss.goto("/hire");
  await boss.getByLabel("Company name").fill(company);
  await boss.getByLabel("Website").fill("https://example.com/about");
  await boss.getByLabel("City").fill("Pune");
  await boss.getByLabel("We agree to this").check();
  await noAxeProblems(boss);
  await boss.getByRole("button", { name: "Go to your first job" }).click();
  await boss.getByLabel("Job title").fill("Lab technician");
  await boss.getByLabel("Kind of work").selectOption("Healthcare");
  await boss.getByLabel("Lowest pay").fill("26000");
  await boss.getByLabel("Highest pay").fill("34000");
  await boss.getByLabel("About the job").fill("Run blood tests for our clinic with one other person. You need laboratory experience and patient care, and we teach you our machines in the first two weeks.");
  await boss.getByLabel("Add a question").fill("Can you work on Sundays?");
  await boss.getByLabel("Add a question").press("Enter");
  await boss.getByRole("button", { name: "Post this job" }).click();
  await expect(boss.getByText("Goes public once your company is approved", { exact: true })).toBeVisible();
  await boss.getByRole("link", { name: "People who fit", exact: true }).click();
  await expect(boss.getByText("Opens when your company is approved")).toBeVisible();
  const jobId = new URL(boss.url()).searchParams.get("job")!;
  const jobPage = `/jobs/${jobId.replace("ascend:", "")}`;

  // the owner approves it
  await owner.goto("/app?view=account");
  await noAxeProblems(owner);
  await owner.getByRole("button", { name: `Approve ${company}` }).click();
  await expect(owner.getByRole("button", { name: `Approve ${company}` })).toHaveCount(0);

  // a person joins and lets companies find them
  await ravi.goto("/app");
  await ravi.getByLabel("Add a skill").fill("Patient care");
  await ravi.getByRole("button", { name: "Add", exact: true }).click();
  await ravi.getByLabel("Add a country").selectOption("IN");
  await ravi.getByLabel(/Companies that are hiring can find me/).check();
  await expect(ravi.getByText("They see:")).toBeVisible();
  await noAxeProblems(ravi);
  await ravi.getByRole("button", { name: "Show my jobs" }).click();
  await expect(ravi.getByRole("heading", { name: "Jobs that fit you" })).toBeVisible({ timeout: 20_000 });
  await ravi.goto("/app?view=profile");
  await ravi.getByLabel("First name").fill("Ravi");
  await ravi.getByLabel("Last name").fill("Testname");
  await ravi.getByLabel("Current job title").fill(`Lab assistant ${run}`);
  await ravi.getByRole("button", { name: "Save details" }).click();
  await expect(ravi.getByText("Details saved.")).toBeVisible();

  // the company sees the fit but not the name, and invites
  await boss.goto(`/hire?view=jobs&job=${encodeURIComponent(jobId)}&tab=find`);
  await boss.getByLabel("Search people").fill(run);
  const card = boss.getByRole("link", { name: new RegExp(`Lab assistant ${run}`) });
  await expect(card).toBeVisible();
  await card.click();
  await expect(boss.locator("body")).not.toContainText("Testname");
  await boss.getByLabel("Invite them to this job").fill("You already work in a lab near us. Would you like to run your own bench?");
  await boss.getByRole("button", { name: "Send invitation" }).click();
  await expect(boss.getByText("Invitation sent.")).toBeVisible();

  // the person reads it, sees what would be sent, and says yes
  await ravi.goto("/app?view=applications");
  await expect(ravi.getByText("Companies asking about you")).toBeVisible();
  await noAxeProblems(ravi);
  await ravi.getByRole("link", { name: "Read the job" }).click();
  await expect(ravi.getByText("₹26,000 to 34,000 a month").last()).toBeVisible();
  await ravi.getByRole("link", { name: "Apply here", exact: true }).click();
  await expect(ravi.getByRole("heading", { name: `What ${company} gets` })).toBeVisible();
  await noAxeProblems(ravi);
  await ravi.getByLabel("Can you work on Sundays?").fill("Yes, two a month.");
  await ravi.getByRole("button", { name: `Send to ${company}` }).click();
  await expect(ravi.getByText("You have applied.")).toBeVisible();

  // now the company knows who it is, and moves them on
  await boss.goto(`/hire?view=jobs&job=${encodeURIComponent(jobId)}`);
  if (info.project.name === "phone") await boss.getByRole("link", { name: /Ravi Testname/ }).click();
  await expect(boss.getByRole("heading", { name: "Ravi Testname" })).toBeVisible();
  await expect(boss.getByText("Yes, two a month.")).toBeVisible();
  await noAxeProblems(boss);
  await boss.getByLabel("Stage for Ravi Testname").selectOption("Interview");
  await expect(boss.getByText("Moved. Ravi can see this.")).toBeVisible();
  await ravi.goto("/app?view=applications");
  await expect(ravi.getByText(`${company}: Interview, today`)).toBeVisible();

  // someone else sees the public page and can report the job, but reaches nothing of the company
  await stranger.goto(jobPage);
  await expect(stranger.getByRole("heading", { level: 1, name: "Lab technician" })).toBeVisible();
  const data = JSON.parse((await stranger.locator('script[type="application/ld+json"]').textContent())!);
  expect(data).toMatchObject({ "@type": "JobPosting", title: "Lab technician", employmentType: "FULL_TIME", baseSalary: { currency: "INR", value: { minValue: 26000, maxValue: 34000, unitText: "MONTH" } }, jobLocation: { address: { addressLocality: "Pune", addressCountry: "India" } } });
  await noAxeProblems(stranger);
  const { rows } = await db.query("select id from candidates where job_id = $1", [jobId]);
  expect((await stranger.request.get(`/hire/resume/${rows[0].id}`)).status()).toBe(404);
  await stranger.goto("/hire");
  await expect(stranger.getByRole("heading", { name: "Tell people who is hiring" })).toBeVisible();

  // taking it back removes it from the company's list, and closing the job ends it
  await ravi.getByRole("button", { name: "Take back" }).click();
  await expect(ravi.getByText("Taken back.")).toBeVisible();
  await boss.goto(`/hire?view=jobs&job=${encodeURIComponent(jobId)}`);
  await expect(boss.getByText("Nobody yet")).toBeVisible();
  await boss.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Account" }).click();
  await expect(boss.getByRole("button", { name: "Delete my account" })).toBeVisible(); // without filling in a job search first
  await boss.goBack();
  await boss.getByRole("button", { name: "Close job" }).click();
  await expect(boss.getByRole("button", { name: "Open again" })).toBeVisible();
  await db.end();
});

async function signedIn(browser: Browser, id: string, use: object): Promise<Page> {
  const context = await browser.newContext(use);
  await context.addCookies([{ name: "__Secure-neon-auth.session_token", value: id, domain: "localhost", path: "/", secure: true, httpOnly: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  page.on("pageerror", (err) => { throw err; });
  return page;
}
