"use client";

import { Paperclip, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import type { Preview } from "@/lib/apply";
import type { JobDetail, Workspace } from "./api";

/** Applying to a job posted on Ascend. Shows everything the company will get, then sends it when the person says so. */
export function ApplyHere({ job, ws }: { job: JobDetail; ws: Workspace }) {
  const [form, setForm] = useState<Preview | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  const { actions } = ws;

  useEffect(() => {
    let current = true;
    actions.previewApplication(job.id).then((p) => {
      if (!current) return;
      if (!p) return setError("This job has closed.");
      setForm(p);
      setAnswers(Object.fromEntries(p.questions.map((q) => [q.label, q.answer])));
    }, () => current && setError("This could not be loaded. Check your connection and open the job again."));
    return () => { current = false; };
  }, [actions, job.id]);

  if (!form) return <p role={error ? "alert" : "status"} className="py-10 text-stone">{error || "Getting your details ready…"}</p>;
  if (form.sent) return <p className="py-10 text-lg">You have applied. {job.company}&rsquo;s answer shows up in <Link className="link" href="?view=applications">your applications</Link>.</p>;
  const s = form.shared;
  const rows: [string, string][] = [["Name", s.name], ["Email", s.email], ["Phone", s.phone], ["Place", [s.city, s.country].filter(Boolean).join(", ")], ["Now", [s.title, s.company && `at ${s.company}`].filter(Boolean).join(" ")], ["Experience", s.years && `${s.years} years`], ["Notice period", s.notice], ["Links", s.links.join("\n")], ["Skills", s.skills.join(", ")]];

  return (
    <form className="mt-8 max-w-[46rem]" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError("");
      const r = await actions.sendApplication(job.id, answers, message).catch(() => ({ error: "It was not sent. Check your connection and try again." }));
      setBusy(false);
      if (r.error) return setError(r.error);
      ws.sent(job);
      setForm({ ...form, sent: true });
    }}>
      <h3 className="text-xl">What {job.company} gets</h3>
      <p className="mt-1 text-stone">Nothing else leaves your profile. Pay you expect stays private. <Link className="link" href="?view=profile">Change your details</Link></p>
      <dl className="mt-3 border-y border-line">
        {rows.map(([name, value]) => (
          <div key={name} className="grid gap-x-4 border-b border-line py-2.5 last:border-0 sm:grid-cols-[9rem_1fr]"><dt className="text-stone">{name}</dt><dd className={`whitespace-pre-line [overflow-wrap:anywhere] ${value ? "" : "text-stone"}`}>{value || "Not in your profile"}</dd></div>
        ))}
        <div className="grid gap-x-4 py-2.5 sm:grid-cols-[9rem_1fr]"><dt className="text-stone">Resume</dt><dd className={s.resume ? "flex items-center gap-2" : "text-stone"}>{s.resume ? <><Paperclip className="size-4" aria-hidden />{s.resume}</> : "None. Upload a PDF of up to 2 MB in your profile to send it along."}</dd></div>
      </dl>

      {form.questions.map((q, i) => (
        <div key={q.key} className="mt-7">
          <label htmlFor={`${id}-${i}`} className="font-medium">{q.label}</label>
          <textarea id={`${id}-${i}`} rows={3} required={q.kind !== "personal"} maxLength={3000} className="field mt-1.5" value={answers[q.label] ?? ""} onChange={(e) => setAnswers({ ...answers, [q.label]: e.target.value })} />
          {q.kind === "personal" && <p className="mt-1 text-stone">This is personal. You can leave it empty.</p>}
        </div>
      ))}
      <div className="mt-7">
        <label htmlFor={`${id}-m`} className="font-medium">Anything to add? <span className="font-normal text-stone">Optional</span></label>
        <textarea id={`${id}-m`} rows={3} maxLength={2000} className="field mt-1.5" value={message} onChange={(e) => setMessage(e.target.value)} />
      </div>
      {error && <p role="alert" className="mt-4 text-trail">{error}</p>}
      <button className="btn btn-main mt-6" disabled={busy}><Send className="size-5" aria-hidden />{busy ? "Sending…" : `Send to ${job.company}`}</button>
      <p className="mt-2 text-stone">You can take it back at any time, and they lose access to it.</p>
    </form>
  );
}
