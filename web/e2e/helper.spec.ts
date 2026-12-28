import { test, expect } from "@playwright/test";
import { readOpenDraft, fillEmpty, supported } from "../form-helper/forms.js";

const url = "https://jobs.lever.co/example/test-123/apply";
test("the optional helper fills only empty matching fields on the chosen form", async ({ page }) => {
  expect(supported(url)).toBe(true);
  expect(supported("https://job-boards.greenhouse.io/embed/job_app?for=demo&token=12345")).toBe(true);
  expect(supported("https://jobs.ashbyhq.com/demo/job-1/application")).toBe(true);
  for (const bad of [
    "https://linkedin.com/in/test",
    "https://jobs.lever.co.example.org/demo/job-1/apply",
    "https://jobs.lever.co@other.example/job",
    "http://jobs.lever.co/example/test-123/apply",
  ])
    expect(supported(bad)).toBe(false);
  const origin = "https://ascendjobs.vercel.app/app?view=applications";
  // Fulfil every request locally. Never navigate to a live employer or an Ascend account.
  await page.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body:
        r.request().url() === origin
          ? `<details open data-ascend-form="${url}" data-ascend-title="Role">
        <textarea data-ascend-key="name" data-ascend-label="Full name">Test Person</textarea>
        <textarea data-ascend-key="org" data-ascend-label="Organization">Example</textarea>
        <textarea data-ascend-key="city" data-ascend-label="City">Here</textarea>
        <textarea data-ascend-key="secret" data-ascend-label="Protected">No</textarea>
        <textarea data-ascend-key="opt" data-ascend-label="Choice">Blue</textarea>
        <textarea disabled data-ascend-key="other" data-ascend-label="Skip">Disabled</textarea>
        <textarea data-ascend-key="dup" data-ascend-label="Repeated">One</textarea>
      </details>`
          : `<form id="newsletter"><input name="name"></form>
        <form id="application-form"><input name="name"><input id="org" value="Keep me"><label>City <input name="other"></label>
        <input type="password" id="secret"><select name="opt"><option value="">Select</option><option value="b">Blue</option></select>
        <input name="dup"><input name="dup"><button>Submit</button></form>`,
    }),
  );
  await page.goto(origin);
  const draft = await page.evaluate(readOpenDraft);
  expect(draft?.fields).toHaveLength(6);
  await page.goto(url);
  const fill = async (target: string) =>
    page.evaluate(`(${fillEmpty.toString()})(${JSON.stringify(target)},${JSON.stringify(draft?.fields)})`);
  expect(await fill(url + "?wrong=job")).toBeNull();
  expect(await fill(url)).toBe(3);
  await expect(page.locator("#application-form [name=name]")).toHaveValue("Test Person");
  await expect(page.locator("#newsletter input")).toHaveValue("");
  await expect(page.locator("#org")).toHaveValue("Keep me");
  await expect(page.locator("#secret")).toHaveValue("");
  await expect(page.locator("[name=dup]").first()).toHaveValue("");
  await expect(page.locator("select")).toHaveValue("b");
  expect(await fill(url)).toBe(0);
  await page.locator("#newsletter").evaluate((el) => (el.id = "job_app"));
  expect(await fill(url)).toBeNull();
  expect(page.url()).toBe(url);
});
