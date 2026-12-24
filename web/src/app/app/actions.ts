"use server";

import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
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
    const content = await readResume(new Uint8Array(await file.arrayBuffer()));
    await person.saveResume(user.id, file.name, content, findSkills(content), findContact(content));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "This PDF could not be read." };
  }
  return { person: await person.getPerson(user.id) };
}

export async function downloadMyData(): Promise<string> {
  return JSON.stringify(await person.exportPerson((await requireUser()).id), null, 2);
}

export async function scanNow() {
  const user = await requireUser();
  if (!(await person.getPerson(user.id)).is_owner) throw new Error("Only the owner can start a scan.");
  return scanJobs(query);
}
