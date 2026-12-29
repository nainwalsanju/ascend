import type { JobDetail } from "./types";
import type { HireJob } from "./hire-types";

export const sources = {
  greenhouse: ["Greenhouse", "Published questions and supported Chrome fields"],
  ashby: ["Ashby", "Hosted questions when accessible and supported Chrome fields"],
  lever: ["Lever", "Standard fields only. Check extra questions in Chrome"],
  smartrecruiters: ["SmartRecruiters", "Standard answers to copy. Complete screening on the employer site"],
  himalayas: ["Himalayas", "Remote listing · copy standard answers and continue on Himalayas"],
  jobicy: ["Jobicy", "Remote listing · copy standard answers and continue on Jobicy"],
  ascend: ["Ascend", "Apply directly on Ascend"],
} as const;
export function source(id: string) {
  const key = id.split(":")[0];
  return Object.hasOwn(sources, key) ? sources[key as keyof typeof sources] : ["Employer site", "Check the original posting"];
}

export type Mode = "off" | "draft" | "apply";
export type Plan = { zone: string; days: number[]; time: string; mail: string };
export type Settings = {
  plan?: Plan | null;
  next?: string | null;
  missed?: string | null;
  mode: Mode;
  daily: number;
  ai: boolean;
  revision: string | null;
};
export type Outcome = {
  recovered?: boolean;
  id: string;
  title: string;
  company: string;
  matched: number;
  asked: number;
  result: "draft" | "applied" | "manual";
};
export type Run = { started_at: string; finished_at: string | null; results: Outcome[]; note: string };
export const modes = { video: "Video", phone: "Phone", onsite: "In person" };
export type Meeting = {
  revision: string;
  starts: string;
  format: keyof typeof modes;
  instructions: string;
  status: "proposed" | "accepted" | "change";
  reply: string;
};
export type MeetingRequest = Pick<Meeting, "starts" | "format" | "instructions">;

export function practice(job: Pick<JobDetail | HireJob, "skills" | "title" | "description" | "level">) {
  const duties = job.description
    .split(/[\n•]+|(?<=\.)\s+/)
    .map((s) => s.replace(/^[\s*-]+/, "").trim())
    .filter((s) => s.length > 24 && s.length < 280 && !/https?:|@/.test(s));
  const focus =
    duties.find((s) =>
      /\b(build|develop|design|manage|lead|own|deliver|support|create|ensure|work with|experience|maintain|drive|coordinate)\b/i.test(
        s,
      ),
    ) ?? duties[0];
  const questions = job.skills
    .slice(0, 3)
    .map((s) => "Describe a time you used " + s + ". What did you decide and how did you measure the outcome?");
  if (focus) questions.push("How would you approach this part of the role? “" + focus + "”");
  if (job.level === "manager" || job.level === "staff") questions.push("How have you aligned a team when priorities conflicted?");
  questions.push("What would you want to learn in your first month as " + job.title + "?");
  return questions;
}

// Calendar import is local. Escape text and fold at UTF-8 boundaries. No attendee or automatic invitations.
export function calendar(meeting: Meeting, title: string) {
  const date = (ms: number) =>
    new Date(ms)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(".000Z", "Z")
      .replace(/\.\d{3}Z$/, "Z");
  const esc = (s: string) =>
    s
      .replace(/\\/g, "\\\\")
      .replace(/\r\n?|\n/g, "\\n")
      .replace(/[,;]/g, "\\$&");
  const start = Date.parse(meeting.starts);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Ascend//Interview//EN",
    "BEGIN:VEVENT",
    "UID:" + meeting.revision + "@ascendjobs.vercel.app",
    "DTSTAMP:" + date(Date.now()),
    "DTSTART:" + date(start),
    "DTEND:" + date(start + 1800000),
    "SUMMARY:" + esc("Interview · " + title),
    "DESCRIPTION:" + esc(modes[meeting.format] + " · " + meeting.instructions),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  const utf = new TextEncoder();
  return lines
    .map((line) => {
      let out = "",
        n = 0;
      for (const char of line) {
        const len = utf.encode(char).length;
        if (n + len > 75) {
          out += "\r\n ";
          n = 1;
        }
        out += char;
        n += len;
      }
      return out;
    })
    .join("\r\n");
}
