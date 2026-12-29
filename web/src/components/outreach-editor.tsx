"use client";

import {localField} from "@/lib/update-types";
import { CalendarClock, ExternalLink, Mail, PenLine, UserRound } from "lucide-react";
import { useState } from "react";
import { linkedInProfile, type Activity, type Channel, type NoteAction, type Outreach } from "@/lib/activity-types";
import type { Workspace } from "./api";
import { CopyButton } from "./copy-button";

export type Commit = (action: NoteAction) => Promise<void>;

export function Composer({
  ws,
  data,
  initialJob,
  existing,
  commit,
  close,
  busy,
}: {
  ws: Workspace;
  data: Activity;
  initialJob: string;
  existing?: Outreach;
  commit: Commit;
  close: () => void;
  busy: boolean;
}) {
  const jobs = ws.applications.filter((a) => a.stage !== "closed");
  const [job, setJob] = useState(
    existing?.job_id ?? (jobs.some((j) => j.job_id === initialJob) ? initialJob : (jobs[0]?.job_id ?? "")),
  );
  const [channel, setChannel] = useState<Channel>(existing?.channel ?? "gmail");
  const [recipient, setRecipient] = useState(existing?.recipient ?? "");
  const [subject, setSubject] = useState(existing?.subject ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [due, setDue] = useState(()=>data.suggestedTime?localField(new Date(data.suggestedTime)):"");
  const item = jobs.find((a) => a.job_id === job);
  const email = channel === "gmail";
  const target = email ? recipient.trim() : linkedInProfile(recipient);
  const note = { job, channel, recipient, subject, body, revision: existing?.revision };
  const duplicate = !existing && data.outreach.some((n) => n.job_id === job && n.channel === channel);
  const ready = !!(item && target && body.trim() && (!email || subject.trim()) && !busy && !duplicate);
  function write() {
    if (!item) return;
    const skills = ws.me.skills.slice(0, 3).join(", ");
    const intro = item.applied_at ? "I applied for" : "I’m interested in";
    const name = [ws.me.facts.first_name, ws.me.facts.last_name].filter(Boolean).join(" ");
    if (email) setSubject(("About the " + item.title + " role").replace(/[\r\n]/g, " ").slice(0, 150));
    setBody(
      `Hello,\n\n${intro} the ${item.title} position at ${item.company}.${skills ? " My experience includes " + skills + "." : ""} Could you tell me what the team would like the person in this role to tackle first?\n\nThank you${name ? ",\n" + name : "."}`,
    );
  }
  function approve() {
    const date = new Date(due);
    if (!ready || !Number.isFinite(date.getTime())) return;
    if (
      email &&
      !window.confirm(
        `Send this message from ${data.mailbox?.address} to ${target} no earlier than ${date.toLocaleString()}?\n\n${subject}\n${body}`,
      )
    )
      return;
    void commit({ kind: "schedule", note, due: date.toISOString(), mailbox: data.mailbox?.version });
  }
  return (
    <section id="compose" className="rise my-5 rounded-2xl border border-line bg-snow p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl">{existing ? "Edit message" : "New message"}</h2>
        <button className="btn btn-quiet" onClick={close} disabled={busy}>
          Close
        </button>
      </div>
      <p className="mt-1 text-stone">Your job stays at its current stage. You can keep one message per job on each channel.</p>
      <div className="mt-4 flex gap-2">
        {(["gmail", "linkedin"] as const).map((c) => (
          <button
            key={c}
            className="chip min-h-11"
            aria-pressed={c === channel}
            disabled={!!existing || busy}
            onClick={() => {
              if (channel !== c) {
                setChannel(c);
                setRecipient("");
              }
            }}
          >
            {c === "gmail" ? <Mail className="size-4" aria-hidden /> : <UserRound className="size-4" aria-hidden />}
            {c === "gmail" ? "Gmail" : "LinkedIn"}
          </button>
        ))}
      </div>
      <fieldset className="mt-4 min-w-0 space-y-3" disabled={busy}>
        <label className="block font-medium">
          Job
          <select
            className="field mt-1 min-w-0"
            value={job}
            disabled={!!existing}
            onChange={(e) => {
              setJob(e.target.value);
              setSubject("");
              setBody("");
              setRecipient("");
            }}
          >
            {jobs.map((a) => (
              <option key={a.job_id} value={a.job_id}>
                {a.title} · {a.company}
              </option>
            ))}
          </select>
        </label>
        {duplicate && (
          <p role="status" className="text-trail">
            This job already has a {email ? "Gmail" : "LinkedIn"} message. Open it below.
          </p>
        )}
        <label className="block font-medium">
          {email ? "Recipient email" : "LinkedIn profile of recipient"}
          <input
            type={email ? "email" : "url"}
            className="field mt-1"
            autoComplete="off"
            maxLength={email ? 254 : 500}
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder={email ? "Recipient address" : "https://www.linkedin.com/in/…"}
          />
        </label>
        {!email && recipient && !target && (
          <p className="text-trail" role="status">
            Enter a LinkedIn profile link with /in/ and the person’s profile name.
          </p>
        )}
        {email && (
          <label className="block font-medium">
            Subject
            <input className="field mt-1" value={subject} maxLength={150} onChange={(e) => setSubject(e.target.value)} />
          </label>
        )}
        <button
          className="btn"
          disabled={!item || duplicate}
          onClick={() => {
            if (!(body || subject) || window.confirm("Replace this draft with a starter message?")) write();
          }}
        >
          <PenLine aria-hidden className="size-4" />
          Draft from profile
        </button>
        <label className="block font-medium">
          Message text
          <textarea className="field mt-1" rows={6} maxLength={6000} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
        <p className="text-base text-stone">
          {email
            ? data.mailbox
              ? "From " +
                data.mailbox.address +
                ". Plain text only. Delivery may be later. The job must still be open."
              : "Save a draft now. Connect Gmail before scheduling."
            : "Copy your message and send it yourself on LinkedIn. A reminder only appears in your schedule."}
        </p>
        {(!email || data.mailbox) && (
          <label className="block font-medium">
            <span className="flex items-center gap-2">
              <CalendarClock aria-hidden className="size-5" />
              {email ? "Send no earlier than" : "Remind me on"} · {Intl.DateTimeFormat().resolvedOptions().timeZone}
            </span>
            <input type="datetime-local" className="field mt-1 max-w-full" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-main" disabled={!ready} onClick={() => void commit({ kind: "save", note })}>
            Save message
          </button>
          {(!email || data.mailbox) && (
            <button className="btn" disabled={!ready || !due} onClick={approve}>
              {email ? "Approve and schedule" : "Set reminder"}
            </button>
          )}
          {!email && target && (
            <a className="btn" href={target} target="_blank" rel="noopener noreferrer">
              Open profile <ExternalLink className="size-4" aria-hidden />
            </a>
          )}
          {!!body && <CopyButton text={body} label="Copy message" />}
        </div>
      </fieldset>
    </section>
  );
}

export function NoteDetail({ note, edit, commit, busy }: { note: Outreach; edit: () => void; commit: Commit; busy: boolean }) {
  const { state, channel, recipient, body, subject, revision } = note;
  const profile = channel === "linkedin" ? linkedInProfile(recipient) : "";
  return (
    <div>
      {note.pause_reason && <p className="mb-3 text-trail">{note.pause_reason}</p>}
      <p className="text-stone">
        {note.sender && (
          <>
            From {note.sender}
            <br />
          </>
        )}
        To {recipient}
      </p>
      {subject && <p className="mt-3 font-semibold">{subject}</p>}
      <p className="mt-2 whitespace-pre-wrap">{body}</p>
      {note.attempted_at && <p className="mt-3 text-sm text-stone">Attempt started {new Date(note.attempted_at).toLocaleString()}</p>}
      {note.manual && <p className="mt-2 text-meadow">You marked this message as sent.</p>}
      {state === "review" && (
        <p className="mt-3 text-trail">
          Check Gmail Sent before confirming. Allow five minutes for processing. Ascend won’t retry automatically.
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {profile && state !== "sent" && (
          <>
            <CopyButton text={body} label="Copy message" />
            <a className="btn" href={profile} target="_blank" rel="noopener noreferrer">
              Open LinkedIn <ExternalLink aria-hidden className="size-4" />
            </a>
            <button
              className="btn btn-main"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Did you send this message on LinkedIn?")) void commit({ kind: "manual", revision });
              }}
            >
              Mark sent
            </button>
          </>
        )}
        {state === "scheduled" && (
          <button className="btn" disabled={busy} onClick={() => void commit({ kind: "cancel", revision })}>
            {profile ? "Cancel reminder" : "Cancel schedule"}
          </button>
        )}
        {state === "draft" && (
          <>
            <button className="btn" disabled={busy} onClick={edit}>
              Edit message
            </button>
            <button
              className="btn btn-quiet"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Discard this saved message?")) void commit({ kind: "discard", revision });
              }}
            >
              Discard
            </button>
          </>
        )}
        {state === "review" && (
          <>
            <button className="btn" disabled={busy} onClick={() => void commit({ kind: "confirmed", revision })}>
              I verified it was sent
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Are you sure nothing was sent?")) void commit({ kind: "unsent", revision });
              }}
            >
              I verified it was not sent
            </button>
          </>
        )}
      </div>
    </div>
  );
}
