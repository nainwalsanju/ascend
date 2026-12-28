import { randomUUID } from "node:crypto";
import { decide, prepare, workspace } from "@/lib/drafts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { activity, changeNote, deliverOutreach } from "@/lib/outreach";
import { linkedInProfile, type NoteInput } from "@/lib/activity-types";
import { timeline, runAfter } from "@/lib/activity";
import { query } from "@/lib/db";
import { beginGmail, disconnect, finishGmail } from "@/lib/gmail";
import { deletePerson, exportPerson, listApplications, setStage } from "@/lib/person";

const db = process.env.TEST_DATABASE_URL;
if (db) process.env.DATABASE_URL = db;
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("projects the daily check across midnight and rejects lookalike profile URLs", () => {
  expect(runAfter(new Date("2026-12-31T01:31:00Z")).toISOString()).toBe("2027-01-01T01:30:00.000Z");
  expect(runAfter(new Date("2026-12-31T00:00:00Z")).toISOString()).toBe("2026-12-31T01:30:00.000Z");
  expect(linkedInProfile("linkedin.com/in/test-user/?tracking=1")).toBe("https://www.linkedin.com/in/test-user");
  for (const url of [
    "https://www.linkedin.com.evil.example/in/a",
    "https://example.org",
    "https://linkedin.com/in/../../out",
    "javascript:alert(1)",
    "https://www.linkedin.com@other.example/in/test",
  ])
    expect(linkedInProfile(url)).toBe("");
});

const due = new Date(Date.now() + 600000).toISOString();
async function fixture() {
  const id = randomUUID();
  await query("insert into profiles(user_id) values ($1)", [id]);
  await query(
    `insert into jobs(id,ats,board,ats_job_id,company,domain,title,url,apply_url,level,content_hash)
    values($1,'lever','example',$1,'Company','example.org','Role','','','mid','original')`,
    [id],
  );
  await query(
    "insert into applications(user_id,job_id,stage,company,title,domain,url) values ($1,$1,'saved','Company','Role','example.org','')",
    [id],
  );
  const note: NoteInput = { job: id, channel: "gmail", recipient: "contact@example.org", subject: "Question", body: "Hello" };
  return { id, note };
}
async function mailbox(id: string, send: () => Response) {
  vi.stubEnv("GMAIL_CLIENT_ID", "test");
  vi.stubEnv("GMAIL_CLIENT_SECRET", "test");
  vi.stubEnv("GMAIL_TOKEN_KEY", Buffer.alloc(32, 2).toString("base64"));
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.includes("userinfo")) return Response.json({ email_verified: true, email: "test@example.org" });
    if (url.includes("token"))
      return Response.json({ access_token: "test", refresh_token: "test", scope: "https://www.googleapis.com/auth/gmail.send" });
    return send();
  });
  const start = beginGmail(id);
  await finishGmail(id, new URL(start.url).searchParams.get("state")!, start.cookie, "test");
  return (await activity(id)).mailbox!.version;
}
async function expire(id: string) {
  await query("update candidate_outreach set due_at=now()-interval '1 minute' where user_id=$1", [id]);
}
describe.skipIf(!db)("private candidate activity", () => {
  it("keeps LinkedIn manual even when due and preserves applicant stage", async () => {
    const { id, note } = await fixture();
    const { id: other } = await fixture();
    const link = { ...note, channel: "linkedin" as const, recipient: "https://www.linkedin.com/in/sample" };
    await expect(changeNote(other, { kind: "save", note: link })).rejects.toThrow();
    await expect(changeNote(id, { kind: "save", note: { ...link, recipient: "https://example.org/in/a" } })).rejects.toThrow();
    await changeNote(id, { kind: "schedule", note: link, due });
    const a = await activity(id);
    const revision = a.outreach[0].revision;
    expect((await activity(other)).outreach).toEqual([]);
    await expect(changeNote(other, { kind: "manual", revision })).rejects.toThrow();
    await expire(id);
    expect(await deliverOutreach()).toEqual({ claimed: 0, delivered: 0 });
    await changeNote(id, { kind: "manual", revision });
    await expect(changeNote(id, { kind: "cancel", revision })).rejects.toThrow();
    const jobs = await listApplications(id);
    expect(jobs[0].stage).toBe("saved");
    expect(timeline(await activity(id), jobs, true)[0]).toMatchObject({ channel: "linkedin", state: "sent", note: { manual: true } });
    expect((await exportPerson(id)).outreach).toHaveLength(1);
    await deletePerson(id);
    expect((await activity(id)).outreach).toHaveLength(0);
  });
  it("shows the application email and prevents concurrent outreach for the job", async () => {
    const { id, note } = await fixture();
    const send = vi.fn(() => Response.json({ id: "simulated" }));
    const version = await mailbox(id, send);
    await prepare({ id, name: "Test", email: "test@example.org" }, [id], false);
    const [draft] = (await workspace(id)).drafts;
    const edits = {
      answers: draft.data.questions.map((q) => q.answer),
      mail: { to: note.recipient, subject: note.subject, body: note.body },
      message: "",
    };
    await decide(id, draft.revision, edits, { kind: "gmail", due, mailbox: version });
    const [row] = timeline(await activity(id), await listApplications(id), true);
    expect(row).toMatchObject({ state: "scheduled", channel: "gmail", detail: note.recipient });
    await expect(changeNote(id, { kind: "schedule", note, due, mailbox: version })).rejects.toThrow("application email");
    await decide(id, row.id, edits, { kind: "cancel" });
    await changeNote(id, { kind: "schedule", note, due, mailbox: version });
    const [next] = (await workspace(id)).drafts;
    await expect(decide(id, next.revision, edits, { kind: "gmail", due, mailbox: version })).rejects.toThrow("outreach");
    await disconnect(id);
    expect(send).not.toHaveBeenCalled();
  });
  it("requires approval tied to a mailbox, cancels on disconnect and rejects stale revisions", async () => {
    const { id, note } = await fixture();
    const send = vi.fn(() => Response.json({ id: "simulated" }));
    const version = await mailbox(id, send);
    await expect(changeNote(id, { kind: "schedule", note, due, mailbox: randomUUID() })).rejects.toThrow();
    await expect(
      changeNote(id, { kind: "schedule", note: { ...note, subject: "x\r\nBcc: injected" }, due, mailbox: version }),
    ).rejects.toThrow();
    await changeNote(id, { kind: "save", note });
    const revision = (await activity(id)).outreach[0].revision;
    await changeNote(id, { kind: "schedule", note: { ...note, revision }, due, mailbox: version });
    await expect(changeNote(id, { kind: "save", note: { ...note, revision } })).rejects.toThrow();
    await disconnect(id);
    expect((await activity(id)).outreach[0]).toMatchObject({ state: "draft", due_at: null });
    await expire(id);
    expect((await deliverOutreach()).delivered).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
  it("sends approved Gmail outreach once even with two workers, without submitting the job", async () => {
    const { id, note } = await fixture();
    const send = vi.fn(() => Response.json({ id: "simulated" }));
    await changeNote(id, { kind: "schedule", note, due, mailbox: await mailbox(id, send) });
    await expect(changeNote(id, { kind: "save", note })).rejects.toThrow();
    await expire(id);
    await Promise.all([deliverOutreach(), deliverOutreach()]);
    expect(send).toHaveBeenCalledTimes(1);
    expect((await activity(id)).outreach[0]).toMatchObject({ state: "sent", manual: false });
    expect((await listApplications(id))[0].stage).toBe("saved");
  });
  it("requires fresh approval after Gmail changes or an employer closes a posting", async () => {
    const { id, note } = await fixture();
    const send = vi.fn(() => Response.json({ id: "simulated" }));
    await changeNote(id, { kind: "schedule", note, due, mailbox: await mailbox(id, send) });
    const next = await mailbox(id, send);
    const [draft] = (await activity(id)).outreach;
    expect(draft.state).toBe("draft");
    await changeNote(id, { kind: "schedule", note: { ...note, revision: draft.revision }, due, mailbox: next });
    await query("update jobs set closed_at=now() where id=$1", [id]);
    await expire(id);
    expect(await deliverOutreach()).toEqual({ claimed: 1, delivered: 0 });
    expect((await activity(id)).outreach[0].pause_reason).toContain("closed");
    expect(send).not.toHaveBeenCalled();
  });
  it.each(["description", "mailbox"])("returns a stale %s approval to drafts without sending", async (field) => {
    const { id, note } = await fixture();
    const send = vi.fn(() => Response.json({ id: "simulated" }));
    await changeNote(id, { kind: "schedule", note, due, mailbox: await mailbox(id, send) });
    if (field === "description") await query("update jobs set description='Updated without a scan' where id=$1", [id]);
    else await query("update candidate_mailboxes set version=gen_random_uuid() where user_id=$1", [id]);
    await expire(id);
    expect(await deliverOutreach()).toEqual({ claimed: 1, delivered: 0 });
    expect((await activity(id)).outreach[0].state).toBe("draft");
    expect(send).not.toHaveBeenCalled();
  });
  it("never retries uncertain delivery and never sends after a job closes", async () => {
    const { id, note } = await fixture();
    const send = vi.fn(() => {
      throw new Error("timeout");
    });
    await changeNote(id, { kind: "schedule", note, due, mailbox: await mailbox(id, send) });
    await expire(id);
    await deliverOutreach();
    await deliverOutreach();
    expect(send).toHaveBeenCalledTimes(1);
    const [r] = (await activity(id)).outreach;
    expect(r.state).toBe("review");
    await expect(changeNote(id, { kind: "manual", revision: r.revision })).rejects.toThrow();
    await expect(changeNote(id, { kind: "unsent", revision: r.revision })).rejects.toThrow();
    await query("update candidate_outreach set attempted_at=now()-interval '10 minutes' where user_id=$1", [id]);
    await changeNote(id, { kind: "unsent", revision: r.revision });
    const draft = (await activity(id)).outreach[0];
    await changeNote(id, {
      kind: "schedule",
      note: { ...note, revision: draft.revision },
      due,
      mailbox: (await activity(id)).mailbox!.version,
    });
    await setStage(id, id, "closed");
    await expire(id);
    await deliverOutreach();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
