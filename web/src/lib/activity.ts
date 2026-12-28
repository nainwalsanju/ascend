import { source } from "./workflow";
import type { Activity, Outreach, Receipt } from "./activity-types";
import type { Draft } from "./draft-types";
import type { Application } from "./types";

export type Entry = {
  id: string;
  title: string;
  company: string;
  label: string;
  detail: string;
  state: Draft["state"];
  channel: "ascend" | "gmail" | "linkedin" | "desktop" | "outside";
  time: string | null;
  draft?: Draft;
  note?: Outreach;
  receipt?: Receipt;
};

const order = { review: 0, scheduled: 1, draft: 2, sent: 3 };

export function timeline(data: Activity, applications: Application[], messages: boolean) {
  const jobs = new Map(applications.map((a) => [a.job_id, a]));
  const entries: Entry[] = [];
  for (const d of data.drafts) {
    const job = jobs.get(d.job_id);
    if (!job) continue;
    const email = d.channel === "gmail" || (d.state === "draft" && (d.data.mail.to || d.data.mail.body));
    if (messages && !email && !d.data.message) continue;
    const answered = d.data.questions.filter((q) => q.answer.trim() && q.kind !== "file").length;
    entries.push({
      id: d.revision,
      title: job.title,
      company: job.company,
      label: email ? "Application email" : d.data.shared ? "Ascend application" : source(d.job_id)[0]+" form",
      detail: email
        ? d.data.mail.to || "Choose a recipient"
        : answered +
          (answered === 1 ? " answer filled · " : " answers filled · ") +
          (d.data.shared ? "Direct submission" : "Finish on employer site"),
      time: d.started_at ?? d.due_at,
      state: d.state,
      channel: email ? "gmail" : d.data.shared ? "ascend" : "outside",
      draft: d,
    });
  }
  for (const n of data.outreach) {
    entries.push({
      id: n.revision,
      company: n.company,
      title: n.title,
      label: n.channel === "gmail" ? "Gmail outreach" : "LinkedIn",
      detail: n.pause_reason ?? n.recipient,
      time: n.sent_at ?? n.attempted_at ?? n.due_at ?? n.updated_at,
      state: n.state,
      channel: n.channel,
      note: n,
    });
  }
  const tracked = new Set(data.drafts.map((d) => d.job_id));
  for (const r of data.receipts) {
    tracked.add(r.job_id);
    if (messages && r.channel !== "gmail" && !r.shared?.message) continue;
    entries.push({
      id: "receipt:" + r.job_id,
      company: r.company ?? "Desktop archive",
      title: r.title ?? "Earlier application",
      label: r.channel === "desktop" ? "Imported record" : r.channel === "gmail" ? "Application email" : "Ascend application",
      detail:
        r.mail?.to ||
        r.shared?.message ||
        (r.channel === "desktop" ? "Earlier attempt · Automatic submission blocked" : "Application recorded"),
      time: r.started_at,
      state: r.channel === "desktop" ? "sent" : r.state,
      channel: r.channel,
      receipt: r,
    });
  }
  if (!messages)
    for (const a of applications) {
      if (a.applied_at && !tracked.has(a.job_id)) {
        entries.push({
          id: "manual:" + a.job_id,
          company: a.company,
          title: a.title,
          label: source(a.job_id)[0]+" · Application tracker",
          detail: "Marked applied · Delivery unverified",
          time: a.applied_at,
          channel: "outside",
          state: "sent",
        });
      }
    }
  return entries.sort(
    (a, b) =>
      order[a.state] - order[b.state] ||
      (a.state === "scheduled" ? 1 : -1) * ((a.time ? Date.parse(a.time) : 0) - (b.time ? Date.parse(b.time) : 0)),
  );
}

export function runAfter(date: Date, search = false, alreadyRan=false) {
  const run = new Date(date);
  run.setUTCHours(search ? 3 : 1, search ? 0 : 30, 0, 0);
  if (alreadyRan || run < date) run.setUTCDate(run.getUTCDate() + 1);
  return run;
}
