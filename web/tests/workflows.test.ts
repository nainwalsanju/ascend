import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentInfo, configure, dailyAgents, runAgent } from "@/lib/agent";
import { feedRows, readBoard, type Company } from "@/lib/boards";
import { authorizedCron } from "@/lib/cron";
import { transaction, query } from "@/lib/db";
import { workspace } from "@/lib/drafts";
import { companyOf, listCandidates, moveCandidate } from "@/lib/hire";
import { propose, respond } from "@/lib/meetings";
import { deletePerson, exportPerson, listApplications } from "@/lib/person";
import { scanJobs } from "@/lib/scan";
import { calendar, practice, source, type Meeting, type Mode } from "@/lib/workflow";
import { preview, submit, withdraw } from "@/lib/apply";
const db = process.env.TEST_DATABASE_URL;
if (db) process.env.DATABASE_URL = db;
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("blocks missing and incorrect credentials on scheduled routes", () => {
  const req = (token: string) =>
    new Request("https://example.invalid/api/daily-search", { headers: { authorization: "Bearer " + token } });
  vi.stubEnv("CRON_SECRET", "");
  expect(authorizedCron(req(""))).toBe(false);
  const secret = randomUUID();
  vi.stubEnv("CRON_SECRET", secret);
  expect(authorizedCron(new Request("https://example.invalid/api/scan"))).toBe(false);
  expect(authorizedCron(req(randomUUID()))).toBe(false);
  expect(authorizedCron(req(secret))).toBe(true);
});

const feed: Company = { name: "Himalayas", domain: "himalayas.app", ats: "himalayas", board: "india" };
const listing = {
  guid: "https://himalayas.app/jobs/sample",
  applicationLink: "https://himalayas.app/apply/sample?source=feed",
  companyName: "Sample",
  title: "Engineer",
  locationRestrictions: ["India"],
  description: "<b>Build</b> Java services",
  pubDate: 1800000000,
  expiryDate: 2500000000,
};
it("keeps the source destination, employer, location and readable description distinct", () => {
  const [r] = feedRows(feed, [listing]);
  expect(r.id).toMatch(/^[a-f0-9]{32}$/);
  expect(feedRows(feed, [{ ...listing, guid: listing.guid + "?ref=board" }])[0].id).toBe(r.id);
  expect(r).toMatchObject({
    url: listing.guid,
    applyUrl: listing.applicationLink,
    employer: "Sample",
    text: "Build Java services",
    location: "India",
  });
  expect(() => feedRows(feed, [{ ...listing, applicationLink: "https://himalayas.app.example.org/apply" }])).toThrow();
  expect(source("himalayas:india:sample")[0]).toBe("Himalayas");
  const [j] = feedRows({ ...feed, domain: "jobicy.com", ats: "jobicy" }, [
    {
      id: 55,
      url: "https://jobicy.com/jobs/55",
      companyName: "Sample",
      jobTitle: "Engineer",
      jobGeo: "APAC",
      pubDate: "2026-12-01",
      expiryDate: "2027-01-01",
    },
  ]);
  expect(j.applyUrl).toBe(j.url);
});
it("rejects incomplete pagination and malformed boards without retiring listings", async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ totalFound: 100, content: [] }))
    .mockResolvedValueOnce(Response.json({ jobs: [{ title: "No URL" }] }));
  vi.stubGlobal("fetch", mock);
  await expect(readBoard({ ...feed, ats: "smartrecruiters" })).rejects.toThrow();
  await expect(readBoard({ ...feed, ats: "greenhouse" })).rejects.toThrow();
});
it("uses real job requirements for practice and prevents calendar property injection", () => {
  const questions = practice({
    title: "Analyst",
    skills: ["SQL"],
    level: "mid",
    description: "Build weekly forecasts from usage data.",
  });
  expect(questions.join(" ")).toContain("SQL");
  expect(questions.join(" ")).toContain("Build weekly forecasts");
  const event = calendar(
    {
      revision: randomUUID(),
      format: "video",
      starts: "2027-01-01T09:00:00Z",
      instructions: "Room\r\nATTENDEE:sample",
      status: "accepted",
      reply: "",
    },
    "å".repeat(80),
  );
  expect(event).toContain("DTEND:20270101T093000Z");
  expect(event).not.toContain("\r\nATTENDEE:");
  expect(event.split("\r\n").every((s) => Buffer.byteLength(s) <= 75)).toBe(true);
});

async function fixture() {
  const who = randomUUID(),
    hr = randomUUID();
  const [co] = await query<{ id: string }>(
    "insert into companies(name,website,city,country,status) values('Sample',$1,'City','IN','approved') returning id",
    [hr + ".example"],
  );
  await query("insert into company_people(user_id,company_id,email) values ($1,$2,'hr@example.invalid')", [hr, co.id]);
  await query(
    `insert into profiles(user_id,ready_at,facts,skills,search,resume_name)
 values($1,now(),'{"first_name":"Sam","last_name":"Test","email":"sam@example.invalid"}',array[$1::text],
 '{"roles":["backend"],"workIn":["IN"],"levels":["mid"],"remoteOnly":true}','test.pdf')`,
    [who],
  );
  await query("insert into resume_files(user_id,name,pdf) values($1,'test.pdf',$2)", [who, Buffer.from("test")]);
  async function post(title: string, ats = "ascend", questions: string[] = [], other = false) {
    const job = ats + ":sample:" + randomUUID();
    await query(
      `insert into jobs(id,ats,board,ats_job_id,company,domain,title,url,apply_url,level,content_hash,company_id,questions,live,expires_at,countries,remote,roles,skills)
    values($1,$2,'sample',$1,'Sample','example.invalid',$3,'https://example.invalid/job','https://example.invalid/apply','mid','test',$4,$5,true,now()+interval '3 days','{IN}',true,'{backend}',$6)`,
      [job, ats, title, ats === "ascend" ? co.id : null, JSON.stringify(questions), other ? [who, "Missing"] : [who]],
    );
    return job;
  }
  async function enable(mode: Mode = "apply", daily = 3) {
    const { config, version } = await agentInfo(who);
    await configure(who, { mode, ai: false, daily, revision: config.revision }, version);
    return (await agentInfo(who)).config;
  }
  return { who, hr, post, enable };
}

describe.skipIf(!db)("isolated workflows", () => {
  it("rejects a stale profile version and shows the updated choices before reauthorization", async () => {
    const { who } = await fixture();
    const old = await agentInfo(who);
    await query("update profiles set search=jsonb_set(search,'{levels}', '[\"senior\"]') where user_id=$1", [who]);
    await expect(configure(who, { ...old.config, mode: "apply" }, old.version)).rejects.toThrow();
    const fresh = await agentInfo(who);
    expect(fresh.version).not.toBe(old.version);
    expect(fresh.search.levels).toEqual(["senior"]);
    expect(fresh.config.mode).toBe("off");
  });
  it("rolls back the application, receipt and PDF copy if the approved bytes differ", async () => {
    const { who, post } = await fixture();
    const job = await post("Developer");
    const view = await preview({ id: who, email: "" }, job);
    expect(view?.shared.resume).toBe("test.pdf");
    await expect(transaction((q) => submit(q, who, job, view!.shared, {}, "", undefined, "0".repeat(64)))).rejects.toThrow(
      /resume/,
    );
    expect(await query("select 1 from candidates where user_id=$1", [who])).toHaveLength(0);
    expect((await exportPerson(who)).deliveries).toHaveLength(0);
  });
  it("recovers an interrupted preparation once as a draft even when automatic submissions are enabled", async () => {
    const { who, post, enable } = await fixture();
    const job = await post("Developer");
    await enable();
    await query(
      "insert into applications(user_id,job_id,company,domain,title,url,stage) values ($1,$2,'Sample','','Developer','','saved')",
      [who, job],
    );
    await query("insert into search_runs(user_id,day,results) values ($1,(now() at time zone 'UTC')::date-1,$2)", [
      who,
      JSON.stringify([{ id: job, company: "Sample", title: "Developer", matched: 1, asked: 1, result: "manual" }]),
    ]);
    await runAgent(who);
    expect((await agentInfo(who)).runs[0].results).toMatchObject([{ id: job, result: "draft", recovered: true }]);
    expect((await workspace(who)).drafts).toMatchObject([{ state: "draft" }]);
    expect((await exportPerson(who)).deliveries).toHaveLength(0);
  });
  it("drains more than fifty pending accounts while the daily time budget allows", async () => {
    const users = Array.from({ length: 51 }, () => randomUUID());
    await query("insert into profiles(user_id) select unnest($1::text[])", [users]);
    try {
      await query("insert into search_agents(user_id,mode,daily,consent) select unnest($1::text[]),'draft',1,'outdated'", [
        users,
      ]);
      await dailyAgents(Date.now() + 100000, []);
      expect(await query("select 1 from search_runs where user_id=any($1) and finished_at is not null", [users])).toHaveLength(
        users.length,
      );
    } finally {
      await query("delete from profiles where user_id=any($1)", [users]);
    }
  });
  it("defaults off, claims one concurrent daily run, caps submissions and records a receipt", async () => {
    const { who, post, enable } = await fixture();
    await post("Architect");
    await post("Engineer");
    expect(await runAgent(who)).toBe(false);
    await expect(enable("apply", 11)).rejects.toThrow();
    await enable("apply", 1);
    const claimed = await Promise.all([runAgent(who), runAgent(who)]);
    expect(claimed.sort()).toEqual([false, true]);
    expect((await agentInfo(who)).runs).toMatchObject([{ results: [{ result: "applied" }], note: "" }]);
    expect((await exportPerson(who)).deliveries).toMatchObject([{ channel: "ascend", state: "sent" }]);
    expect(await listApplications(who)).toHaveLength(1);
    await deletePerson(who);
    expect(await query("select 1 from search_runs where user_id=$1", [who])).toHaveLength(0);
  });
  it("keeps external, incomplete and screening jobs as drafts, including duplicate titles", async () => {
    const { who, post, enable } = await fixture();
    await post("External", "lever");
    await post("External", "lever");
    await post("Required", "ascend", ["What is your notice period?"]);
    await post("Other", "ascend", [], true);
    await enable("apply", 10);
    await runAgent(who);
    expect((await workspace(who)).drafts).toHaveLength(3);
    expect((await exportPerson(who)).deliveries).toHaveLength(0);
  });
  it("honors pause, stale settings and profile invalidation even when a resume has the same name", async () => {
    const { who, post, enable } = await fixture();
    await post("Writer");
    const current = await enable();
    const { version } = await agentInfo(who);
    await enable("off");
    expect(await runAgent(who)).toBe(false);
    await expect(configure(who, current, version)).rejects.toThrow();
    const config = await enable();
    expect(await runAgent(who, [], current.revision!)).toBe(false);
    await query("update resume_files set pdf=$2 where user_id=$1", [who, Buffer.from("different")]);
    expect((await agentInfo(who)).paused).toBe(true);
    await expect(configure(who, config, version)).rejects.toThrow();
    await runAgent(who);
    expect(await listApplications(who)).toEqual([]);
  });
  it("leaves jobs untouched when the budget is exhausted and never submits in draft mode", async () => {
    const { who, post, enable } = await fixture();
    await post("Analyst");
    await enable("draft");
    expect((await dailyAgents(Date.now(), [])).processed).toBe(0);
    expect((await agentInfo(who)).runs).toHaveLength(0);
    await runAgent(who);
    expect((await workspace(who)).drafts).toMatchObject([{ state: "draft" }]);
    expect((await exportPerson(who)).deliveries).toHaveLength(0);
  });
  it("never revives hidden jobs, withdrawn applications or failed boards", async () => {
    const { who, post, enable } = await fixture();
    const hidden = await post("Hidden");
    await query(
      "insert into applications(user_id,job_id,company,domain,title,url,stage) values ($1,$2,'Sample','','Hidden','','hidden')",
      [who, hidden],
    );
    const job = await post("Prior");
    await query("insert into candidate_deliveries(user_id,job_id,state,channel) values($1,$2,'sent','ascend')", [who, job]);
    await enable();
    await runAgent(who);
    expect(await listApplications(who)).toEqual([]);
    const b = await fixture();
    await b.post("Offline");
    await b.enable();
    await runAgent(b.who, ["Sample"]);
    expect(await listApplications(b.who)).toEqual([]);
  });
  it("scopes proposals, replies, edits, cancellation and stage changes to the right parties", async () => {
    const { who, hr, post, enable } = await fixture();
    const job = await post("Engineering");
    await enable();
    await runAgent(who);
    const company = (await companyOf(hr))!;
    const [c] = await listCandidates(company);
    const info = {
      format: "video" as const,
      starts: new Date(Date.now() + 3600000).toISOString(),
      instructions: "Join meeting room 2",
    };
    await expect(propose(hr, c.id, null, info)).rejects.toThrow();
    await moveCandidate(company, c.id, "interview");
    await expect(propose(randomUUID(), c.id, null, info)).rejects.toThrow();
    await expect(propose(hr, c.id, null, { ...info, starts: "2020-01-01" })).rejects.toThrow();
    await propose(hr, c.id, null, info);
    const current = async () => (await listApplications(who))[0].meeting as Meeting;
    const proposal = await current();
    await expect(respond(randomUUID(), proposal.revision, "accepted", "")).rejects.toThrow();
    await query("update interviews set starts=now()-interval '1 hour' where candidate_id=$1", [c.id]);
    await expect(respond(who, proposal.revision, "accepted", "")).rejects.toThrow();
    await respond(who, proposal.revision, "change", "Try next week");
    await expect(respond(who, proposal.revision, "accepted", "")).rejects.toThrow();
    expect((await listCandidates(company))[0].meeting?.reply).toBe("Try next week");
    await propose(hr, c.id, (await current()).revision, info);
    await respond(who, (await current()).revision, "accepted", "See you");
    const accepted = await current();
    await expect(propose(hr, c.id, accepted.revision, info)).rejects.toThrow();
    await propose(hr, c.id, accepted.revision, null);
    await propose(hr, c.id, null, info);
    await moveCandidate(company, c.id, "offer");
    expect(await current()).toBeNull();
    await moveCandidate(company, c.id, "interview");
    await propose(hr, c.id, null, info);
    await withdraw(who, job);
    expect(await query("select 1 from interviews where candidate_id=$1", [c.id])).toHaveLength(0);
  });
  it("retains a rolling-feed listing when it leaves the latest page and expires it by date", async () => {
    const c = { ...feed, board: randomUUID() };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ jobs: [listing] }))
      .mockImplementation(async () => Response.json({ jobs: [] }));
    vi.stubGlobal("fetch", fetch);
    expect((await scanJobs(query, [c])).jobs_new).toBe(1);
    expect((await scanJobs(query, [c])).jobs_closed).toBe(0);
    await query("update jobs set expires_at=now()-interval '1 day' where board=$1", [c.board]);
    expect((await scanJobs(query, [c])).jobs_closed).toBe(1);
  });
});
