"use client";

import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  ExternalLink,
  FileText,
  Mail,
  PenLine,
  RefreshCw,
  Search,
  Send,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { connectGmail, loadActivity, updateOutreach } from "@/app/app/draft-actions";
import { runAfter, timeline, type Entry } from "@/lib/activity";
import { linkedInProfile, type Activity, type Outreach } from "@/lib/activity-types";
import type { Workspace } from "./api";
import { Editor } from "./batch";
import { Composer, NoteDetail, type Commit } from "./outreach-editor";

const channels = { gmail: Mail, linkedin: UserRound, ascend: Send, outside: ExternalLink, desktop: FileText };
const states = { scheduled: "Scheduled", draft: "Drafts", review: "Check delivery", sent: "History" };
const badge = {
  scheduled: "bg-lake-soft text-lake-deep",
  draft: "bg-snow text-stone",
  review: "bg-trail-soft text-trail",
  sent: "bg-meadow-soft text-meadow",
};
const when = (d: Date) =>
  d.toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const dayKey = (time: string) => new Date(time).toDateString();

export function ActivityBoard({ ws, messages }: { ws: Workspace; messages: boolean }) {
  const params = useSearchParams();
  const [data, setData] = useState<Activity>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [compose, setCompose] = useState<Outreach | "new" | null>(messages && params.get("job") ? "new" : null);
  const [status, setStatus] = useState<Entry["state"] | "all">("all");
  const [day, setDay] = useState("");
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState("");
  const [now, setNow] = useState<Date>();
  useEffect(() => {
    let live = true;
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, 60000);
    loadActivity().then(
      (x) => {
        if (live) {
          setData(x);
          tick();
        }
      },
      () => {
        if (live) setError("Couldn’t load your activity. Please refresh.");
      },
    );
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [refresh]);
  function reload() {
    setData(undefined);
    setError("");
    setRefresh((v) => v + 1);
  }
  function clear() {
    setDay("");
    setSearch("");
    setChannel("");
    setStatus("all");
  }
  function open(note: Outreach | "new") {
    setError("");
    setCompose(note);
    requestAnimationFrame(() => document.getElementById("compose")?.scrollIntoView({ block: "start" }));
  }
  const commit: Commit = async (action) => {
    setBusy(true);
    setError("");
    try {
      const response = await updateOutreach(action);
      if (response.data) {
        setData(response.data);
        setCompose(null);
        clear();
        ws.say(
          response.backup?"Saved for the daily backup. The timed worker is unavailable. Delivery may be later.":action.kind === "schedule"
            ? action.note.channel === "gmail"
              ? "Email scheduled."
              : "LinkedIn reminder set."
            : action.kind === "save"
              ? "Message saved."
              : action.kind === "cancel"
                ? "Returned to drafts."
                : "Activity updated.",
        );
      } else setError(response.error ?? "Refresh to check your message.");
    } catch {
      setError("Couldn’t confirm this change. Refresh before trying again.");
    } finally {
      setBusy(false);
    }
  };
  const canWrite = ws.applications.some((a) => a.stage !== "closed");
  const profile = linkedInProfile(ws.me.facts.linkedin ?? "");
  const items = data ? timeline(data, ws.applications, messages) : [];
  const scheduled = items.filter((i) => i.state === "scheduled");
  const term = search.trim().toLowerCase();
  const focus=params.get("focus");
  const rows = [...items].sort((a,b)=> Number(b.id===focus)-Number(a.id===focus)).filter(
    (i) =>
      (status === "all" || i.state === status) &&
      (!day || (i.state === "scheduled" && i.time && dayKey(i.time) === day)) &&
      (!channel || i.channel === channel) &&
      [i.label, i.company, i.title, i.detail, i.note?.subject, i.receipt?.mail?.subject].some((t) => t?.toLowerCase().includes(term)),
  );
  return (
    <div className="mx-auto max-w-6xl px-4 pt-5 pb-14 [overflow-wrap:anywhere] sm:px-6 lg:px-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-4xl">{messages ? "Messages" : "Your schedule"}</h1>
          <a href={messages?"?view=tasks#inbox":"?view=tasks"} className="link mt-1 inline-block text-base">{messages?"Track an employer reply":"Upcoming interviews and assessments"}</a></div>
        <div className="flex flex-wrap gap-2">
          <button aria-label="Refresh activity" className="btn btn-icon" disabled={busy || (!data && !error)} onClick={reload}>
            <RefreshCw aria-hidden className="size-4" />
          </button>
          {messages && canWrite ? (
            <button className="btn btn-main" disabled={busy || !data} onClick={() => open("new")}>
              <PenLine className="size-4" aria-hidden />
              New message
            </button>
          ) : (
            <Link className="btn btn-main" href="?view=applications">
              <FileText aria-hidden className="size-4" />
              Prepare jobs
            </Link>
          )}
        </div>
      </header>
      {!data && !error && (
        <p className="my-8 text-stone" role="status">
          Loading your activity…
        </p>
      )}
      {error && (
        <p className="sticky top-2 z-10 my-3 rounded-xl bg-trail-soft p-4 text-trail" role="alert">
          {error}
        </p>
      )}
      {data && now && (
        <>
          {messages ? (
            <div className="mt-5 grid gap-3 lg:grid-cols-2">
              <section className="rounded-2xl border border-line p-4">
                <h2 className="flex items-center gap-2 text-xl">
                  <Mail aria-hidden className="size-5 text-lake" />
                  Gmail
                </h2>
                <p className="mt-1 text-base text-stone">
                  {data.mailbox ? "Connected · " + data.mailbox.address : "Connect a sender to schedule email."} Ascend can’t read
                  replies.
                </p>
                {data.mailbox ? (
                  <Link className="link mt-2 inline-block" href="?view=applications">
                    Manage Gmail
                  </Link>
                ) : data.configured ? (
                  <form action={connectGmail}>
                    <button className="btn mt-3">Connect Gmail</button>
                  </form>
                ) : (
                  <p>Gmail setup is pending.</p>
                )}
              </section>
              <section className="rounded-2xl border border-line p-4">
                <h2 className="flex items-center gap-2 text-xl">
                  <UserRound aria-hidden className="size-5 text-lake" />
                  LinkedIn
                </h2>
                <p className="mt-1 text-base text-stone">Draft and set a reminder here. You send on LinkedIn and mark it sent.</p>
                {profile ? (
                  <a className="link mt-2 inline-block" href={profile} target="_blank" rel="noopener noreferrer">
                    View your profile
                  </a>
                ) : (
                  <Link className="link mt-2 inline-block" href="?view=profile#about">
                    Add your LinkedIn profile
                  </Link>
                )}
              </section>
            </div>
          ) : (
            <section className="relative mt-5 overflow-hidden rounded-2xl bg-lake-soft p-5 text-lake-deep">
              <svg
                viewBox="0 0 330 140"
                preserveAspectRatio="xMaxYMax meet"
                className="pointer-events-none absolute right-0 bottom-0 h-full max-w-[45%] opacity-20 sm:opacity-50"
                aria-hidden
              >
                <path d="M0 140 122 40 178 96 249 16 330 105V140Z" fill="currentColor" opacity=".16" />
                <path
                  d="m0 140 122-100 56 56 71-80 81 89M98 60l24 3 7-10 16 10M219 50l19-4 11 8 9-15 20 9"
                  stroke="currentColor"
                  strokeWidth="2"
                  fill="none"
                />
                <path d="M58 140Q210 114 136 98T248 19" stroke="currentColor" strokeWidth="2.5" strokeDasharray="5 5" fill="none" />
                <circle cx="249" cy="16" r="6" fill="currentColor" />
              </svg>
              <h2 className="relative flex items-center gap-2 text-lg">
                <Clock className="size-5" aria-hidden />
                Next daily check
              </h2>
              <p className="relative mt-1 font-head text-2xl font-semibold">{when(runAfter(now))}</p>
              <p className="relative mt-1 max-w-lg text-base">
                {Intl.DateTimeFormat().resolvedOptions().timeZone} · Daily backup for missed deliveries. Approved sends are queued for your chosen time. LinkedIn reminders stay here.
              </p>
            </section>
          )}
          {compose && canWrite && (
            <Composer
              key={compose === "new" ? "new" : compose.revision}
              ws={ws}
              data={data}
              initialJob={params.get("job") ?? ""}
              existing={compose === "new" ? undefined : compose}
              commit={commit}
              close={() => {
                setCompose(null);
                setError("");
              }}
              busy={busy}
            />
          )}
          <div className="my-5 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Filter by status">
            {(Object.keys(states) as Entry["state"][]).map((s) => {
              const Icon = { draft: FileText, scheduled: CalendarDays, review: AlertCircle, sent: Check }[s];
              return (
                <button
                  key={s}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3 text-left hover:border-lake aria-pressed:border-lake aria-pressed:bg-lake-soft"
                  aria-pressed={status === s}
                  onClick={() => {
                    setDay("");
                    setStatus(status === s ? "all" : s);
                  }}
                >
                  <span className="flex items-center gap-2 text-base font-medium">
                    <Icon aria-hidden className={"size-5 " + (s === "review" ? "text-trail" : "text-lake")} />
                    {states[s]}
                  </span>
                  <span className="font-head text-2xl font-semibold tabular-nums">{items.filter((i) => i.state === s).length}</span>
                </button>
              );
            })}
          </div>
          {!messages && (
            <div className="mb-6 grid grid-cols-7 gap-1" role="group" aria-label="Scheduled in the next seven days">
              {Array.from({ length: 7 }, (_, i) => {
                const date = new Date(now);
                date.setDate(date.getDate() + i);
                const key = date.toDateString();
                const count = scheduled.filter((e) => e.time && dayKey(e.time) === key).length;
                return (
                  <button
                    key={key}
                    aria-label={key + ", " + count + " scheduled"}
                    aria-pressed={day === key}
                    onClick={() => {
                      setDay(key === day ? "" : key);
                      setStatus(day === key ? "all" : "scheduled");
                    }}
                    className="flex min-w-0 flex-col items-center gap-1 rounded-lg bg-snow py-2 text-sm hover:ring-1 hover:ring-lake aria-pressed:bg-lake aria-pressed:text-on-lake"
                  >
                    {i ? date.toLocaleDateString(undefined, { weekday: "short" }) : "Today"}
                    <span className="font-head text-xl font-semibold">{date.getDate()}</span>
                    <span className={count ? "rounded-full bg-paper px-2 font-semibold text-lake" : "opacity-60"}>{count || "–"}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-0 flex-1 basis-52">
              <Search className="absolute top-3 left-3 size-5 text-stone" aria-hidden />
              <input
                className="field pl-10"
                type="search"
                aria-label="Search activity"
                placeholder="Search jobs or recipients"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select
              aria-label="Channel"
              className="field w-auto max-w-full"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
            >
              <option value="">All channels</option>
              <option value="gmail">Gmail</option>
              <option value="linkedin">LinkedIn</option>
              <option value="ascend">Ascend</option>
              {!messages && (
                <>
                  <option value="outside">Outside forms</option>
                  <option value="desktop">Desktop</option>
                </>
              )}
            </select>
            {(status !== "all" || search || channel || day) && (
              <button className="btn btn-quiet" onClick={clear}>
                Clear filters
              </button>
            )}
          </div>
          <p role="status" className="my-4 text-base text-stone">
            {rows.length} {rows.length === 1 ? "item" : "items"}
            {day ? " · " + day : ""} · {messages ? "Outgoing only" : "Earliest send times in your local time"}
          </p>
          {!rows.length && (
            <div className="rounded-xl border border-dashed border-line p-6">
              <h2 className="text-xl">
                {items.length ? "No matches" : messages ? "Start a conversation" : "Plan your first application"}
              </h2>
              <p className="mt-2 text-stone">
                {items.length
                  ? "Change the filters to see more activity."
                  : messages && canWrite
                    ? "Choose New message to draft an email or LinkedIn note."
                    : "Save a job, then prepare answers under Applications."}
              </p>
              {!items.length && (
                <Link className="link mt-3 inline-block" href="?view=jobs">
                  Browse jobs
                </Link>
              )}
            </div>
          )}
          {rows.map((row) => (
            <ActivityRow
              key={row.id}
              row={row}
              now={now}
              ws={ws}
              data={data}
              busy={busy}
              edit={open}
              commit={commit}
              reload={reload}
            />
          ))}
        </>
      )}
    </div>
  );
}

function ActivityRow({
  row,
  now,
  ws,
  data,
  busy,
  edit,
  commit,
  reload,
}: {
  row: Entry;
  now: Date;
  ws: Workspace;
  data: Activity;
  busy: boolean;
  edit: (note: Outreach) => void;
  commit: Commit;
  reload: () => void;
}) {
  const focused=useSearchParams().get("focus")===row.id;
  const Icon = channels[row.channel];
  const { note, receipt, draft, state, time } = row;
  const at = time ? new Date(time) : null;
  const reminder = row.channel === "linkedin";
  const label =
    row.channel === "desktop"
      ? receipt?.state === "review"
        ? "Check archive"
        : "Imported"
      : state === "review"
        ? "Check delivery"
        : state === "draft"
          ? "Draft"
          : state === "sent"
            ? note?.manual
              ? "Marked sent"
              : row.channel === "outside"
                ? "Recorded"
                : "Sent"
            : reminder
              ? at && at <= now
                ? "Due now"
                : "Reminder"
              : "Scheduled";
  const active = ws.applications.some((a) => a.job_id === draft?.job_id);
  return (
    <details open={focused} className="group/row mb-3 rounded-xl border border-line open:border-lake">
      <summary className="flex flex-wrap items-center gap-3 p-4 marker:content-none">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-lake-soft text-lake-deep">
          <Icon aria-hidden className="size-5" />
        </span>
        <span className="min-w-0 flex-1 basis-48">
          <span className="block text-sm font-medium text-lake">{row.label}</span>
          <strong className="block font-semibold">
            {row.title} · {row.company}
          </strong>
          <span className="line-clamp-2 text-base text-stone">{row.detail}</span>
        </span>
        <span className="flex flex-wrap items-center gap-2 md:flex-col md:items-end">
          <span className={"rounded-full px-3 py-1 text-sm font-medium " + badge[state]}>{label}</span>
          {at && (
            <time className="text-sm text-stone" dateTime={at.toISOString()}>
              {receipt?.channel === "desktop" ? "Imported " : state === "scheduled" && !reminder ? "After " : ""}
              {when(at)}
            </time>
          )}
        </span>
        <ChevronDown aria-hidden className="ml-auto size-5 text-stone group-open/row:rotate-180" />
      </summary>
      <div className="border-t border-line p-4">
        {state === "scheduled" && at && (
          <p className="mb-4 text-lake">
            {reminder
              ? "Manual reminder only. Nothing will be sent automatically."
              : "Next eligible check around " + when(runAfter(at > now ? at : now)) + ". Delivery may be later."}
          </p>
        )}
        {draft && active && <Editor expanded draft={draft} ws={ws} mailbox={data.mailbox} suggestedTime={data.suggestedTime} update={reload} />}
        {draft && !active && (
          <a className="link" href="?view=applications">
            Reload applications to see this job
          </a>
        )}
        {note && <NoteDetail note={note} edit={() => edit(note)} busy={busy} commit={commit} />}
        {receipt?.mail && (
          <>
            {receipt.sender && <p>From {receipt.sender}</p>}
            <p>To {receipt.mail.to}</p>
            <p className="mt-2 font-semibold">{receipt.mail.subject}</p>
            <p className="mt-2 whitespace-pre-wrap">{receipt.mail.body}</p>
          </>
        )}
        {receipt?.shared && (
          <>
            <p className="whitespace-pre-wrap">{receipt.shared.message}</p>
            <p className="mt-2">Resume · {receipt.shared.resume || "None"}</p>
            {receipt.shared.answers.map((answer, i) => (
              <p key={i} className="mt-2">
                <strong>{answer.question}</strong> {answer.answer || "Left blank"}
              </p>
            ))}
          </>
        )}
        {receipt && (
          <p className="mt-3 text-base text-stone">
            {receipt.channel === "desktop"
              ? "Imported attempts stay out of the queue. Check the original record before applying again."
              : "Date shown is the start of the attempt. A sent status does not confirm a reply."}
          </p>
        )}
        {receipt?.channel === "desktop" ? (
          <a href="/api/desktop-archive" className="link inline-block py-2">
            Download private archive
          </a>
        ) : (
          !note &&
          !draft && (
            <Link href="?view=applications" className="link inline-block py-2">
              Open applications
            </Link>
          )
        )}
      </div>
    </details>
  );
}
