"use client";

import { CircleAlert, ExternalLink, Paperclip, Send } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { asWho, jobUrl, read, type FormAnswers, type JobDetail, type Question, type Workspace } from "./api";
import { CopyButton } from "./copy-button";

/** The employer's own questions with the person's answers beside them. Ascend never sends anything: the person does. */
export function Apply({ job, ws }: { job: JobDetail; ws: Workspace }) {
  const [form, setForm] = useState<FormAnswers | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const who = asWho(ws).toString();

  useEffect(() => {
    const abort = new AbortController();
    read<FormAnswers>(`${jobUrl(job.id, "/form")}?${who}`, abort.signal).then(
      (f) => { setForm(f); setError(""); },
      (err) => { if (!abort.signal.aborted) setError(err.message); },
    );
    return () => abort.abort();
  }, [job.id, who, round]);

  const openForm = (
    <a className="btn btn-main" href={job.apply_url} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-5" aria-hidden />Open the form</a>
  );
  if (error) return <div role="alert" className="py-8"><p>{error}</p><div className="mt-4 flex flex-wrap gap-2.5">{openForm}<button className="btn" onClick={() => { setError(""); setRound(round + 1); }}>Try again</button></div></div>;
  if (!form) return <p role="status" className="py-10 text-stone">Reading {job.company}&rsquo;s form…</p>;
  if (!form.open) return <p className="py-10">{job.company} has closed this form, so it no longer takes applications.</p>;

  const save = async (q: Question, answer: string) => {
    let qkey = "";
    const ok = await ws.attempt(async () => { qkey = await ws.actions.saveAnswer(job.id, q.label, answer); }, "Saved. Ascend will use this answer again.");
    if (!ok) return;
    setForm((f) => f && { ...f, questions: f.questions.map((x) => (x.key === q.key ? { ...x, answer, from: "saved" } : x)) });
    ws.setSaved([{ qkey, question: q.label, answer }, ...ws.saved.filter((s) => s.qkey !== qkey)]);
  };

  // the demo has no account to save to, so its answers are laid over the form here
  const kept = new Map(ws.demo ? ws.saved.map((s) => [s.question, s.answer]) : []);
  const questions: Question[] = form.questions.map((q) => (kept.has(q.label) && q.kind !== "personal" ? { ...q, answer: kept.get(q.label)!, from: "saved" } : q));
  const own = questions.filter((q) => q.kind !== "personal");
  const open = own.filter((q) => q.from === "none" && q.required);
  const optional = own.filter((q) => q.from === "none" && !q.required);
  const ready = own.filter((q) => q.from !== "none");
  const personal = questions.filter((q) => q.kind === "personal");

  return (
    <div className="mt-8 max-w-[46rem]">
      <p className="text-lg">
        {ready.length} {ready.length === 1 ? "answer is" : "answers are"} ready{open.length > 0 ? `, ${open.length} still ${open.length === 1 ? "needs" : "need"} you` : ""}. Copy them into {job.company}&rsquo;s form, check them, and send it yourself.
      </p>
      {!form.complete && <p className="mt-3 text-stone">This company&rsquo;s own extra questions are not public, so you may see a few more on the form.</p>}

      {open.length > 0 && (
        <Group title="Needs you" hint="Answer once. Ascend fills it in next time the same question comes up.">
          {open.map((q) => <Ask key={q.key} q={q} onSave={save} />)}
        </Group>
      )}
      <Group title="Ready to copy">
        {ready.map((q) => <Ready key={q.key} q={q} onSave={save} />)}
        {ready.length === 0 && <li className="py-4 text-stone">Fill in “About you” in your profile and most of these answers appear here.</li>}
      </Group>
      {optional.length > 0 && (
        <details className="mt-10">
          <summary className="text-xl font-head font-semibold">{optional.length} optional {optional.length === 1 ? "question" : "questions"}</summary>
          <ul className="mt-2 divide-y divide-line border-y border-line">{optional.map((q) => <Ask key={q.key} q={q} onSave={save} />)}</ul>
        </details>
      )}
      {personal.length > 0 && (
        <Group title="Answer these on the form" hint="They are personal, so Ascend does not fill in or keep them.">
          {personal.map((q) => <li key={q.key} className="py-3">{q.label}{!q.required && <span className="text-stone"> (optional)</span>}</li>)}
        </Group>
      )}
      <div className="sticky bottom-[3.7rem] mt-10 flex gap-2.5 [&>*]:flex-1 sm:[&>*]:flex-none border-t border-line bg-paper py-4 md:bottom-0">
        {openForm}
        <button className="btn" disabled={ws.stages[job.id] === "applied"} onClick={() => ws.move(job, "applied", `${job.company} is in your applications.`)}><Send className="size-5" aria-hidden />{ws.stages[job.id] === "applied" ? "Marked as sent" : "I sent it"}</button>
      </div>
    </div>
  );
}

const Group = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <section className="mt-10">
    <h3 className="text-xl">{title}</h3>
    {hint && <p className="mt-1 text-stone">{hint}</p>}
    <ul className="mt-2 divide-y divide-line border-y border-line">{children}</ul>
  </section>
);

type Save = (q: Question, answer: string) => Promise<void>;

function Ready({ q, onSave }: { q: Question; onSave: Save }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <Ask q={q} onSave={async (x, a) => { await onSave(x, a); setEditing(false); }} />;
  if (q.kind === "file") return <li className="flex items-center gap-3 py-3.5"><Paperclip className="size-5 shrink-0 text-stone" aria-hidden /><span>{q.label}: attach <strong className="font-semibold">{q.answer}</strong></span></li>;
  return (
    <li className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-stone">{q.label}</p>
        <p className="font-medium [overflow-wrap:anywhere]">{q.answer}</p>
      </div>
      <button className="btn btn-quiet" onClick={() => setEditing(true)} aria-label={`Change the answer to ${q.label}`}>Change</button>
      <CopyButton text={q.answer} label={`Copy the answer to ${q.label}`} />
    </li>
  );
}

function Ask({ q, onSave }: { q: Question; onSave: Save }) {
  const [value, setValue] = useState(q.answer);
  const [busy, setBusy] = useState(false);
  const id = useId();
  if (q.kind === "file") return <li className="flex items-center gap-3 py-3.5"><Paperclip className="size-5 shrink-0 text-stone" aria-hidden />{q.label}: attach this on the form</li>;
  return (
    <li className="py-4">
      <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave(q, value.trim()); setBusy(false); }}>
        <label htmlFor={id} className="flex gap-2 font-medium">{q.required && q.from === "none" && <CircleAlert className="mt-0.5 size-5 shrink-0 text-trail" aria-hidden />}{q.label}</label>
        <div className="mt-2 flex flex-wrap items-end gap-2.5">
          {q.options.length > 0 ? (
            <select id={id} className="field flex-1" value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">Choose one</option>
              {q.options.map((o) => <option key={o}>{o}</option>)}
            </select>
          ) : q.kind === "long" ? (
            <textarea id={id} rows={4} className="field flex-1 basis-full" maxLength={5000} value={value} onChange={(e) => setValue(e.target.value)} />
          ) : (
            <input id={id} className="field flex-1" maxLength={5000} value={value} onChange={(e) => setValue(e.target.value)} />
          )}
          <button className="btn" disabled={busy || !value.trim() || value.trim() === q.answer}>Save answer</button>
        </div>
      </form>
    </li>
  );
}
