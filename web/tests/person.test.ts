import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { query } from "@/lib/db";
import { findJobs, getJob } from "@/lib/match";
import * as person from "@/lib/person";
import { EMPTY_SEARCH, type Search } from "@/lib/types";

// Runs only against a throwaway database that has db/schema.sql applied: TEST_DATABASE_URL=postgres://...
// Every test uses new random ids, so nothing needs cleaning up.
const db = process.env.TEST_DATABASE_URL;
if (db) process.env.DATABASE_URL = db;

let run = "";
let asha = "";
let ben = "";
beforeEach(() => {
  run = randomUUID();
  asha = `test-asha-${run}`;
  ben = `test-ben-${run}`;
});

const id = (name: string) => `test:${run}:${name}`;
const addJob = (name: string, extra: Record<string, unknown> = {}) => {
  const row = {
    id: id(name), ats: "test", board: run, ats_job_id: name, company: `TestCo ${run} ${name}`, domain: "test.invalid", title: "Backend Engineer",
    location: "Pune, India", url: "https://x.test", apply_url: "https://x.test/a", countries: ["IN"], remote: false, roles: ["backend"], level: "senior",
    skills: ["Python", "Kafka"], content_hash: "x", ...extra,
  };
  const keys = Object.keys(row);
  return query(`insert into jobs (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
};
const search = (s: Partial<Search>): Search => ({ ...EMPTY_SEARCH, workIn: ["IN"], ...s });
const found = async (s: Search, skills: string[] = ["Python"]) => (await findJobs(s, skills, { text: run })).jobs;

describe.skipIf(!db)("stored data", () => {
  it("keeps each person's data apart", async () => {
    await addJob("1");
    await person.saveFacts(asha, { first_name: "Asha", phone: "123" });
    await person.setStage(asha, id("1"), "applied");
    await person.saveNote(asha, id("1"), "private note");
    await person.saveAnswer(asha, "Why us?", "Because", { countries: ["IN"], company: "x" });

    expect((await person.getPerson(ben)).facts).toEqual({});
    expect(await person.listApplications(ben)).toEqual([]);
    expect(await person.savedAnswers(ben)).toEqual([]);
    expect(JSON.stringify(await person.exportPerson(ben))).not.toContain("private note");

    // Ben acting on the same job, or removing his account, touches only his own copy
    await person.setStage(ben, id("1"), "closed");
    await person.saveNote(ben, id("1"), "ben");
    await person.deleteAnswer(ben, "why us");
    await person.deletePerson(ben);
    expect(await person.listApplications(ben)).toEqual([]);
    expect(await person.listApplications(asha)).toMatchObject([{ stage: "applied", note: "private note" }]);
    expect(await person.savedAnswers(asha)).toHaveLength(1);
  });

  it("leaves nothing behind when a person closes their account", async () => {
    await addJob("1");
    await person.setStage(asha, id("1"), "saved");
    await person.saveAnswer(asha, "Why us?", "Because", { countries: [], company: "x" });
    await person.deletePerson(asha);
    for (const table of ["profiles", "applications", "saved_answers"]) expect(await query(`select 1 from ${table} where user_id = $1`, [asha])).toEqual([]);
  });

  it("cannot be made owner or given unknown fields from the browser", async () => {
    await person.saveFacts(asha, { first_name: "A", is_owner: "true", country: "Narnia", website: "javascript:alert(1)" });
    const p = await person.getPerson(asha);
    expect(p.is_owner).toBe(false);
    expect(p.facts).toEqual({ first_name: "A", country: "", website: "https://javascript:alert(1)" });
  });

  it("keeps an application after its job is taken down", async () => {
    await addJob("1", { closed_at: new Date() });
    await person.setStage(asha, id("1"), "applied");
    await person.setStage(asha, id("1"), "interview");
    expect(await person.listApplications(asha)).toMatchObject([{ stage: "interview", job_open: false, company: `TestCo ${run} 1` }]);
  });

  it("never overwrites typed details with ones read from a resume", async () => {
    await person.saveFacts(asha, { phone: "typed" });
    await person.saveResume(asha, "a.pdf", "text", ["Python"], { phone: "read", city: "Pune" });
    expect((await person.getPerson(asha)).facts).toEqual({ phone: "typed", city: "Pune" });
  });

  it("lets an invite be used once, before it expires", async () => {
    const add = (token: string, when: string) =>
      query(`insert into invites (token_hash, facts, skills, is_owner, expires_at) values ($1, '{"first_name":"Asha"}', '{Python}', true, now() + $2::interval)`, [person.hashToken(token), when]);
    await add(`new-${run}`, "1 day");
    await add(`old-${run}`, "-1 day");
    expect(await person.claimInvite(asha, `wrong-${run}`)).toBe(false);
    expect(await person.claimInvite(asha, `old-${run}`)).toBe(false);
    const both = await Promise.all([person.claimInvite(asha, `new-${run}`), person.claimInvite(ben, `new-${run}`)]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await person.inviteIsOpen(`new-${run}`)).toBe(false);
    const owners = [await person.getPerson(asha), await person.getPerson(ben)].filter((p) => p.is_owner);
    expect(owners).toHaveLength(1);
    expect(owners[0]).toMatchObject({ facts: { first_name: "Asha" }, skills: ["Python"] });
  });

  it("shows only jobs the person can take", async () => {
    await addJob("india");
    await addJob("us", { countries: ["US"] });
    await addJob("remote-us", { countries: ["US"], remote: true });
    await addJob("anywhere", { countries: [], remote: true });
    await addJob("unknown", { countries: ["??"] });
    await addJob("closed", { closed_at: new Date() });
    const names = async (s: Search) => (await found(s)).map((j) => j.id.split(":")[2]).sort();
    expect(await names(search({}))).toEqual(["anywhere", "india"]);
    expect(await names(search({ remoteOnly: true }))).toEqual(["anywhere"]);
    expect(await names(search({ workIn: ["US"] }))).toEqual(["anywhere", "remote-us", "us"]);
    expect(await names(search({ levels: ["junior"] }))).toEqual([]);
  });

  it("counts shared skills and ranks by them", async () => {
    await addJob("few", { skills: ["Rust", "Go", "Java", "Kafka", "Python"] });
    await addJob("many", { skills: ["Python", "Kafka", "SQL", "Redis", "AWS"] });
    const jobs = await found(search({}), ["Python", "Kafka", "SQL"]);
    expect(jobs.map((j) => [j.id, j.matched, j.asked])).toEqual([[id("many"), 3, 5], [id("few"), 2, 5]]);
    expect(await getJob(id("many"), ["SQL"])).toMatchObject({ matched: 1, closed: false });
  });

  it("treats search text as plain text", async () => {
    await addJob("1");
    expect((await findJobs(search({}), [], { text: `%${run}%` })).total).toBe(0);
    expect((await findJobs(search({}), [], { text: "' or '1'='1" })).total).toBe(0);
  });
});
