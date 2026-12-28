"use client";
import { useState } from "react";
import { CalendarPlus, BookOpen } from "lucide-react";
import { offerInterview, replyInterview } from "@/app/app/workflow-actions";
import { modes, calendar, practice, type Meeting, type MeetingRequest } from "@/lib/workflow";
import type { JobDetail } from "@/lib/types";
import type { HireJob } from "@/lib/hire-types";
import { countryName } from "./ui";

export function Brief({
  job,
  skills,
  hr = false,
  company,
  expanded,
}: {
  expanded?: boolean;
  job: JobDetail | HireJob;
  skills: string[];
  hr?: boolean;
  company?: string;
}) {
  const relevant = job.skills.filter((x) => skills.includes(x));
  const other = job.skills.filter((x) => !skills.includes(x));
  return (
    <details open={expanded} className="my-5 rounded-xl border border-line bg-snow px-4 py-3 [overflow-wrap:anywhere]">
      <summary className="cursor-pointer font-semibold text-lake-deep">
        <BookOpen className="mr-2 inline size-5" aria-hidden />
        {hr ? "Interview guide" : "Interview prep"}
      </summary>
      <h3 className="mt-4 text-xl">
        {company ?? ("company" in job ? job.company : "")} · {job.title}
      </h3>
      <p className="text-stone">
        {"location" in job ? job.location : [job.city, countryName(job.country)].filter(Boolean).join(", ")} · {job.level}
      </p>
      {"about" in job && job.about && <p className="mt-3">{job.about.slice(0, 350)}</p>}
      {!!relevant.length && (
        <p className="mt-3">
          <strong>{hr ? "Shared experience" : "Examples to prepare"}</strong> · {relevant.join(", ")}
        </p>
      )}
      {!!other.length && (
        <p className="mt-2">
          <strong>Topics to clarify</strong> · {other.join(", ")}
        </p>
      )}
      <p className="mt-4 font-semibold">
        {hr ? "Use the same core questions for everyone" : "Practice questions based on the post"}
      </p>
      <ol className="mt-2 list-decimal space-y-2 pl-5">
        {practice(job).map((q, i) => (
          <li key={i}>{q}</li>
        ))}
      </ol>
      <p className="mt-4 text-stone">
        {hr
          ? "Record a concrete example, the applicant’s actions and the result in your private notes. Ask before drawing conclusions about missing skills."
          : "These are suggestions. Prepare one example with your actions and a result. Ask how the team measures success in the first 90 days."}
      </p>
    </details>
  );
}
export function Interview({ candidate, meeting: m, title }: { candidate?: string; meeting?: Meeting | null; title: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [format, setFormat] = useState<MeetingRequest["format"]>(m?.format ?? "video");
  const [time, setTime] = useState("");
  const [text, setText] = useState(candidate ? (m?.instructions ?? "") : "");
  async function update(send: () => Promise<{ error?: string; ok?: true }>) {
    setBusy(true);
    setError("");
    try {
      const result = await send();
      if (result.error) setError(result.error);
      else window.location.reload();
    } catch {
      setError("Could not confirm the change. Refresh to check.");
    } finally {
      setBusy(false);
    }
  }
  const cancel = () => {
    if (
      candidate &&
      m &&
      window.confirm("Remove this interview from Ascend for both people? Remove any downloaded calendar copy separately.")
    )
      void update(() => offerInterview(candidate, m.revision, null));
  };
  const date = m ? new Date(m.starts) : null;
  const [opened] = useState(() => Date.now());
  const past = date && date.getTime() <= opened;
  return (
    <section className="my-4 rounded-xl bg-lake-soft p-4 [overflow-wrap:anywhere]" aria-label="Interview time">
      <h3 className="text-xl">
        {m
          ? m.status === "accepted"
            ? "Interview confirmed"
            : m.status === "change"
              ? "New time requested"
              : past
                ? "Proposed time has passed"
                : "Interview proposal"
          : "Propose a time"}
      </h3>
      {m && date && (
        <>
          <p suppressHydrationWarning className="mt-1 font-semibold">
            {date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })} ·{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone} · 30 min · {modes[m.format]}
          </p>
          <p className="my-2 whitespace-pre-wrap">{m.instructions}</p>
          {m.reply && <p>Applicant reply · {m.reply}</p>}
          {m.status === "accepted" && (
            <a
              className="btn mt-3"
              download="interview.ics"
              href={"data:text/calendar;charset=utf-8," + encodeURIComponent(calendar(m, title))}
              suppressHydrationWarning
            >
              <CalendarPlus aria-hidden className="size-4" />
              Save to calendar
            </a>
          )}
        </>
      )}
      {candidate ? (
        <>
          {m?.status !== "accepted" && (
            <form
              className="mt-3 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void update(() =>
                  offerInterview(candidate, m?.revision ?? null, {
                    starts: new Date(time).toISOString(),
                    format,
                    instructions: text,
                  }),
                );
              }}
            >
              <label className="block">
                Start time · <span suppressHydrationWarning>{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
                <input
                  type="datetime-local"
                  required
                  className="field mt-1 w-full min-w-0"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </label>
              <label className="block">
                Format
                <select className="field" value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
                  {Object.entries(modes).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                Joining instructions
                <textarea className="field" required maxLength={600} value={text} onChange={(e) => setText(e.target.value)} />
              </label>
              <p className="text-sm">The applicant sees this 30-minute proposal in Ascend. No email goes out.</p>
              <button className="btn btn-main" disabled={busy}>
                {m ? "Propose new time" : "Propose interview"}
              </button>
            </form>
          )}
          {m && (
            <button disabled={busy} className="btn mt-3" onClick={cancel}>
              Cancel interview
            </button>
          )}
        </>
      ) : (
        m &&
        m.status !== "change" &&
        !(past && m.status === "accepted") &&
        date && (
          <div className="mt-3">
            <label>
              Reply to hiring team
              <textarea
                className="field"
                maxLength={500}
                placeholder="For another time, include your time zone"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              {m.status === "proposed" && !past && (
                <button
                  disabled={busy}
                  className="btn btn-main"
                  onClick={() => update(() => replyInterview(m.revision, "accepted", text))}
                >
                  Accept interview
                </button>
              )}
              <button disabled={busy} className="btn" onClick={() => update(() => replyInterview(m.revision, "change", text))}>
                Request another time
              </button>
            </div>
          </div>
        )
      )}
      {error && (
        <p role="alert" className="mt-2 text-trail">
          {error}
        </p>
      )}
    </section>
  );
}
