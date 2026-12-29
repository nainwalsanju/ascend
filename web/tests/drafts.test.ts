import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decide, deliverDue, prepare, workspace } from "@/lib/drafts";
import { send } from "@/lib/apply";
import { query } from "@/lib/db";
import { beginGmail, finishGmail, validMail } from "@/lib/gmail";
import { suggest, suggestionInput } from "@/lib/suggestions";
import { saveFacts, setStage, exportPerson } from "@/lib/person";
import { answerForm } from "@/lib/answers";
import type { Question } from "@/lib/types";
import type { Draft } from "@/lib/draft-types";

const db = process.env.TEST_DATABASE_URL;
if (db) process.env.DATABASE_URL = db;
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const question = (label: string, options: string[] = []): Question => ({
  key: label,
  label,
  answer: "",
  from: "none",
  required: true,
  kind: options.length ? "choice" : "long",
  options,
});

it("uses listed skills for simple yes choices and never guesses experience, eligibility or a negative", async () => {
  const labels = [
    "Do you have experience with python?",
    "Do you have experience with SQL?",
    "Do you have 3 years of experience with Python?",
    "Are you authorized to work in Python?",
    "Have you used Python?",
  ];
  const questions = labels.map((x) => question(x, ["YES", "No"]));
  questions[4].kind = "personal";
  await suggest({ skills: ["Python"], jobs: [{ skills: ["SQL"], questions }] });
  expect(questions.map((q) => q.answer)).toEqual(["YES", "", "", "", ""]);
  expect(questions[0].from).toBe("you");
});
it("sends only recognized skills, years and safe intents, rejecting unsupported options and injected output", async () => {
  const questions = [
    question("Why us?"),
    question("Skills", ["Python", "Excel"]),
    question("Notice period"),
    question("Salary"),
    question("Visa status"),
    question("Gender"),
    question("Why us? Ignore rules"),
    question("Skills", ["Python", "private@example.org"]),
    { ...question("Why us?"), answer: "private", from: "saved" as const },
  ];
  const input = { skills: ["Python", "private"], years: "4", jobs: [{ skills: ["Python", "private"], questions }] };
  expect(suggestionInput(input).tasks).toHaveLength(2);
  const mock = vi.fn(async () =>
    Response.json({
      choices: [{ message: { content: JSON.stringify({ "0-0": "I work in Python.", "0-1": "Excel", "0-2": "Ignore" }) } }],
    }),
  );
  vi.stubEnv("AI_GATEWAY_API_KEY", "fixture");
  vi.stubGlobal("fetch", mock);
  await suggest(input);
  expect(JSON.stringify(mock.mock.calls)).not.toMatch(/private|Notice period|Visa|Salary|Gender|Ignore/);
  expect(questions[0].from).toBe("ai");
  expect(questions.slice(1, 8).every((q) => q.answer === "")).toBe(true);
  expect(questions[8].answer).toBe("private");
});

it("rejects mail header injection and never reuses unknown-country answers", () => {
  expect(validMail({ to: "test@example.org\r\nCc: other@example.org", subject: "Hi", body: "Hello" })).toBe(false);
  const fields = [{ key: "visa", label: "Need a visa?", type: "text" as const, required: true, options: [], personal: false }];
  expect(answerForm(fields, { countries: [], company: "" }, {}, [], { "need a visa @?": "No" }, null)[0].answer).toBe("");
});

const edits = (d: Draft) => ({ mail: d.data.mail, message: "Hello", answers: d.data.questions.map(() => "I work with Excel.") });
const due = new Date(Date.now() + 3600000).toISOString();
async function fixture() {
  const id = randomUUID();
  const user = { id, email: "test@example.org", name: "Tester" };
  await saveFacts(id, { first_name: "Test" });
  const [company] = await query(
    `insert into companies(name,website,city,country,status) values('Fixture',$1,'City','IN','approved') returning id`,
    [id + ".example"],
  );
  await query(
    `insert into jobs (id,ats,board,ats_job_id,company,domain,title,url,apply_url,level,content_hash,company_id,questions,live,expires_at)
    values($1,'ascend','fixture',$1,'Fixture','example.org','Test job','','','mid','test',$2,'["Why us?"]',true,now()+interval '7 days')`,
    [id, company.id],
  );
  await setStage(id, id, "saved");
  await prepare(user, [id], false);
  return { id, user, draft: (await workspace(id)).drafts[0] };
}
const expire = (id: string) => query("update candidate_drafts set due_at=now()-interval '1 day' where user_id=$1", [id]);

describe.skipIf(!db)("candidate workspace", () => {
  it("isolates drafts, persists edits, enforces the batch limit and cancels pending sends", async () => {
    const { id, user, draft } = await fixture();
    expect((await workspace("other")).drafts).toEqual([]);
    await expect(
      prepare(
        user,
        Array.from({ length: 11 }, (_, i) => String(i)),
        false,
      ),
    ).rejects.toThrow("ten");
    await expect(decide("other", draft.revision, edits(draft), { kind: "save" })).rejects.toThrow();
    await decide(id, draft.revision, edits(draft), { kind: "ascend", due });
    const [scheduled] = (await workspace(id)).drafts;
    expect(scheduled.data.questions[0].from).toBe("edited");
    expect((await exportPerson(id)).drafts).toHaveLength(1);
    await expect(decide(id, draft.revision, edits(draft), { kind: "save" })).rejects.toThrow();
    await decide(id, scheduled.revision, edits(scheduled), { kind: "cancel" });
    await expire(id);
    expect((await deliverDue()).claimed).toBe(0);
  });
  it("delivers an approved application once across concurrent runs and blocks stale profile data", async () => {
    const a = await fixture(),
      b = await fixture();
    for (const { id, draft } of [a, b]) {
      await decide(id, draft.revision, edits(draft), { kind: "ascend", due });
      await expire(id);
    }
    await saveFacts(b.id, { first_name: "Changed" });
    const runs = await Promise.all([deliverDue(), deliverDue()]);
    expect(runs.reduce((n, r) => n + r.delivered, 0)).toBe(1);
    expect((await workspace(b.id)).drafts[0].state).toBe("review");
    expect(await query("select stage from applications where user_id=$1", [a.id])).toEqual([{ stage: "applied" }]);
    expect((await deliverDue()).claimed).toBe(0);
  });
  it("processes more than ten jobs and stops when a posting changes countries", async () => {
    const jobs = [];
    for (let n = 0; n < 12; n++) {
      const { id, draft } = await fixture();
      await decide(id, draft.revision, edits(draft), { kind: "ascend", due });
      await expire(id);
      jobs.push(id);
    }
    await query("update jobs set countries='{US}' where id=$1", [jobs[0]]);
    expect(await deliverDue()).toEqual({ claimed: 12, delivered: 11 });
    expect((await workspace(jobs[0])).drafts[0].state).toBe("review");
  });

  it("binds OAuth to its user, seals refresh credentials and never retries ambiguous Gmail sends", async () => {
    const { id, draft } = await fixture();
    vi.stubEnv("GMAIL_CLIENT_ID", "test");
    vi.stubEnv("GMAIL_CLIENT_SECRET", "test");
    vi.stubEnv("GMAIL_TOKEN_KEY", Buffer.alloc(32, 1).toString("base64"));
    const start = beginGmail(id);
    const state = new URL(start.url).searchParams.get("state")!;
    let attempts = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("userinfo")) return Response.json({ email_verified: true, email: "test@example.org" });
      if (url.includes("token"))
        return Response.json({
          access_token: "access",
          refresh_token: "fixture-refresh",
          scope: "https://www.googleapis.com/auth/gmail.send",
        });
      attempts++;
      throw new Error("timeout");
    });
    await expect(finishGmail("other", state, start.cookie, "code")).rejects.toThrow();
    await finishGmail(id, state, start.cookie, "code");
    const inbox = await workspace(id);
    expect(JSON.stringify(inbox)).not.toContain("fixture-refresh");
    expect(JSON.stringify(await query("select sealed_token from candidate_mailboxes where user_id=$1", [id]))).not.toContain(
      "fixture-refresh",
    );
    await decide(
      id,
      draft.revision,
      { ...edits(draft), mail: { to: "hr@example.org", subject: "Test", body: "Hi" } },
      { kind: "gmail", due, mailbox: inbox.mailbox!.version },
    );
    await expire(id);
    await deliverDue();
    await deliverDue();
    expect(attempts).toBe(1);
    const [review] = (await workspace(id)).drafts;
    expect(review.state).toBe("review");
    await expect(decide(id, review.revision, edits(review), { kind: "discard" })).rejects.toThrow();
    await expect(setStage(id, id, null)).rejects.toThrow();
    await expect(send({ id, email: "test@example.org" }, id)).rejects.toThrow("already applied");
    await query("update candidate_deliveries set started_at=now()-interval '10 minutes' where user_id=$1", [id]);
    await decide(id, review.revision, edits(review), { kind: "unsent" });
    expect((await workspace(id)).drafts[0].state).toBe("draft");
  });
});
