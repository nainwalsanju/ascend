import type { Shared } from "./hire-types";
import type { Mail } from "./gmail";
import type { Question } from "./types";

export type DraftData = {
  questions: Question[];
  complete: boolean;
  shared?: Shared;
  url: string;
  message: string;
  mail: Mail;
  fingerprint: string;
  mailbox?: string;
  sender?: string;
};
export type Draft = {
  job_id: string;
  revision: string;
  data: DraftData;
  state: "draft" | "scheduled" | "review" | "sent";
  channel: "ascend" | "gmail" | null;
  due_at: string | null;
  started_at?: string | null;
};
export type Edits = { answers: string[]; mail: Mail; message: string };
export type Decision =
  { kind: "save" | "cancel" | "discard" | "unsent" | "confirmed" | "external" } | { kind: "ascend" | "gmail"; due: string; mailbox?: string };
export type Inbox = { suggestedTime?:string; drafts: Draft[]; mailbox?: { address: string; version: string }; configured: boolean };
