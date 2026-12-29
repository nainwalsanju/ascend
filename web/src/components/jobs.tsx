"use client";
import { source } from "@/lib/workflow";
import { Brief } from "./interview";

import { Banknote, Bookmark, BookmarkCheck, Check, ChevronLeft, Clock, EyeOff, ExternalLink, FileText, Flag, MapPin, MessageCircleReply, Plus, Search as SearchIcon, Send } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { LEVELS } from "@/lib/classify";
import { STAGES, type Stage } from "@/lib/types";
import { EMPLOYMENT } from "@/lib/hire-types";
import { Apply } from "./apply";
import { ApplyHere } from "./apply-here";
import { asWho, jobUrl, read, type Found, type JobDetail, type JobRow, type Workspace } from "./api";
import { ago, CompanyLogo, Empty, Match, pay, place } from "./ui";

export function Jobs({ ws, first }: { ws: Workspace; first: Found }) {
  const params = useSearchParams();
  const jobId = params.get("job") ?? (ws.demo && params.get("prep") === "1" ? first.jobs.find(j=>!ws.stages[j.id] || ws.stages[j.id]==="saved")?.id ?? null : null);
  const [text, setText] = useState("");
  const [days, setDays] = useState("");
  const [found, setFound] = useState(first);
  const [state, setState] = useState<"ready" | "loading" | "more" | string>("ready");
  const who = asWho(ws).toString();
  const asked = useRef(`${who}||`); // what the list on screen answers

  useEffect(() => {
    const wanted = `${who}|${text}|${days}`;
    if (asked.current === wanted) return;
    const abort = new AbortController();
    const wait = setTimeout(async () => {
      setState("loading");
      try {
        setFound(await read<Found>(`/api/jobs?${who}&${new URLSearchParams({ text, days })}`, abort.signal));
        asked.current = wanted;
        setState("ready");
      } catch (err) {
        if (!abort.signal.aborted) setState(err instanceof Error ? err.message : "");
      }
    }, 250);
    return () => {
      clearTimeout(wait);
      abort.abort();
    };
  }, [who, text, days]);

  const more = async () => {
    setState("more");
    try {
      const next = await read<Found>(`/api/jobs?${who}&${new URLSearchParams({ text, days, offset: String(found.jobs.length) })}`);
      const known = new Set(found.jobs.map((j) => j.id));
      setFound({ total: next.total, jobs: [...found.jobs, ...next.jobs.filter((j) => !known.has(j.id))] });
      setState("ready");
    } catch (err) {
      setState(err instanceof Error ? err.message : "");
    }
  };

  const shown = found.jobs.filter((j) => !ws.stages[j.id] || ws.stages[j.id] === "saved" || j.id === jobId);
  // with room for both, the best match is open from the start
  const beside = jobId ?? shown[0]?.id;
  const failed = !["ready", "loading", "more"].includes(state);

  return (
    <div className="lg:grid lg:grid-cols-[minmax(22rem,27rem)_1fr]">
      <section aria-label="Jobs that fit you" className={`border-line lg:border-r ${jobId ? "hidden lg:block" : ""}`}>
        <div className="sticky top-0 z-10 border-b border-line bg-paper px-4 pt-5 pb-4 sm:px-6">
          <h1 className="text-3xl">Jobs that fit you</h1>
          <p className="mt-1 text-stone" aria-live="polite">
            {state === "loading" ? "Looking…" : `${found.total.toLocaleString("en")} open now.`} <Link href="?view=profile#search" className="link">Change what you want</Link>
          </p>
          <div className="mt-4 flex gap-2">
            <div className="relative flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-stone" aria-hidden />
              <input type="search" className="field pl-10" placeholder="Title, company or city" aria-label="Search jobs" value={text} onChange={(e) => setText(e.target.value)} />
            </div>
            <select className="field w-auto" aria-label="When the job was posted" value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="">Any time</option>
              <option value="3">Last 3 days</option>
              <option value="7">Last week</option>
              <option value="30">Last month</option>
            </select>
          </div>
        </div>
        {shown.some((job) => job.id.startsWith("himalayas:")) && <p className="border-b border-line px-4 py-2 text-sm text-stone sm:px-6">Includes remote jobs from <a className="link" href="https://himalayas.app" target="_blank" rel="noopener noreferrer">Himalayas</a>.</p>}
        {failed && <p role="alert" className="px-4 py-3 text-trail sm:px-6">{state}</p>}
        <ul className={state === "loading" ? "opacity-60" : ""}>
          {shown.map((job) => (
            <li key={job.id}><Row job={job} open={job.id === beside} saved={ws.stages[job.id] === "saved"} /></li>
          ))}
        </ul>
        {shown.length === 0 && state === "ready" && (
          <div className="px-4 sm:px-6">
            <Empty title="No jobs match all of this">
              {text || days ? "Clear the search box or choose “Any time”." : "Add another role, level or country in your profile and this list fills up."}
            </Empty>
          </div>
        )}
        {found.jobs.length < found.total && shown.length > 0 && (
          <div className="px-4 py-6 sm:px-6"><button className="btn w-full" onClick={more} disabled={state === "more"}>{state === "more" ? "Loading…" : "Show more jobs"}</button></div>
        )}
      </section>
      <section aria-label="Job details" className={`lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto ${jobId ? "" : "hidden lg:block"}`}>
        {beside ? <Detail key={beside} id={beside} ws={ws} applying={!!jobId && params.get("apply") === "1"} /> : (
          <div className="px-10 py-6"><Empty title="Pick a job to see the details">You will see what they ask for, what you already have, and your answers for their form.</Empty></div>
        )}
      </section>
    </div>
  );
}

function Row({ job, open, saved }: { job: JobRow; open: boolean; saved: boolean }) {
  return (
    <Link href={`?view=jobs&job=${encodeURIComponent(job.id)}`} scroll={false} aria-current={open ? "true" : undefined} className="flex gap-3.5 border-b border-line px-4 py-4 hover:bg-snow aria-[current=true]:bg-lake-soft sm:px-6">
      <CompanyLogo domain={job.domain} name={job.company} />
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className="leading-snug font-semibold">{job.title}</span>
          {saved && <BookmarkCheck className="mt-0.5 size-5 shrink-0 text-lake" aria-label="Saved" />}
        </span>
        <span className="mt-0.5 block text-stone">{job.company}, {place(job)}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-4 text-[0.9375rem]">
          {job.here ? <span className="font-medium text-meadow">Apply here</span>:<span className="font-medium text-lake">{source(job.id)[0]}</span>}
          <Match matched={job.matched} asked={job.asked} />
          {pay(job) && <span className="text-stone">{pay(job)}</span>}
        </span>
      </span>
    </Link>
  );
}

function Detail({ id, ws, applying }: { id: string; ws: Workspace; applying: boolean }) {
  const [job, setJob] = useState<JobDetail | null>(null);
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const [try_, setTry] = useState(0);
  const who = asWho(ws).toString();
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    read<JobDetail>(`${jobUrl(id)}?${who}`, abort.signal).then(
      (j) => { setJob(j); setError(""); },
      (err) => { if (!abort.signal.aborted) setError(err.message); },
    );
    return () => abort.abort();
  }, [id, who, try_]);
  useEffect(() => { top.current?.scrollIntoView({ block: "start" }); }, [applying]);

  const back = applying ? `?view=jobs&job=${encodeURIComponent(id)}` : "?view=jobs";
  const stage = ws.stages[id];
  const prep = useSearchParams().get("prep")==="1";
  const have = new Set(ws.me.skills);

  return (
    <div ref={top} className="px-4 pt-3 pb-16 sm:px-6 lg:px-10 lg:pt-6">
      <Link href={back} scroll={false} className={`btn btn-quiet -ml-3 ${applying ? "" : "lg:hidden"}`}><ChevronLeft className="size-5" aria-hidden />{applying ? "Back to the job" : "All jobs"}</Link>
      {error && (
        <div role="alert" className="py-8"><p>{error}</p><button className="btn mt-4" onClick={() => { setError(""); setTry(try_ + 1); }}>Try again</button></div>
      )}
      {!job && !error && <DetailSkeleton />}
      {job && (
        <>
          <header className="mt-3 flex items-start gap-4">
            <CompanyLogo domain={job.domain} name={job.company} size={60} />
            <div className="min-w-0">
              <h2 className="text-[1.75rem]">{job.title}</h2>
              <p className="mt-1 text-lg text-stone">{job.company}</p>
              <p className="mt-1 text-base text-stone">{job.here?"Ascend":<a className="link" href={job.url} target="_blank" rel="noopener noreferrer">{source(job.id)[0]}</a>} · {source(job.id)[1]}</p>
            </div>
          </header>
          {applying ? (job.here ? <ApplyHere job={job} ws={ws} /> : <Apply job={job} ws={ws} />) : (
            <>
              <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
                <Fact icon={MapPin}>{place(job)}</Fact>
                {pay(job) && <Fact icon={Banknote}>{pay(job)}</Fact>}
                <Fact icon={Clock}>{ago(job.listed_at)}</Fact>
                {job.replies && <Fact icon={MessageCircleReply}>Answered {job.replies.answered} of {job.replies.total} earlier applicants</Fact>}
              </ul>
              {job.closed && <p className="mt-5 rounded-lg bg-trail-soft px-4 py-3 text-trail">{job.company} has taken this job down.</p>}
              <div className="mt-6 flex flex-wrap gap-2.5">
                {!job.closed && !(job.here && stage === "applied") && <Link href={`?view=jobs&job=${encodeURIComponent(id)}&apply=1`} scroll={false} className="btn btn-main">{job.here ? <><Send className="size-5" aria-hidden />Apply here</> : <><FileText className="size-5" aria-hidden />Get my answers ready</>}</Link>}
                {stage && stage !== "saved" && stage !== "hidden" ? (
                  <StageSelect value={stage as Stage} onChange={(s) => ws.move(job, s, `Moved to ${STAGES[s]}.`)} label={`Stage for ${job.title}`} />
                ) : (
                  <button className="btn" aria-pressed={stage === "saved"} onClick={() => ws.move(job, stage === "saved" ? null : "saved", stage === "saved" ? "Removed from saved jobs." : "Saved.")}>
                    {stage === "saved" ? <BookmarkCheck className="size-5 text-lake" aria-hidden /> : <Bookmark className="size-5" aria-hidden />}{stage === "saved" ? "Saved" : "Save"}
                  </button>
                )}
                {!job.here && <a className="btn" href={job.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-5" aria-hidden />Original post</a>}
                {(!stage || stage === "hidden") && (
                  <button className="btn btn-quiet" onClick={() => ws.move(job, stage === "hidden" ? null : "hidden", stage === "hidden" ? "Back in your list." : "Hidden from your list.")}><EyeOff className="size-5" aria-hidden />{stage === "hidden" ? "Show it again" : "Not for me"}</button>
                )}
              </div>
              {job.skills.length > 0 && (
                <section className="mt-10">
                  <h3 className="text-xl">What they ask for</h3>
                  <p className="mt-1 text-stone">You have {job.matched} of {job.asked}. If one is missing by mistake, add it to your profile here.</p>
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {[...job.skills].sort((a, b) => Number(have.has(b)) - Number(have.has(a))).map((s) => (
                      <li key={s}>
                        {have.has(s) ? <span className="chip border-transparent! bg-meadow-soft!"><Check className="size-4 text-meadow" aria-hidden />{s}</span> : (
                          <button className="chip" title={`Add ${s} to your skills`} onClick={async () => {
                            const skills = [...ws.me.skills, s];
                            ws.setMe({ ...ws.me, skills });
                            if (!(await ws.attempt(() => ws.actions.saveSkills(skills), `${s} added to your skills.`))) ws.setMe(ws.me);
                          }}><Plus className="size-4 text-stone" aria-hidden /><span className="sr-only">Add </span>{s}</button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section className="mt-10 max-w-[70ch]">
                <Brief expanded={prep} job={job} skills={ws.me.skills} />
                <h3 className="text-xl">About the job</h3>
                <p className="mt-1 text-stone">{LEVELS[job.level]}{job.employment ? `, ${EMPLOYMENT[job.employment].toLowerCase()}` : ""}</p>
                <div className={`mt-3 whitespace-pre-line ${all ? "" : "line-clamp-[12]"}`}>{job.description || "The post has no description. Open the original to read more."}</div>
                {job.description.length > 700 && <button className="link mt-3 font-medium" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show less" : "Read all of it"}</button>}
              </section>
              {job.here && (
                <section className="mt-10 max-w-[70ch]">
                  <h3 className="text-xl">About {job.company}</h3>
                  {job.about && <p className="mt-2 whitespace-pre-line">{job.about}</p>}
                  <p className="mt-2"><a className="link" href={`https://${job.website}`} target="_blank" rel="noopener noreferrer nofollow">{job.website}</a></p>
                  {!ws.demo && <Report ws={ws} jobId={id} />}
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

function Report({ ws, jobId }: { ws: Workspace; jobId: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const id = useId();
  if (!open) return <button className="btn btn-quiet mt-4 -ml-4" onClick={() => setOpen(true)}><Flag className="size-5" aria-hidden />Report this job</button>;
  return (
    <form className="mt-4" onSubmit={async (e) => {
      e.preventDefault();
      const r = await ws.actions.reportJob(jobId, text).catch(() => ({ error: "That was not sent. Check your connection and try again." }));
      if (r.error) return setError(r.error);
      setOpen(false);
      ws.say("Thank you. A person will look at it.");
    }}>
      <label htmlFor={id} className="font-medium">What is wrong with this job?</label>
      <p className="text-stone">For example: they asked for money, or the job is not real. The company does not see who reported it.</p>
      <textarea id={id} rows={3} required maxLength={1000} className="field mt-2" value={text} onChange={(e) => setText(e.target.value)} />
      {error && <p role="alert" className="mt-2 text-trail">{error}</p>}
      <div className="mt-2 flex gap-2"><button className="btn">Send report</button><button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}

const Fact = ({ icon: Icon, children }: { icon: typeof MapPin; children: React.ReactNode }) => (
  <li className="flex items-center gap-2"><Icon className="size-5 shrink-0 text-stone" aria-hidden />{children}</li>
);

export function StageSelect({ value, onChange, label }: { value: Stage; onChange: (s: Stage) => void; label: string }) {
  return (
    <select className="field w-auto font-medium" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Stage)}>
      {Object.entries(STAGES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  );
}

const DetailSkeleton = () => (
  <div role="status" className="mt-3 animate-pulse">
    <span className="sr-only">Loading the job</span>
    <div className="flex gap-4"><div className="size-15 rounded-[10px] bg-snow" /><div className="flex-1 space-y-3"><div className="h-7 w-3/4 rounded bg-snow" /><div className="h-5 w-1/3 rounded bg-snow" /></div></div>
    <div className="mt-8 h-11 w-64 rounded-lg bg-snow" /><div className="mt-10 h-40 rounded-lg bg-snow" />
  </div>
);
