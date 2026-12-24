"use server";

import { requireUser } from "@/lib/auth";
import * as hire from "@/lib/hire";
import type { Company, CompanyInput, HireStage, JobInput } from "@/lib/hire-types";
import { startPayment } from "@/lib/pay";
import { loadHire, type HireState } from "./state";

// Anyone who can reach the site can call these, so each one looks up the signed-in person's own company first.
// hire.ts cleans every argument and limits every query to that company.

type Told<T> = T | { error: string };
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** Hands the person the reason when something is refused. Real faults are thrown and logged. */
async function tell<T>(run: () => Promise<T>): Promise<Told<T>> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof hire.Refused) return { error: err.message };
    throw err;
  }
}
async function mine(): Promise<Company> {
  const company = await hire.companyOf((await requireUser()).id);
  if (!company) throw new hire.Refused("Add your company first.");
  return company;
}
/** Does the work, then returns everything the workspace shows, freshly read. */
const change = (work: (company: Company) => Promise<unknown>): Promise<Told<HireState>> =>
  tell(async () => {
    await work(await mine());
    return loadHire(await mine());
  });

export async function createCompany(input: CompanyInput, agreed: boolean): Promise<Told<{ ok: true }>> {
  const user = await requireUser();
  return tell(async () => {
    if (agreed !== true) throw new hire.Refused("Agree to the hiring rules to go on.");
    if (!(await hire.companyOf(user.id))) await hire.createCompany(user, Object(input));
    return { ok: true as const };
  });
}
export async function saveCompany(input: CompanyInput) {
  return change((c) => hire.saveCompany(c, Object(input)));
}
export async function saveLogo(form: FormData | null) {
  const file = form?.get("logo");
  return change(async (c) => hire.saveLogo(c, file instanceof File ? Buffer.from(await file.arrayBuffer()) : null));
}
export async function saveJob(input: JobInput, id?: string) {
  return change((c) => hire.saveJob(c, Object(input), text(id) || undefined));
}
export async function closeJob(id: string) {
  return change((c) => hire.closeJob(c, text(id)));
}
export async function renewJob(id: string) {
  return change((c) => hire.renewJob(c, text(id)));
}
export async function invite(jobId: string, person: string, message: string) {
  return change((c) => hire.invite(c, text(jobId), text(person), text(message)));
}
export async function move(id: string, stage: HireStage) {
  return tell(async () => hire.moveCandidate(await mine(), text(id), stage));
}
export async function note(id: string, value: string) {
  return tell(async () => hire.noteCandidate(await mine(), text(id), text(value)));
}
export async function people(jobId: string, search: string) {
  return tell(async () => hire.findPeople(await mine(), text(jobId), text(search)));
}
export async function pay(plan: string): Promise<Told<{ url: string }>> {
  return tell(async () => ({ url: await startPayment(await mine(), text(plan)) }));
}
