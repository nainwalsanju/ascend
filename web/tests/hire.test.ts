import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as apply from "@/lib/apply";
import { query } from "@/lib/db";
import * as hire from "@/lib/hire";
import type { Company, JobInput } from "@/lib/hire-types";
import { findJobs, getJob } from "@/lib/match";
import { settle, startPayment } from "@/lib/pay";
import * as person from "@/lib/person";
import { EARLY, planOf, PLANS } from "@/lib/plans";
import { safeNext } from "@/lib/site";
import { EMPTY_SEARCH, type Search } from "@/lib/types";

// Like person.test.ts: a throwaway database only, new random ids every time, nothing to clean up.
const db = process.env.TEST_DATABASE_URL;
if (db) process.env.DATABASE_URL = db;

let run = "";
beforeEach(() => { run = randomUUID().slice(0, 8); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const TEXT = "You keep the books for six shops, match the bank every week and file GST on time. You know Tally and Excel well, and have closed two financial years.";
const JOB: JobInput = { title: "Accountant", description: TEXT, role: "finance", level: "mid", employment: "full_time", city: "Pune", country: "IN", workplace: "onsite", pay_min: 30000, pay_max: 40000, pay_currency: "INR", pay_period: "month", skills: [], questions: ["Why us?"] };
const companyFor = async (who: string): Promise<Company> => (await hire.companyOf(`${who}-${run}`))!;

async function employer(who: string, approved = true) {
  await hire.createCompany({ id: `${who}-${run}`, email: `${who}@${who}${run}.example` }, { name: `${who} ${run}`, website: `https://www.${who}${run}.example/jobs`, city: "Pune", country: "IN", about: "" });
  if (approved) await hire.decideCompany((await companyFor(who)).id, "approved");
  return companyFor(who);
}
async function seeker(who: string, open = true) {
  const user = { id: `${who}-${run}`, email: `${who}@signin.example` };
  await person.saveFacts(user.id, { first_name: who, last_name: "Testperson", email: `${who}@example.com`, phone: "+91 00000 00000", city: "Pune", country: "IN", current_title: `Accountant ${run}`, current_company: "Secret Employer", years: "5", pay_home: "INR 99 lakh", linkedin: "linkedin.com/in/example" });
  await person.saveSkills(user.id, ["Tally", "Excel"]);
  await person.saveSearch(user.id, { roles: ["finance"], workIn: ["IN"] });
  await person.saveResume(user.id, "cv.pdf", "text", [], {}, Buffer.from("%PDF-secret"));
  await apply.setOpenToWork(user.id, open);
  return user;
}
const mySearch: Search = { ...EMPTY_SEARCH, workIn: ["IN"] };
const listed = async () => (await findJobs(mySearch, [], { text: run })).jobs.map((j) => j.id);
const why = (work: Promise<unknown>) => work.then(() => "", (err) => (err instanceof hire.Refused ? err.message : `fault: ${err}`));

describe.skipIf(!db)("hiring", () => {
  it("keeps a new company's jobs hidden until the owner approves it, and hides them again when blocked", async () => {
    const c = await employer("acme", false);
    const id = await hire.saveJob(c, JOB);
    expect(await listed()).toEqual([]);
    expect(await getJob(id, [])).toBeNull();
    expect((await hire.findPeople(c, id)).total).toBe(0);
    expect((await hire.reviewQueue()).companies.find((x) => x.id === c.id)).toMatchObject({ status: "waiting", same_domain: true, website: `acme${run}.example`, jobs: 1 });

    await hire.decideCompany(c.id, "approved");
    expect(await listed()).toEqual([id]);
    expect(await getJob(id, ["Tally"])).toMatchObject({ here: true, matched: 1, asked: 3, pay_min: 360000, pay_period: "month", closed: false, website: `acme${run}.example` });

    await hire.saveCompany(await companyFor("acme"), { name: `Google ${run}`, website: "google.com", city: "Pune", country: "IN" }); // approved once does not mean approved as someone else
    expect(await listed()).toEqual([]);
    expect((await companyFor("acme")).status).toBe("waiting");

    await hire.decideCompany(c.id, "blocked");
    expect(await why(hire.saveJob(await companyFor("acme"), JOB))).toContain("cannot post");
  });

  it("holds posts that ask people for money, and keeps a taken-down post down", async () => {
    const c = await employer("acme");
    const id = await hire.saveJob(c, { ...JOB, description: `${TEXT} A refundable deposit of Rs 2000 is needed. Call us on WhatsApp.` });
    expect(await listed()).toEqual([]);
    expect((await hire.reviewQueue()).jobs.map((j) => j.id)).toContain(id);
    await hire.decideJob(id, true);
    expect(await listed()).toEqual([id]);
    await hire.decideJob(id, false);
    await hire.renewJob(c, id);
    await hire.saveJob(c, JOB, id);
    expect(await listed()).toEqual([]);
  });

  it("refuses posts without pay, a place or enough text", async () => {
    expect(() => hire.cleanJob({ ...JOB, pay_min: 0 })).toThrow("Enter the pay");
    expect(() => hire.cleanJob({ ...JOB, pay_min: "abc" })).toThrow("Enter the pay");
    expect(() => hire.cleanJob({ ...JOB, pay_max: 200000 })).toThrow("too wide");
    expect(() => hire.cleanJob({ ...JOB, country: "Narnia" })).toThrow("country");
    expect(() => hire.cleanJob({ ...JOB, description: "Great job" })).toThrow("Say a little more");
    expect(() => hire.cleanCompany({ name: "A B", website: "javascript:alert(1)", city: "x", country: "IN" })).toThrow("website");
    expect(hire.cleanJob(JOB)).toMatchObject({ skills: ["Excel", "Tally", "GST"], pay_min: 360000, pay_max: 480000, held: "" });
  });

  it("shows companies no name, contact, employer, pay or resume until the person says yes", async () => {
    const c = await employer("acme");
    const job = await hire.saveJob(c, JOB);
    const [asha] = [await seeker("asha"), await seeker("hidden", false)];
    const { people, total } = await hire.findPeople(c, job, run);
    expect(total).toBe(1); // the person who did not switch it on is not there
    expect(people[0]).toMatchObject({ title: `Accountant ${run}`, matched: 2, asked: 3 });
    const secrets = /Testperson|asha|@|00000 00000|Secret Employer|99 lakh|linkedin|cv\.pdf/i;
    expect(JSON.stringify(people)).not.toMatch(secrets);

    await hire.invite(c, job, people[0].person, "You know Tally well. Would you like to talk?");
    const [waiting] = await hire.listCandidates(c);
    expect(waiting).toMatchObject({ stage: "invited", shared: null, has_resume: false });
    expect(JSON.stringify(waiting)).not.toMatch(secrets);
    expect(await hire.resumeOf(c, waiting.id)).toBeNull();
    await hire.moveCandidate(c, waiting.id, "hired"); // a company cannot say yes for the person
    expect((await hire.listCandidates(c))[0].stage).toBe("invited");

    expect(await apply.invitations(asha.id)).toMatchObject([{ job_id: job, title: "Accountant", company: `acme ${run}` }]);
    await apply.send(asha, job, { "Why us?": "Because" });
    const [said] = await hire.listCandidates(c);
    expect(said).toMatchObject({ stage: "new", source: "invited", has_resume: true, shared: { name: "asha Testperson", email: "asha@example.com", answers: [{ question: "Why us?", answer: "Because" }] } });
    expect(JSON.stringify(said)).not.toContain("99 lakh"); // pay stays private even after a yes
    await person.saveResume(asha.id, "cv.pdf", "new", [], {}, Buffer.from("%PDF-replacement"));
    expect((await hire.resumeOf(c, said.id))?.pdf.toString()).toBe("%PDF-secret");
    expect(await apply.invitations(asha.id)).toEqual([]);
  });

  it("leaves a no as a no", async () => {
    const c = await employer("acme");
    const job = await hire.saveJob(c, JOB);
    const asha = await seeker("asha");
    const [p] = (await hire.findPeople(c, job, run)).people;
    await hire.invite(c, job, p.person, "You know Tally well. Would you like to talk?");
    await apply.sayNo(asha.id, job);
    expect((await hire.listCandidates(c))[0]).toMatchObject({ stage: "declined", shared: null });
    const other = await hire.saveJob(c, { ...JOB, title: "Second job" });
    expect(await why(hire.invite(c, other, p.person, "Then maybe this other job instead?"))).toContain("cannot be invited");
  });

  it("keeps each company's jobs and people apart", async () => {
    const [a, b] = [await employer("acme"), await employer("bolt")];
    const job = await hire.saveJob(a, JOB);
    const asha = await seeker("asha");
    await apply.send(asha, job, {}, "Hello");
    const [c] = await hire.listCandidates(a);

    expect(await hire.listCandidates(b)).toEqual([]);
    expect(await hire.resumeOf(b, c.id)).toBeNull();
    expect((await hire.findPeople(b, job)).total).toBe(0);
    expect(await why(hire.saveJob(b, { ...JOB, title: "Stolen" }, job))).toContain("not found");
    await hire.moveCandidate(b, c.id, "hired");
    await hire.noteCandidate(b, c.id, "b was here");
    await hire.closeJob(b, job);
    await hire.renewJob(b, job);
    expect((await hire.listJobs(a))[0]).toMatchObject({ title: "Accountant", open: true, pay_min: 30000, city: "Pune", country: "IN", workplace: "onsite" });
    expect((await hire.listCandidates(a))[0]).toMatchObject({ stage: "new", note: "" });
  });

  it("lets a person apply once, follow the answer, and take it back", async () => {
    const c = await employer("acme");
    const job = await hire.saveJob(c, JOB);
    const asha = await seeker("asha");
    expect(await apply.preview(asha, job)).toMatchObject({ sent: false, shared: { name: "asha Testperson", resume: "cv.pdf" }, questions: [{ label: "Why us?", answer: "" }] });
    await apply.send(asha, job, { "Why us?": "Because", "Not asked": "x" });
    expect(await why(apply.send(asha, job))).toContain("already applied");
    const [cand] = await hire.listCandidates(c);
    expect(cand.shared?.answers).toEqual([{ question: "Why us?", answer: "Because" }]);
    await hire.moveCandidate(c, cand.id, "interview");
    expect(await person.listApplications(asha.id)).toMatchObject([{ job_id: job, stage: "applied", their_stage: "interview" }]);
    await apply.withdraw(asha.id, job);
    expect(await hire.listCandidates(c)).toEqual([]);
    expect(await hire.resumeOf(c, cand.id)).toBeNull();
    expect(await person.listApplications(asha.id)).toMatchObject([{ stage: "closed", their_stage: null }]);
  });

  it("uses the sign-up name when the profile has none", async () => {
    const c = await employer("acme");
    const job = await hire.saveJob(c, JOB);
    const user = { id: `new-${run}`, email: "new@example.com" };
    expect(await why(apply.send(user, job))).toContain("Add your name");
    await apply.send({ ...user, name: "New Person" }, job);
    expect((await hire.listCandidates(c))[0].shared?.name).toBe("New Person");
  });

  it("does not take applications for closed, ended or own jobs", async () => {
    const c = await employer("acme");
    const job = await hire.saveJob(c, JOB);
    const [asha, boss] = [await seeker("asha"), await seeker("acme")];
    expect(await why(apply.send(boss, job))).toContain("own company");
    await query("update jobs set expires_at = now() - interval '1 day' where id = $1", [job]);
    expect(await listed()).toEqual([]);
    expect(await why(apply.send(asha, job))).toContain("closed");
    await hire.renewJob(c, job);
    expect(await listed()).toEqual([job]);
    await hire.closeJob(c, job);
    expect(await why(apply.send(asha, job))).toContain("closed");
  });

  it("removes everything on both sides when an account closes", async () => {
    const c = await employer("acme");
    const job = await hire.saveJob(c, JOB);
    const asha = await seeker("asha");
    await apply.send(asha, job);
    await apply.report(asha.id, job, "Asked me for money");
    expect((await hire.reviewQueue()).reports).toMatchObject(expect.arrayContaining([expect.objectContaining({ job_id: job, reason: "Asked me for money" })]));
    const mine = JSON.stringify(await person.exportPerson(asha.id));
    expect(mine).toContain("sent_to_companies");
    expect(mine).toContain("asha@example.com");
    await person.deletePerson(asha.id);
    expect(await hire.listCandidates(c)).toEqual([]);
    for (const table of ["profiles", "resume_files", "candidates", "reports"]) expect(await query(`select 1 from ${table} where user_id = $1`, [asha.id])).toEqual([]);
    await person.deletePerson(`acme-${run}`);
    expect(await query("select 1 from companies where id = $1", [c.id])).toEqual([]);
    expect(await query("select 1 from jobs where id = $1", [job])).toEqual([]);
  });

  it("does not take a free email address as proof of a company", async () => {
    await hire.createCompany({ id: `free-${run}`, email: `free${run}@gmail.com` }, { name: `Free ${run}`, website: "gmail.com", city: "Pune", country: "IN" });
    expect((await hire.reviewQueue()).companies.find((c) => c.name === `Free ${run}`)?.same_domain).toBe(false);
  });

  it("only takes a small PNG as a logo", async () => {
    const c = await employer("acme");
    expect(await why(hire.saveLogo(c, Buffer.from("<svg onload=alert(1)>".padEnd(200))))).toContain("could not be used");
    const png = Buffer.alloc(100);
    Buffer.from("89504e470d0a1a0a", "hex").copy(png);
    png.writeUInt32BE(128, 16); png.writeUInt32BE(128, 20);
    await hire.saveLogo(c, png);
    expect((await companyFor("acme")).has_logo).toBe(true);
  });
});

describe.skipIf(!db)("plans and payments", () => {
  const keys = () => { vi.stubEnv("RAZORPAY_KEY_ID", "key"); vi.stubEnv("RAZORPAY_KEY_SECRET", "secret"); };
  /** Stands in for Razorpay: remembers the link it was asked for and answers with whatever state the test sets. */
  const razorpay = () => {
    const link = { id: `plink_${run}`, short_url: "https://rzp.test/x", status: "created", amount: 0, amount_paid: 0, currency: "INR", reference_id: "" };
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      if (init.method === "POST") Object.assign(link, { amount: JSON.parse(String(init.body)).amount, reference_id: JSON.parse(String(init.body)).reference_id });
      return Response.json(link);
    });
    return link;
  };

  it("is free for everyone until payment keys exist", async () => {
    const c = await employer("acme");
    expect(planOf(c)).toEqual(EARLY);
    expect(await why(startPayment(c, "hiring"))).toContain("free for now");
    expect(await settle(c)).toBe(false);
  });

  it("holds a company to its plan once prices are on", async () => {
    keys();
    const c = await employer("acme");
    const first = await hire.saveJob(c, JOB);
    expect(await why(hire.saveJob(c, JOB))).toContain("covers 1 open job");
    const both = await Promise.all([hire.closeJob(c, first).then(() => why(hire.saveJob(c, JOB))), why(hire.saveJob(c, JOB))]);
    expect(both.filter((m) => m === "").length).toBeLessThanOrEqual(1);
    expect((await hire.listJobs(c)).filter((j) => j.open).length).toBeLessThanOrEqual(1);
  });

  it("starts a plan only when Razorpay says it was paid in full, and only once", async () => {
    keys();
    const link = razorpay();
    const c = await employer("acme");
    expect(await startPayment(c, "hiring")).toBe("https://rzp.test/x");
    expect(link.amount).toBe(PLANS.hiring.price * 100);
    expect(await settle(c)).toBe(false);
    Object.assign(link, { status: "paid", amount_paid: 100 });
    expect(await settle(c)).toBe(false);
    link.amount_paid = link.amount;
    expect((await Promise.all([settle(c), settle(c)])).filter(Boolean)).toHaveLength(1);
    const paid = await companyFor("acme");
    expect(planOf(paid)).toEqual(PLANS.hiring);
    const days = (Date.parse(paid.plan_until!) - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(30);
    expect(planOf(paid, true, Date.now() + 31 * 86_400_000)).toEqual(PLANS.free);
    expect(await why(startPayment(c, "free"))).toContain("Choose a plan");
  });
});

describe("after signing in", () => {
  it("only goes to this site's own workspaces", () => {
    expect(safeNext("/hire")).toBe("/hire");
    expect(safeNext("/app?view=jobs&job=ascend%3A1-2&apply=1")).toBe("/app?view=jobs&job=ascend%3A1-2&apply=1");
    for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "/app/../auth", "/hire?x=<script>", null, ["/app"]]) expect(safeNext(bad)).toBe("/app");
  });
});
