"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Bell, CalendarDays, ClipboardCheck, Plus, Trash2 } from "lucide-react";
import { changeUpdate, importNote, replyAssessment, setAssessment } from "@/app/app/workflow-actions";
import { analyzeUpdate, kinds, type Assessment, type Imported, type Update } from "@/lib/update-types";
import type { Application } from "@/lib/types";
import type { Activity } from "@/lib/activity-types";
import { source, type Plan } from "@/lib/workflow";

const when = (s: string) =>
  new Date(s).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });

function useChange() {
  const [error, fail] = useState(""),
    [busy, set] = useState(false);
  async function run(action: () => ReturnType<typeof importNote>) {
    if (busy) return;
    set(true);
    fail("");
    try {
      const result = await action();
      if (result.error) fail(result.error);
      else window.location.reload();
    } catch {
      fail("Could not confirm. Refresh before trying again.");
    } finally {
      set(false);
    }
  }
  return {
    run,
    busy,
    message: error && (
      <p role="alert" className="mt-2 text-sm text-trail">
        {error}
      </p>
    ),
  };
}
function Destination({ url }: { url: string }) {
  return (
    <a
      className="link inline-flex min-h-10 items-center gap-1 text-sm"
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
    >
      Open {new URL(url).hostname}
      <ArrowUpRight size={15} aria-hidden />
    </a>
  );
}
export function AssessmentPanel({ task, person }: { task?: Assessment | null; person?: string }) {
  const { run, busy, message } = useChange();
  const [title, setTitle] = useState(""),
    [link, setLink] = useState(""),
    [date, setDate] = useState("");
  if (!person && !task) return null;
  const status = task?.status;
  return (
    <div className="my-4 rounded-xl border border-line bg-paper p-4">
      {task ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-lg">
              <ClipboardCheck className="size-5 text-lake" aria-hidden />
              {task.title}
            </h3>
            <strong className="text-sm text-stone">
              {{ pending: "Assigned", done: "Reported complete", declined: "Declined" }[task.status]}
            </strong>
          </div>
          <p suppressHydrationWarning className="mt-1 text-sm text-stone">
            Due {when(task.due)}
          </p>
          <Destination url={task.link} />
          {person
            ? status === "pending" && (
                <div>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => {
                      if (confirm("Remove this assessment for both people?"))
                        void run(() => setAssessment(person, task.revision, null));
                    }}
                  >
                    Remove assessment
                  </button>
                </div>
              )
            : status === "pending" && (
                <>
                  <p className="mb-3 text-sm text-stone">
                    Complete the exercise on the employer’s site. Your response below goes to the hiring team.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(["done", "declined"] as const).map((s) => (
                      <button
                        key={s}
                        disabled={busy}
                        className={s === "done" ? "btn btn-main" : "btn"}
                        onClick={() => {
                          if (
                            confirm(
                              s === "done"
                                ? "Tell the team you completed the exercise?"
                                : "Tell the team you decline this assessment?",
                            )
                          )
                            void run(() => replyAssessment(task.revision, s));
                        }}
                      >
                        {s === "done" ? "Mark complete" : "Decline"}
                      </button>
                    ))}
                  </div>
                </>
              )}
        </>
      ) : (
        <details>
          <summary className="font-semibold text-lake">Assign an assessment</summary>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (person && confirm("Share this exercise and deadline with the applicant in Ascend?"))
                void run(() => setAssessment(person, null, { title, link, due: new Date(date).toISOString() }));
            }}
          >
            <label>
              Exercise title
              <input value={title} maxLength={130} required className="field" onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>
              Assessment link
              <input
                type="url"
                placeholder="https://"
                value={link}
                maxLength={2048}
                required
                className="field"
                onChange={(e) => setLink(e.target.value)}
              />
            </label>
            <label>
              Deadline in your local time
              <input type="datetime-local" required className="field" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <button className="btn btn-main" disabled={busy}>
              Share assessment
            </button>
          </form>
        </details>
      )}
      {message}
    </div>
  );
}

function AddUpdate({ apps }: { apps: Application[] }) {
  const { run, busy, message } = useChange();
  const [body, setBody] = useState(""),
    [job, setJob] = useState(""),
    [kind, setKind] = useState<Imported["kind"]>("reply"),
    [link, setLink] = useState(""),
    [time, setTime] = useState(""),
    [day, suggestDay] = useState("");
  function fill(text: string) {
    const parsed = analyzeUpdate(text);
    setBody(text);
    setKind(parsed.kind);
    setLink(parsed.link);
    suggestDay(parsed.day);
  }
  return (
    <details className="group">
      <summary className="btn list-none [&::-webkit-details-marker]:hidden">
        <Plus size={16} aria-hidden />
        Add employer update
      </summary>
      <form
        className="mt-4 grid gap-3 rounded-xl bg-snow p-4 text-base sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => importNote({ job, kind, body, link, due: time ? new Date(time).toISOString() : null }));
        }}
      >
        <p className="text-sm text-stone sm:col-span-2">
          Gmail is send-only. Paste the relevant lines here and check the details. Leave out sign-in codes and private access
          links. This note stays with you.
        </p>
        <label className="min-w-0 sm:col-span-2">
          Tracked role
          <select className="field" required value={job} onChange={(e) => setJob(e.target.value)}>
            <option value="">Select a job</option>
            {apps.map((a) => (
              <option key={a.job_id} value={a.job_id}>
                {a.title} · {a.company}
              </option>
            ))}
          </select>
        </label>
        <label className="sm:col-span-2">
          Employer message
          <textarea required maxLength={3000} className="field" rows={3} value={body} onChange={(e) => fill(e.target.value)} />
        </label>
        <label>
          Update type
          <select className="field" value={kind} onChange={(e) => setKind(e.target.value as Imported["kind"])}>
            {Object.entries(kinds).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date and time (local, optional)
          <input className="field" type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />
          {day && <span className="text-sm text-stone">Date in message · {day}. Confirm the time zone first.</span>}
        </label>
        <label className="sm:col-span-2">
          Link (optional)
          <input className="field" type="url" value={link} maxLength={2048} onChange={(e) => setLink(e.target.value)} />
        </label>
        <p className="text-sm text-stone">Imported updates do not confirm a submission or cancel an existing schedule.</p>
        <button className="btn btn-main" disabled={busy}>
          Save private update
        </button>
        {message}
      </form>
    </details>
  );
}
function Note({ u }: { u: Update }) {
  const { run, busy, message } = useChange();
  return (
    <details className="border-t border-line py-3">
      <summary className="text-sm font-semibold">
        {u.done ? "Done · " : ""}
        {kinds[u.kind]} · {u.company} · {u.title}
        {u.due && <span className="mt-1 block text-stone">{when(u.due)}</span>}
      </summary>
      <p className="my-2 whitespace-pre-line text-base">{u.body}</p>
      {u.link && <Destination url={u.link} />}
      <div className="flex flex-wrap gap-2">
        <button className="btn" disabled={busy} onClick={() => run(() => changeUpdate(u.id, u.done ? "reopen" : "done"))}>
          {u.done ? "Reopen" : "Mark done"}
        </button>
        <button
          className="btn btn-quiet"
          disabled={busy}
          onClick={() => {
            if (confirm("Delete this private update?")) void run(() => changeUpdate(u.id, "delete"));
          }}
        >
          <Trash2 size={16} aria-hidden />
          Delete
        </button>
        <Link className="btn btn-quiet" href={"?view=jobs&job=" + encodeURIComponent(u.job) + "&prep=1"}>
          Review role
        </Link>
      </div>
      {message}
    </details>
  );
}

export function Agenda({ apps, updates, data }: { apps: Application[]; updates: Update[]; data: Activity }) {
  const [now] = useState(() => Date.now());
  const pending = updates.filter((u) => !u.done);
  const events: { time: string; label: string; company: string; href: string }[] = [];
  for (const a of apps) {
    if (a.stage === "closed") continue;
    const href = "#work-" + encodeURIComponent(a.job_id);
    if (a.assessment?.status === "pending")
      events.push({
        time: a.assessment.due,
        label: "Assessment due",
        company: a.company,
        href: "#exercise-" + encodeURIComponent(a.job_id),
      });
    if (a.meeting && a.meeting.status !== "change" && Date.parse(a.meeting.starts) > now)
      events.push({
        time: a.meeting.starts,
        label: a.meeting.status === "accepted" ? "Confirmed call" : "Reply to invitation",
        company: a.company,
        href,
      });
  }
  for (const u of pending)
    if (u.due) events.push({ time: u.due, label: kinds[u.kind] + " · Imported", company: u.company, href: "#inbox" });
  for (const d of data.drafts)
    if (d.state === "scheduled" && d.due_at)
      events.push({
        time: d.due_at,
        label: "Application scheduled",
        company: apps.find((a) => a.job_id === d.job_id)?.company ?? source(d.job_id)[0],
        href: "?view=schedule&focus=" + d.revision,
      });
  events.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const receipts = data.receipts.filter((r) => r.channel !== "desktop").sort((a, b) => b.started_at.localeCompare(a.started_at));
  return (
    <div className="mb-6 grid min-w-0 gap-4 lg:grid-cols-2">
      <section className="desk-card">
        <h2 className="mb-3 flex items-center gap-2 text-xl">
          <CalendarDays className="size-5 text-lake" aria-hidden />
          Coming up
        </h2>
        {events.length ? (
          <ul className="divide-y divide-line">
            {events.slice(0, 4).map((e, i) => (
              <li key={i}>
                <a className="flex min-h-14 flex-wrap items-center justify-between gap-1 py-2 hover:underline" href={e.href}>
                  <span className="font-medium">
                    {e.company} · {e.label}
                  </span>
                  <span className="text-sm text-stone">
                    {Date.parse(e.time) < now ? "Past due · " : ""}
                    {when(e.time)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-base text-stone">Interviews, exercises and scheduled applications will appear here.</p>
        )}
        <div className="mt-4 border-t border-line pt-3">
          <Link className="inline-flex items-center gap-2 text-sm font-semibold text-lake" href="?view=schedule">
            Delivery history <ArrowUpRight className="size-4" aria-hidden />
          </Link>
          {receipts.slice(0, 2).map((r) => (
            <p key={r.job_id} className="mt-1 text-sm text-stone">
              {r.company} · {r.channel === "gmail" ? "Gmail" : "Ascend"} · {r.state === "sent" ? "Sent" : "Check delivery"} ·{" "}
              {when(r.started_at)}
            </p>
          ))}
        </div>
      </section>
      <section id="inbox" className="desk-card min-w-0">
        <h2 className="mb-2 flex items-center gap-2 text-xl">
          <Bell className="size-5 text-lake" aria-hidden />
          Employer updates <span className="text-sm text-stone">{pending.length} open</span>
        </h2>
        <p className="mb-3 text-sm text-stone">
          Track outside replies privately. Ascend invitations and assessments appear in your task list.
        </p>
        {apps.length ? (
          <AddUpdate apps={apps} />
        ) : (
          <Link className="link text-sm" href="?view=jobs">
            Save a role to track its replies
          </Link>
        )}
        {updates.length > 0 && (
          <div className="mt-3 max-h-80 overflow-y-auto">
            {updates.map((u) => (
              <Note key={u.id} u={u} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
export function PlanFields({ value, change }: { value: Plan; change: (p: Plan) => void }) {
  const zones = [
    ...new Set([value.zone, "UTC", Intl.DateTimeFormat().resolvedOptions().timeZone, ...Intl.supportedValuesOf("timeZone")]),
  ];
  return (
    <fieldset className="my-4 min-w-0 space-y-3 border-y border-line py-4">
      <legend className="font-semibold">Weekly schedule</legend>
      <label className="block">
        Time zone
        <select className="field" value={value.zone} onChange={(e) => change({ ...value, zone: e.target.value })}>
          {zones.map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-1">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name, i) => (
          <button
            className="chip min-h-11 px-2 text-sm"
            key={name}
            type="button"
            aria-pressed={value.days.includes(i + 1)}
            onClick={() =>
              change({
                ...value,
                days: value.days.includes(i + 1) ? value.days.filter((d) => d !== i + 1) : [...value.days, i + 1],
              })
            }
          >
            {name}
          </button>
        ))}
      </div>
      <label className="block">
        Match and apply at
        <input type="time" className="field" value={value.time} onChange={(e) => change({ ...value, time: e.target.value })} />
      </label>
      <label className="block">
        Default email time
        <input type="time" className="field" value={value.mail} onChange={(e) => change({ ...value, mail: e.target.value })} />
      </label>
      <p className="text-sm text-stone">
        Uses the latest daily board scan. One run per UTC day. Times are approximate. You approve and can change each email time.
      </p>
    </fieldset>
  );
}
