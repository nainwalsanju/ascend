import type { Inbox } from "./draft-types";
import type { Mail } from "./gmail";
import type { Shared } from "./hire-types";

export type Channel = "gmail" | "linkedin";
export type NoteInput = {
  job: string;
  channel: Channel;
  revision?: string;
  recipient: string;
  subject: string;
  body: string;
};
export type NoteAction =
  | { kind: "save"; note: NoteInput }
  | { kind: "schedule"; note: NoteInput; due: string; mailbox?: string }
  | { kind: "cancel" | "discard" | "manual" | "confirmed" | "unsent"; revision: string };

export type Outreach = {
  job_id: string;
  company: string;
  title: string;
  channel: Channel;
  recipient: string;
  subject: string;
  body: string;
  state: "draft" | "scheduled" | "sent" | "review";
  revision: string;
  sender: string | null;
  pause_reason: string | null;
  due_at: string | null;
  updated_at: string;
  attempted_at: string | null;
  sent_at: string | null;
  manual: boolean;
};

export type Receipt = {
  channel: "ascend" | "gmail" | "desktop";
  job_id: string;
  title: string | null;
  company: string | null;
  state: "sent" | "review";
  started_at: string;
  sender: string | null;
  mail: Mail | null;
  shared: Shared | null;
};

export type Activity = Inbox & { outreach: Outreach[]; receipts: Receipt[] };
export function linkedInProfile(raw: string) {
  const slug = /^(?:https:\/\/)?(?:www\.)?linkedin\.com\/in\/([a-z0-9_-]{1,100})\/?(?:[?#][^\s]*)?$/i.exec(raw.trim())?.[1];
  return slug ? "https://www.linkedin.com/in/" + slug : "";
}
