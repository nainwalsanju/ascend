"use client";
import {localField} from "@/lib/update-types";
import { source } from "@/lib/workflow";

import { CalendarClock, ChevronDown, ClipboardCheck, Mail, Sparkles } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { changeDraft, connectGmail, disconnectGmail, loadDrafts, prepareDrafts } from "@/app/app/draft-actions";
import type { Decision, Draft, Inbox } from "@/lib/draft-types";
import type { Workspace } from "./api";
import { CopyButton } from "./copy-button";

export function Batch({ ws }: { ws: Workspace }) {
  const params = useSearchParams();
  const [inbox, setInbox] = useState<Inbox>();
  const [ids, setIds] = useState<string[]>(()=>params.get("job")?[params.get("job")!]:[]);
  const [ai, setAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(
    params.get("gmail") === "failed" ? "Gmail could not connect. Check permissions and try again." : "",
  );
  useEffect(() => {
    let active = true;
    loadDrafts().then(
      (x) => {
        if (active) setInbox(x);
      },
      () => {
        if (active) setNotice("Could not load drafts. Refresh this page.");
      },
    );
    return () => {
      active = false;
    };
  }, []);
  if (!inbox)
    return (
      <p role="status" className="my-6 text-stone">
        {notice || "Loading drafts…"}
      </p>
    );
  const saved = ws.applications.filter((a) => a.stage === "saved");
  const drafts = inbox.drafts.filter((d) => saved.some((a) => a.job_id === d.job_id));
  const open = saved.filter((a) => a.job_open && !a.applied_at && !drafts.some((d) => d.job_id === a.job_id));
  const selected = open.filter((a) => ids.includes(a.job_id)).map((a) => a.job_id);
  async function run() {
    setBusy(true);
    setNotice("Reading forms and checking saved answers…");
    try {
      const r = await prepareDrafts(selected, ai);
      if (r.inbox) {
        setInbox(r.inbox);
        setIds([]);
      }
      setNotice(r.notice || "Drafts saved. Review each one before sending.");
    } catch {
      setNotice("Could not finish preparation. Refresh to check your drafts.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-6 mb-9" aria-labelledby="prepare-heading">
      <div className="rounded-xl border border-line bg-snow p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="prepare-heading" className="flex items-center gap-2 text-2xl">
            <ClipboardCheck aria-hidden className="size-6 text-lake" />
            Prepare applications
          </h2>
          <Link className="link text-base" href="?view=profile#answers">
            {ws.saved.length} saved answers
          </Link>
        </div>
        {open.length ? (
          <>
            <p className="mt-2 text-stone">Pick up to ten saved jobs. Review the answers before anything goes out.</p>
            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                className="btn"
                disabled={busy}
                onClick={() => setIds(selected.length ? [] : open.slice(0, 10).map((a) => a.job_id))}
              >
                {selected.length ? "Clear selection" : "Select first " + Math.min(10, open.length)}
              </button>
              <span className="font-medium tabular-nums">{selected.length} / 10 selected</span>
            </div>
            <div className="my-3 max-h-64 divide-y divide-line overflow-y-auto rounded-lg border border-line bg-paper">
              {open.map((a) => (
                <label key={a.job_id} className="flex items-center gap-3 px-3 py-3 has-checked:bg-lake-soft">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-lake"
                    checked={selected.includes(a.job_id)}
                    disabled={busy || (selected.length >= 10 && !selected.includes(a.job_id))}
                    onChange={(e) => setIds(e.target.checked ? [...selected, a.job_id] : selected.filter((x) => x !== a.job_id))}
                  />
                  <span>
                    <strong className="font-medium">{a.title}</strong> <span className="text-stone">at {a.company} · {source(a.job_id)[0]}</span>
                  </span>
                </label>
              ))}
            </div>
            <label className="mt-4 flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 size-5 shrink-0 accent-lake"
                checked={ai}
                disabled={busy}
                onChange={(e) => setAi(e.target.checked)}
              />
              <span>
                <span className="flex items-center gap-1.5 font-medium">
                  <Sparkles className="size-4" aria-hidden />
                  Draft remaining skills and motivation answers with AI
                </span>
                <span className="mt-1 block max-w-prose text-sm text-stone">
                  Shares recognized skills, years of experience, question types and supported skill choices with the AI provider.
                  Personal and legal questions stay with you.
                </span>
              </span>
            </label>
            <button className="btn btn-main mt-5" onClick={run} disabled={busy || !selected.length}>
              {busy
                ? "Preparing…"
                : selected.length
                  ? "Prepare " + selected.length + (selected.length === 1 ? " job" : " jobs")
                  : "Prepare drafts"}
            </button>
          </>
        ) : (
          <p className="mt-2 text-stone">
            <Link href="?view=jobs" className="link">
              Save more jobs
            </Link>{" "}
            to prepare up to ten at a time.
          </p>
        )}
        <div id="mailbox" className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <p className="flex min-w-0 items-center gap-2 text-base [overflow-wrap:anywhere]">
            <Mail aria-hidden className="size-5 shrink-0 text-stone" />
            {inbox.mailbox?.address ?? (inbox.configured ? "Send approved emails with Gmail" : "Gmail sending awaits setup")}
          </p>
          {inbox.mailbox ? (
            <button
              className="btn"
              onClick={() => {
                if (window.confirm("Disconnect Gmail and cancel pending emails?"))
                  void ws.attempt(async () => setInbox(await disconnectGmail()), "Gmail disconnected.");
              }}
            >
              Disconnect
            </button>
          ) : (
            inbox.configured && (
              <form action={connectGmail}>
                <button className="btn">Connect Gmail</button>
              </form>
            )
          )}
        </div>
        <p className="mt-1 text-sm text-stone" role="status">
          {notice}
        </p>
      </div>
      {!!drafts.length && (
        <h2 className="mt-8 mb-3 text-xl">
          Drafts and schedules <span className="text-stone">{drafts.length}</span>
        </h2>
      )}
      {[...drafts].sort((a,b)=>Number(b.job_id===params.get("job"))-Number(a.job_id===params.get("job"))).map((d) => (
        <Editor key={d.revision} expanded={params.get("job")===d.job_id} draft={d} ws={ws} mailbox={inbox.mailbox} suggestedTime={inbox.suggestedTime} update={setInbox} />
      ))}
    </section>
  );
}

const origins = { saved: "Saved", you: "Profile", ai: "AI draft", edited: "Edited", resume: "Resume", none: "Needs you" };
export function Editor({
  draft,
  ws,
  mailbox,
  suggestedTime,
  update,
  expanded,
}: {
  draft: Draft;
  ws: Workspace;
  mailbox: Inbox["mailbox"];
  suggestedTime?:string;
  update: (inbox: Inbox) => void;
  expanded?: boolean;
}) {
  const { data, state } = draft;
  const job = ws.applications.find((a) => a.job_id === draft.job_id)!;
  const [answers, setAnswers] = useState(data.questions.map((q) => q.answer));
  const [mail, setMail] = useState(data.mail);
  const [message, setMessage] = useState(data.message);
  const [due, setDue] = useState(()=>suggestedTime?localField(new Date(suggestedTime)):"");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scheduled = state === "scheduled";
  const locked = state !== "draft" || busy;
  const remaining = data.questions.filter((q, i) => q.required && !answers[i].trim() && q.kind !== "personal").length;
  const status = scheduled
    ? (draft.channel === "gmail" ? "Email" : "Application") + " scheduled"
    : state === "review"
      ? "Check delivery"
      : remaining
        ? remaining + " required"
        : "Ready to review";

  async function act(decision: Decision) {
    setBusy(true);
    setError("");
    try {
      const r = await changeDraft(draft.revision, { answers, mail, message }, decision);
      if (r.inbox) {
        update(r.inbox);
        if (decision.kind === "confirmed" || decision.kind === "external") {
          window.location.reload();
          return;
        }
        ws.say(
          r.backup?"Saved for the daily backup. The timed worker is unavailable. Delivery may be later.":decision.kind === "unsent"
            ? "Returned to drafts."
            : decision.kind === "save"
              ? "Draft saved."
              : decision.kind === "cancel"
                ? "Schedule cancelled."
                : decision.kind === "discard"
                  ? "Draft discarded."
                  : "Scheduled no earlier than your chosen time.",
        );
      } else setError(r.error ?? "Refresh and check your draft.");
    } catch {
      setError("Could not confirm the change. Refresh to check the schedule.");
    } finally {
      setBusy(false);
    }
  }
  function schedule(kind: "ascend" | "gmail") {
    const date = new Date(due);
    if (!due || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) return setError("Choose a future time.");
    const recipient = kind === "gmail" ? mail.to : job.company;
    if (
      window.confirm(
        "Approve this " +
          (kind === "gmail" ? "email" : "application") +
          " to " +
          recipient +
          " for a daily run after " +
          date.toLocaleString() +
          "?",
      )
    )
      void act({ kind, due: date.toISOString(), mailbox: mailbox?.version });
  }
  return (
    <details
      open={expanded}
      className="group mb-3 rounded-xl border border-line"
      data-ascend-form={!data.shared && state === "draft" && data.url ? data.url : undefined}
      data-ascend-title={job.title + " · " + job.company}
    >
      <summary className="flex flex-wrap items-center gap-2 p-4">
        <ChevronDown aria-hidden className="size-5 text-stone group-open:rotate-180" />
        <span className="min-w-0 flex-1 basis-48">
          <strong className="block font-semibold">{job.title}</strong><span className="block text-sm text-lake">{source(job.job_id).join(" · ")}</span>
          {job.company}
        </span>
        <span className={remaining || state === "review" ? "text-trail" : "text-meadow"}>{status}</span>
      </summary>
      <div className="border-t border-line p-4">
        {state === "review" && (
          <div className="mb-4">
            <p className="text-trail">
              Check your sent mail or applications. Ascend will not retry. Allow five minutes for delivery before confirming.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn" disabled={busy} onClick={() => act({ kind: "confirmed" })}>
                I verified it was sent
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Have you checked that nothing was sent? A new submission could create a duplicate."))
                    void act({ kind: "unsent" });
                }}
              >
                I verified it was not sent
              </button>
            </div>
          </div>
        )}
        {scheduled && (
          <p className="mb-4 font-medium">
            Eligible after {new Date(draft.due_at!).toLocaleString()}. The daily backup can pick up missed deliveries.{" "}
            <button className="btn" disabled={busy} onClick={() => act({ kind: "cancel" })}>
              Cancel schedule
            </button>
          </p>
        )}
        {!data.complete && <p className="mb-4 text-stone">This employer may ask more questions on its site.</p>}
        {data.shared && (
          <section className="mb-4 rounded-lg bg-snow p-3 [overflow-wrap:anywhere]">
            <h3 className="text-lg">What {job.company} receives</h3>
            <p className="mt-2">
              {[
                data.shared.name,
                data.shared.email,
                data.shared.phone,
                data.shared.city,
                data.shared.country,
                data.shared.title,
                data.shared.company,
                ...data.shared.links,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p>{data.shared.skills.join(", ")}</p>
            <p>
              Experience {data.shared.years || "—"} · Notice {data.shared.notice || "—"} · Resume {data.shared.resume || "None"}
            </p>
          </section>
        )}
        {data.questions.map((q, i) => (
          <div key={i} className="mb-5">
            <label className="block [overflow-wrap:anywhere]">
              <span className="font-medium">
                {q.label}
                {q.required ? "" : " (optional)"}
              </span>
              <span className="ml-2 text-sm text-stone">{answers[i] === q.answer ? origins[q.from] : "Edited"}</span>
              {q.kind === "personal" ? (
                <span className="block text-stone">{data.shared ? "Left blank for privacy." : "Answer on the employer’s form."}</span>
              ) : q.kind === "file" ? (
                <span className="block text-stone">{q.answer || "Attach on the employer’s site."}</span>
              ) : q.options.length ? (
                <select
                  data-ascend-key={q.key}
                  data-ascend-label={q.label}
                  disabled={locked}
                  className="field mt-2"
                  value={answers[i]}
                  onChange={(e) => setAnswers(answers.map((x, n) => (n === i ? e.target.value : x)))}
                >
                  <option value="">Choose an answer</option>
                  {q.options.map((x, n) => (
                    <option key={n}>{x}</option>
                  ))}
                </select>
              ) : (
                <textarea
                  data-ascend-key={q.key}
                  data-ascend-label={q.label}
                  className="field mt-2"
                  rows={q.kind === "long" ? 3 : 1}
                  disabled={locked}
                  maxLength={3000}
                  value={answers[i]}
                  onChange={(e) => setAnswers(answers.map((x, n) => (n === i ? e.target.value : x)))}
                />
              )}
            </label>
            {!!answers[i].trim() && q.kind !== "file" && q.kind !== "personal" && (
              <div className="flex flex-wrap justify-end gap-2">
                <CopyButton text={answers[i]} label={"Copy " + q.label} />
                {!locked && (
                  <button
                    className="btn btn-quiet"
                    onClick={async () => {
                      const answer = answers[i].trim();
                      await ws.attempt(async () => {
                        const qkey = await ws.actions.saveAnswer(job.job_id, q.label, answer);
                        ws.setSaved([{ qkey, question: q.label, answer }, ...ws.saved.filter((s) => s.qkey !== qkey)]);
                      }, "Answer saved for matching forms.");
                    }}
                  >
                    Save for reuse
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
        {data.shared ? (
          <label>
            Message to the company
            <textarea
              className="field mt-1"
              rows={3}
              disabled={locked}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={2000}
            />
          </label>
        ) : (
          data.url && (
            <div className="space-y-3">
              <a className="btn" href={data.url} target="_blank" rel="noopener noreferrer">
                Open employer form
              </a>
              {!locked && (
                <button
                  className="btn btn-quiet whitespace-normal"
                  onClick={() => {
                    if (window.confirm("Already submitted on the employer’s site? This only updates your tracker."))
                      void act({ kind: "external" });
                  }}
                >
                  I submitted on the employer site
                </button>
              )}
              {!locked && (
                <p className="text-base text-stone">
                  On desktop, open the{" "}
                  <a
                    className="link"
                    target="_blank"
                    rel="noopener noreferrer"
                    href="https://github.com/nainwalsanju/ascend/tree/main/web/form-helper"
                  >
                    optional Chrome helper
                  </a>{" "}
                  with just this draft expanded. Choose answers, open the job form and click the helper again to fill empty fields.
                  Review and submit on the employer’s site.
                </p>
              )}
            </div>
          )
        )}
        {(state === "draft" || draft.channel === "gmail") && (
          <details className="my-5" open={draft.channel === "gmail" || (expanded && !!mail.to)}>
            <summary className="font-semibold">Application email</summary>
            {!!(state === "draft" ? mailbox?.address : data.sender) && (
              <p>From {state === "draft" ? mailbox?.address : data.sender}</p>
            )}
            {!mailbox && state === "draft" && (
              <p className="mt-2 text-lake">You can save this draft now. Connect Gmail to schedule it.</p>
            )}
            <p className="my-2 text-stone">
              Only this email will go to the address you enter. No attachments or form answers are added. Use this when the employer
              accepts applications by email.
            </p>
            <label>
              Recipient
              <input
                type="email"
                className="field mb-2"
                disabled={locked}
                value={mail.to}
                onChange={(e) => setMail({ ...mail, to: e.target.value })}
              />
            </label>
            <label>
              Subject
              <input
                className="field mb-2"
                disabled={locked}
                value={mail.subject}
                maxLength={150}
                onChange={(e) => setMail({ ...mail, subject: e.target.value })}
              />
            </label>
            <label>
              Email body
              <textarea
                className="field"
                rows={6}
                disabled={locked}
                value={mail.body}
                maxLength={6000}
                onChange={(e) => setMail({ ...mail, body: e.target.value })}
              />
            </label>
          </details>
        )}
        {state === "draft" && (data.shared || mailbox) && (
          <div className="mt-4 rounded-lg bg-snow p-4">
            <label className="font-semibold">
              <span className="flex items-center gap-2">
                <CalendarClock className="size-5" aria-hidden />
                Send no earlier than
              </span>
              <input
                className="field mt-2 max-w-full"
                type="datetime-local"
                disabled={locked}
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </label>
            <p className="my-2 text-sm text-stone">
              Your local time ({Intl.DateTimeFormat().resolvedOptions().timeZone}). Delivery can be later if the worker is busy.
              Delivery can be the following day.
            </p>
            <div className="flex flex-wrap gap-2">
              {data.shared && (
                <button className="btn btn-main" disabled={locked || !!remaining || !due} onClick={() => schedule("ascend")}>
                  Schedule application
                </button>
              )}
              {mailbox && (
                <button className="btn" disabled={locked || !mail.to || !mail.body || !due} onClick={() => schedule("gmail")}>
                  Schedule email
                </button>
              )}
            </div>
          </div>
        )}
        {error && (
          <p className="mt-3 text-trail" role="alert">
            {error}
          </p>
        )}
        {state === "draft" && (
          <div className="mt-5 flex flex-wrap gap-2">
            {state === "draft" && (
              <button className="btn btn-main" disabled={busy} onClick={() => act({ kind: "save" })}>
                Save draft
              </button>
            )}
            <button
              className="btn btn-quiet"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Discard this draft and its edits?")) void act({ kind: "discard" });
              }}
            >
              Discard draft
            </button>
          </div>
        )}
      </div>
    </details>
  );
}
