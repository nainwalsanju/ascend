import type { Preview } from "@/lib/apply";
import type { Invitation } from "@/lib/hire-types";
import type { Application, Facts, JobDetail, JobRow, Question, Search, Stage } from "@/lib/types";

export type SavedAnswer = { qkey: string; question: string; answer: string };
export type Me = { facts: Facts; search: Search; skills: string[]; resume_name: string | null; open_to_work: boolean };
export type FormAnswers = { open: boolean; complete: boolean; questions: Question[] };
export type Found = { jobs: JobRow[]; total: number };

/** What the workspace can do. The real app saves to the account; the demo only remembers until the page closes. */
export type Actions = {
  saveFacts(facts: Record<string, string>): Promise<void>;
  saveSearch(search: Search): Promise<void>;
  saveSkills(skills: string[]): Promise<void>;
  setStage(jobId: string, stage: Stage | "hidden" | null): Promise<void>;
  saveNote(jobId: string, note: string): Promise<void>;
  /** Returns the key the answer is kept under. */
  saveAnswer(jobId: string, question: string, answer: string): Promise<string>;
  forgetAnswer(qkey: string): Promise<void>;
  uploadResume(form: FormData): Promise<{ error: string } | { person: Me }>;
  /** For jobs posted on Ascend. */
  previewApplication(jobId: string): Promise<Preview | null>;
  sendApplication(jobId: string, answers: Record<string, string>, message: string): Promise<{ error?: string }>;
  withdraw(jobId: string): Promise<void>;
  sayNo(jobId: string): Promise<void>;
  setOpenToWork(open: boolean): Promise<void>;
  reportJob(jobId: string, reason: string): Promise<{ error?: string }>;
};

export type Workspace = {
  demo: boolean;
  me: Me;
  setMe(me: Me): void;
  stages: Record<string, string>;
  applications: Application[];
  /** Moves a job, updates the screen at once, and puts it back if saving fails. */
  move(job: Pick<JobRow, "id" | "company" | "domain" | "title"> & { url?: string }, stage: Stage | "hidden" | null, message?: string): Promise<void>;
  setNote(jobId: string, note: string): Promise<void>;
  invitations: Invitation[];
  setInvitations(list: Invitation[]): void;
  /** Shows a job as sent after Ascend has sent it. */
  sent(job: Pick<JobRow, "id" | "company" | "domain" | "title"> & { url?: string }): void;
  /** Takes back an application that was sent through Ascend. */
  takeBack(jobId: string): Promise<void>;
  saved: SavedAnswer[];
  setSaved(saved: SavedAnswer[]): void;
  actions: Actions;
  say(message: string): void;
  /** Runs a save and says so if it fails. Returns whether it worked. */
  attempt(run: () => Promise<unknown>, done?: string): Promise<boolean>;
};

/** The person as the server should see them: their session, or for the demo the settings on screen. */
export function asWho(ws: Pick<Workspace, "demo" | "me">): URLSearchParams {
  if (!ws.demo) return new URLSearchParams({ as: "me" });
  const { search, skills } = ws.me;
  return new URLSearchParams({ workIn: search.workIn.join(","), roles: search.roles.join(","), levels: search.levels.join(","), remoteOnly: search.remoteOnly ? "1" : "", skills: skills.join(",") });
}

export async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? "Ascend could not load this. Check your connection and try again.");
  return body as T;
}

export const jobUrl = (id: string, path = "") => `/api/jobs/${encodeURIComponent(id)}${path}`;
export type { Application, JobDetail, JobRow, Question, Stage };
