"use server";

import { requireUser } from "@/lib/auth";
import * as apply from "@/lib/apply";
import { query } from "@/lib/db";
import * as hire from "@/lib/hire";
import * as person from "@/lib/person";
import { findContact, readResume } from "@/lib/resume";
import { scanJobs } from "@/lib/scan";
import { findSkills } from "@/lib/skills";
import type { Search, Stage } from "@/lib/types";

// Each of these can be called by anyone who can reach the site, so each one starts by checking who is signed in
// and works only on that person's rows. Arguments are untrusted: person.ts cleans them.

const text = (v: unknown) => (typeof v === "string" ? v : "");

export async function saveFacts(facts: Record<string, string>) {
  await person.saveFacts((await requireUser()).id, Object(facts));
}
export async function saveSearch(search: Search) {
  await person.saveSearch((await requireUser()).id, Object(search));
}
export async function saveSkills(skills: string[]) {
  await person.saveSkills((await requireUser()).id, Array.isArray(skills) ? skills.map(text) : []);
}
export async function setStage(jobId: string, stage: Stage | "hidden" | null) {
  await person.setStage((await requireUser()).id, text(jobId), stage);
}
export async function saveNote(jobId: string, note: string) {
  await person.saveNote((await requireUser()).id, text(jobId), text(note));
}
export async function forgetAnswer(qkey: string) {
  await person.deleteAnswer((await requireUser()).id, text(qkey));
}
export async function saveAnswer(jobId: string, question: string, answer: string): Promise<string> {
  const user = await requireUser();
  const [job] = await query<{ countries: string[]; company: string }>("select countries, company from jobs where id = $1", [text(jobId)]);
  if (!job || !text(answer).trim()) throw new Error("Nothing to save.");
  return person.saveAnswer(user.id, text(question), text(answer), job);
}

export async function uploadResume(form: FormData): Promise<{ error: string } | { person: Awaited<ReturnType<typeof person.getPerson>> }> {
  const user = await requireUser();
  const file = form.get("resume");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a PDF file." };
  try {
    const pdf = Buffer.from(await file.arrayBuffer());
    const content = await readResume(new Uint8Array(pdf)); // the reader empties the copy it is given
    await person.saveResume(user.id, file.name, content, findSkills(content), findContact(content), pdf);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "This PDF could not be read." };
  }
  return { person: await person.getPerson(user.id) };
}

// ------------------------------------------------------------------ jobs posted on Ascend

const told = async (run: () => Promise<void>): Promise<{ error?: string }> => {
  try {
    await run();
    return {};
  } catch (err) {
    if (err instanceof hire.Refused) return { error: err.message };
    throw err;
  }
};

export async function previewApplication(jobId: string) {
  return apply.preview(await requireUser(), text(jobId));
}
export async function sendApplication(jobId: string, answers: Record<string, string>, message: string) {
  const user = await requireUser();
  return told(() => apply.send(user, text(jobId), Object(answers), message));
}
export async function withdraw(jobId: string) {
  await apply.withdraw((await requireUser()).id, text(jobId));
}
export async function sayNo(jobId: string) {
  await apply.sayNo((await requireUser()).id, text(jobId));
}
export async function setOpenToWork(open: boolean) {
  await apply.setOpenToWork((await requireUser()).id, open === true);
}
export async function reportJob(jobId: string, reason: string) {
  const user = await requireUser();
  return told(() => apply.report(user.id, text(jobId), reason));
}

// ------------------------------------------------------------------ the owner of the site

async function requireOwner() {
  if (!(await person.getPerson((await requireUser()).id)).is_owner) throw new Error("Only the owner can do this.");
}
export async function decideCompany(id: string, ok: boolean) {
  await requireOwner();
  await hire.decideCompany(text(id), ok === true ? "approved" : "blocked");
  return hire.reviewQueue();
}
export async function decideJob(id: string, ok: boolean) {
  await requireOwner();
  await hire.decideJob(text(id), ok === true);
  return hire.reviewQueue();
}
export async function closeReport(id: string, takeDown: boolean) {
  await requireOwner();
  await hire.closeReport(text(id), takeDown === true);
  return hire.reviewQueue();
}

export async function downloadMyData(): Promise<string> {
  return JSON.stringify(await person.exportPerson((await requireUser()).id), null, 2);
}

export async function scanNow() {
  await requireOwner();
  return scanJobs(query);
}
