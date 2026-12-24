import "server-only";
import { invitesUsed, listCandidates, listJobs } from "@/lib/hire";
import type { Candidate, Company, HireJob } from "@/lib/hire-types";
import { planOf, pricesOn, type Plan } from "@/lib/plans";

export type HireState = { company: Company; jobs: HireJob[]; candidates: Candidate[]; invitesUsed: number; plan: Plan; prices: boolean };

export async function loadHire(company: Company): Promise<HireState> {
  const [jobs, candidates, used] = await Promise.all([listJobs(company), listCandidates(company), invitesUsed(company)]);
  return { company, jobs, candidates, invitesUsed: used, plan: planOf(company), prices: pricesOn() };
}
