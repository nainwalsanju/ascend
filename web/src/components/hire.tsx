"use client";

import { HiringTasks } from "./tasks";
import { AssessmentPanel } from "./updates";
import {safeLink} from "@/lib/update-types";
import { Brief, Interview } from "./interview";
import { ListChecks, Briefcase, Building2, CircleUser, Check, ChevronLeft, Clock, Download, Globe, Link2, Mail, MapPin, Pencil, Phone, Plus, RotateCcw, Search as SearchIcon, Send, UserSearch, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import type { HireState } from "@/app/hire/state";
import { HIRE_STAGES, MOVES, type Candidate, type CompanyInput, type HireJob, type HireStage, type JobInput, type PersonCard } from "@/lib/hire-types";
import { CompanyView } from "./hire-company";
import { JobForm } from "./hire-job-form";
import { Shell, useSay } from "./shell";
import { ago, countryName, Empty, Match, pay } from "./ui";

type Told<T> = T | { error: string };
/** What the hiring workspace can do. The real one saves; the demo only remembers until the page closes. */
export type HireActions = {
  saveCompany(input: CompanyInput): Promise<Told<HireState>>;
  saveLogo(form: FormData | null): Promise<Told<HireState>>;
  saveJob(input: JobInput, id?: string): Promise<Told<HireState>>;
  closeJob(id: string): Promise<Told<HireState>>;
  renewJob(id: string): Promise<Told<HireState>>;
  invite(jobId: string, person: string, message: string): Promise<Told<HireState>>;
  move(id: string, stage: HireStage): Promise<Told<void>>;
  note(id: string, value: string): Promise<Told<void>>;
  people(jobId: string, search: string): Promise<Told<{ people: PersonCard[]; total: number }>>;
  pay(plan: string): Promise<Told<{ url: string }>>;
};
export type HireSpace = {
  demo: boolean; state: HireState; actions: HireActions; say(text: string): void;
  /** Runs a change, shows the new state, and says why if it was refused. Returns whether it worked. */
  change(run: () => Promise<Told<HireState>>, done?: string): Promise<boolean>;
  edit(id: string, part: Partial<Candidate>, save: () => Promise<Told<void>>, done?: string): Promise<void>;
};

const FAILED = "That was not saved. Check your connection and try again.";
const failed = (r: unknown): r is { error: string } => !!r && typeof r === "object" && "error" in r;
const jobLink = (id: string, rest = "") => `?view=jobs&job=${encodeURIComponent(id)}${rest}`;
// one fixed time zone, so the server and the browser always write the same day
const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export function Hire({ initial, actions, account, demo = false }: { initial: HireState; actions: HireActions; account?: React.ReactNode; demo?: boolean }) {
  const params = useSearchParams();
  const asked = params.get("view");
  const view = asked === "tasks" || asked === "company" || (asked === "account" && account) ? asked : "jobs";
  const [state, setState] = useState(initial);
  const [message, say] = useSay();
  const space = useMemo<HireSpace>(() => ({
    demo, state, actions, say,
    async change(run, done) {
      const r = await run().catch(() => ({ error: FAILED }));
      if (failed(r)) { say(r.error); return false; }
      setState(r);
      if (done) say(done);
      return true;
    },
    async edit(id, part, save, done) {
      const before = state.candidates;
      setState((s) => ({ ...s, candidates: s.candidates.map((c) => (c.id === id ? { ...c, ...part } : c)) }));
      const r = await save().catch(() => ({ error: FAILED }));
      if (failed(r)) { setState((s) => ({ ...s, candidates: before })); say(r.error); } else if (done) say(done);
    },
  }), [demo, state, actions, say]);
  const waiting = state.candidates.filter((c) => c.stage === "new").length;
  const job = state.jobs.find((j) => j.id === params.get("job"));

  return (
    <Shell
      view={view}
      message={message}
      views={[
        { id: "jobs", label: "Jobs", icon: Briefcase, count: waiting, countLabel: "people waiting for an answer" },
        { id:"tasks",label:"Tasks",icon:ListChecks },
        { id: "company", label: "Company", icon: Building2 },
        ...(account ? [{ id: "account", label: "Account", icon: CircleUser }] : []),
      ]}
      demo={demo ? { text: "This is a demo with a made-up company and made-up people. Nothing is saved or sent.", short: "Demo with made-up people.", href: "/hire", action: "Post your own job" } : undefined}
      other={{ text: "Looking for work yourself?", href: demo ? "/demo" : "/app", action: "Find jobs" }}
    >
      {view==="tasks"? <HiringTasks state={state}/> : view === "account" ? account : view === "company" ? <CompanyView space={space} />
        : params.get("new") === "1" ? <JobForm key="new" space={space} />
        : job && params.get("edit") === "1" ? <JobForm key={job.id} space={space} job={job} />
        : job ? <JobView key={job.id} space={space} job={job} />
        : <JobList space={space} />}
    </Shell>
  );
}

function Status({ job, waiting }: { job: HireJob; waiting: boolean }) {
  if (!job.open) return <span className="text-stone">Closed</span>;
  if (job.held) return <span className="text-trail">Waiting for a check</span>;
  if (waiting) return <span className="text-trail">Goes public once your company is approved</span>;
  return <span className="text-meadow">Open until {date(job.expires_at)}</span>;
}

function JobList({ space: { state } }: { space: HireSpace }) {
  const { company, jobs, candidates } = state;
  return (
    <div className="max-w-4xl px-4 pt-5 pb-16 sm:px-6 lg:px-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Your jobs</h1>
        <Link href="?view=jobs&new=1" className="btn btn-main"><Plus className="size-5" aria-hidden />Post a job</Link>
      </div>
      {company.status === "waiting" && <p className="mt-5 max-w-[65ch] rounded-lg bg-lake-soft px-4 py-3">We check every new company before its jobs go public, so people here can trust what they see. You can write your posts now. They go online the moment you are approved.</p>}
      {company.status === "blocked" && <p className="mt-5 max-w-[65ch] rounded-lg bg-trail-soft px-4 py-3 text-trail">This company was not approved, so its jobs are not shown.</p>}
      {jobs.length === 0 ? (
        <Empty title="Post your first job">It takes about three minutes. You see who applies, how well each person fits, and people you can invite.</Empty>
      ) : (
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {jobs.map((j) => {
            const people = candidates.filter((c) => c.job_id === j.id);
            const fresh = people.filter((c) => c.stage === "new").length;
            const applied = people.filter((c) => c.shared).length;
            return (
              <li key={j.id}>
                <Link href={jobLink(j.id)} className="flex flex-wrap items-center gap-x-6 gap-y-1 py-4 hover:bg-snow sm:px-3">
                  <span className="min-w-0 flex-1 basis-64">
                    <span className="block text-lg leading-snug font-semibold">{j.title}</span>
                    <span className="block text-stone">{j.city}, {countryName(j.country)}</span>
                    <span className="block text-[0.9375rem]"><Status job={j} waiting={company.status !== "approved"} /></span>
                  </span>
                  <span className="flex items-center gap-3">
                    {fresh > 0 && <span className="rounded-full bg-trail px-2.5 py-0.5 text-sm font-medium text-paper">{fresh} new</span>}
                    <span className="text-stone">{applied} {applied === 1 ? "person" : "people"}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function JobView({ space, job }: { space: HireSpace; job: HireJob }) {
  const params = useSearchParams();
  const finding = params.get("tab") === "find";
  const picked = params.get("person");
  const { company, candidates } = space.state;
  const people = candidates.filter((c) => c.job_id === job.id);
  const [busy, setBusy] = useState(false);
  const run = async (work: () => ReturnType<HireActions["closeJob"]>, done: string) => { setBusy(true); await space.change(work, done); setBusy(false); };
  const publicPath = `/jobs/${job.id.replace("ascend:", "")}`;

  return (
    <div>
      <header className={`border-b border-line px-4 pt-3 sm:px-6 lg:px-10 ${picked ? "hidden lg:block" : ""}`}>
        <Link href="?view=jobs" className="btn btn-quiet -ml-3"><ChevronLeft className="size-5" aria-hidden />All jobs</Link>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div>
            <h1 className="text-3xl">{job.title}</h1>
            <p className="mt-1 text-stone">{job.city}, {countryName(job.country)}. {pay(job.pay_period === "month" ? { ...job, pay_min: job.pay_min * 12, pay_max: job.pay_max * 12 } : job)}. <Status job={job} waiting={company.status !== "approved"} /></p>
          </div>
          <div className="flex flex-wrap gap-2">
            {job.live && job.open && !space.demo && <button className="btn" onClick={() => navigator.clipboard.writeText(location.origin + publicPath).then(() => space.say("Link copied. Share it anywhere."), () => space.say(`Copy this link: ${location.origin}${publicPath}`))}><Link2 className="size-5" aria-hidden />Copy link</button>}
            <Link href={jobLink(job.id, "&edit=1")} className="btn"><Pencil className="size-5" aria-hidden />Edit</Link>
            {job.open ? <button className="btn" disabled={busy} onClick={() => run(() => space.actions.closeJob(job.id), "Closed. People can no longer apply.")}><X className="size-5" aria-hidden />Close job</button>
              : <button className="btn btn-main" disabled={busy} onClick={() => run(() => space.actions.renewJob(job.id), "Open again for 30 days.")}><RotateCcw className="size-5" aria-hidden />Open again</button>}
          </div>
        </div>
        <div className="mt-5 flex gap-6">
          {[["", `In your list (${people.length})`], ["&tab=find", "People who fit"]].map(([rest, name]) => (
            <Link key={name} href={jobLink(job.id, rest)} aria-current={finding === (rest !== "") ? "true" : undefined} className="border-b-[3px] border-transparent pb-2.5 font-medium text-stone hover:text-ink aria-[current=true]:border-lake aria-[current=true]:text-ink">{name}</Link>
          ))}
        </div>
      </header>
      {finding ? <Find space={space} job={job} picked={picked} /> : <Listed space={space} job={job} people={people} picked={picked} />}
    </div>
  );
}

const TwoSides = ({ label, picked, list, children }: { label: string; picked: boolean; list: React.ReactNode; children: React.ReactNode }) => (
  <div className="lg:grid lg:grid-cols-[minmax(20rem,25rem)_1fr]">
    <section aria-label={label} className={`border-line lg:min-h-[70dvh] lg:border-r ${picked ? "hidden lg:block" : ""}`}>{list}</section>
    <section aria-label="Details" className={`px-4 pt-4 pb-16 sm:px-6 lg:px-10 lg:pt-7 ${picked ? "" : "hidden lg:block"}`}>{children}</section>
  </div>
);

const headline = (c: PersonCard) => [c.title || "Open to work", c.city && `in ${c.city}`].filter(Boolean).join(" ");
const years = (c: { years: string }) => (/^\d+(\.\d+)?$/.test(c.years) ? `${c.years} ${c.years === "1" ? "year" : "years"} of experience` : c.years);

// ------------------------------------------------------------------ people already in the list

const ORDER: HireStage[] = ["new", "shortlist", "interview", "offer", "hired", "invited", "no", "declined"];

function Listed({ space, job, people, picked }: { space: HireSpace; job: HireJob; people: Candidate[]; picked: string | null }) {
  const sorted = ORDER.flatMap((s) => people.filter((c) => c.stage === s).sort((a, b) => b.card.matched - a.card.matched || Date.parse(b.created_at) - Date.parse(a.created_at)));
  const open = sorted.find((c) => c.id === picked) ?? sorted[0];
  if (people.length === 0) return (
    <div className="px-4 sm:px-6 lg:px-10"><Empty title="Nobody yet">
      <p>People see this job when it fits them. You do not have to wait: look at who already fits and invite them.</p>
      <Link href={jobLink(job.id, "&tab=find")} className="btn btn-main mt-5"><UserSearch className="size-5" aria-hidden />See people who fit</Link>
    </Empty></div>
  );
  return (
    <TwoSides label="People in your list" picked={!!picked} list={
      ORDER.map((stage) => {
        const rows = sorted.filter((c) => c.stage === stage);
        if (rows.length === 0) return null;
        return (
          <div key={stage}>
            <h2 className="border-b border-line bg-snow px-4 py-2 text-base sm:px-6 lg:pl-10">{HIRE_STAGES[stage]} <span className="text-stone">{rows.length}</span></h2>
            <ul>{rows.map((c) => (
              <li key={c.id}>
                <Link href={jobLink(job.id, `&person=${c.id}`)} scroll={false} aria-current={c.id === open?.id ? "true" : undefined} className="block border-b border-line px-4 py-3.5 hover:bg-snow aria-[current=true]:bg-lake-soft sm:px-6 lg:pl-10">
                  <span className="flex justify-between gap-3"><span className="font-semibold">{c.shared?.name ?? headline(c.card)}</span><span className="shrink-0 text-[0.9375rem] text-stone">{ago(c.created_at)}</span></span>
                  {c.shared && <span className="block text-stone">{headline(c.card)}</span>}
                  <span className="mt-1 block text-[0.9375rem]"><Match matched={c.card.matched} asked={c.card.asked} /></span>
                </Link>
              </li>
            ))}</ul>
          </div>
        );
      })
    }>
      {open && <Person key={open.id} space={space} job={job} c={open} />}
    </TwoSides>
  );
}

function Person({ space, job, c }: { space: HireSpace; job: HireJob; c: Candidate }) {
  const s = c.shared;
  const id = useId();
  const [note, setNote] = useState(c.note);
  const first = s?.name.split(" ")[0];
  return (
    <article className="max-w-[44rem]">
      <Link href={jobLink(job.id)} scroll={false} className="btn btn-quiet -ml-3 lg:hidden"><ChevronLeft className="size-5" aria-hidden />Everyone</Link>
      <h2 className="mt-2 text-[1.75rem] lg:mt-0">{s?.name ?? headline(c.card)}</h2>
      <p className="mt-1 text-lg text-stone">{s ? [s.title, s.company && `at ${s.company}`].filter(Boolean).join(" ") : c.stage === "invited" ? "Invited. You see their name and contact details if they say yes." : "Said no to your invitation."}</p>
      {s && <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <label className="sr-only" htmlFor={`${id}-stage`}>Stage for {s.name}</label>
        <select id={`${id}-stage`} className="field w-auto font-medium" value={c.stage} onChange={(e) => { const stage = e.target.value as HireStage; space.edit(c.id, { stage, assessment:c.assessment?.status==="pending" && !["new","shortlist","interview"].includes(stage)?null:c.assessment, meeting: stage==="interview"?c.meeting:null }, () => space.actions.move(c.id, stage), stage === "new" ? undefined : `Moved. ${first} can see this.`); }}>
          {MOVES.map((m) => <option key={m} value={m}>{HIRE_STAGES[m]}</option>)}
        </select>
        {c.has_resume && (space.demo ? <button className="btn" onClick={() => space.say("In the demo there is no real resume to open.")}><Download className="size-5" aria-hidden />Resume</button> : <a className="btn" href={`/hire/resume/${c.id}`}><Download className="size-5" aria-hidden />Resume</a>)}
        <a className="btn" href={`mailto:${s.email}?subject=${encodeURIComponent(`${job.title} at ${space.state.company.name}`)}`}><Mail className="size-5" aria-hidden />Write to {first}</a>
      </div>}
      <ul className="mt-6 grid gap-x-8 gap-y-2 sm:grid-cols-2">
        <Line icon={MapPin}>{[s?.city ?? c.card.city, s?.country || countryName(c.card.country)].filter(Boolean).join(", ") || "Place not given"}</Line>
        {c.card.years && <Line icon={Briefcase}>{years(c.card)}</Line>}
        {c.card.notice && <Line icon={Clock}>Can start after: {c.card.notice}</Line>}
        {s?.email && <Line icon={Mail}><a className="link [overflow-wrap:anywhere]" href={`mailto:${s.email}`}>{s.email}</a></Line>}
        {s?.phone && <Line icon={Phone}><a className="link" href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}>{s.phone}</a></Line>}
        {s?.links.filter(l=>safeLink(l)).map((l) => <Line key={l} icon={Globe}><a className="link [overflow-wrap:anywhere]" href={l} target="_blank" rel="noopener noreferrer nofollow">{/^(www\.)?github\.com$/.test(new URL(l).hostname)?"GitHub":/^(www\.)?linkedin\.com$/.test(new URL(l).hostname)?"LinkedIn":"Portfolio"} · {l.replace(/^https?:\/\/(www\.)?/, "")}</a></Line>)}
      </ul>
      {s&&!space.demo&&(c.assessment||["new","shortlist","interview"].includes(c.stage))&&<div id="assessment"><AssessmentPanel key={c.id} person={c.id} task={c.assessment}/></div>}
      {s&&c.stage==="interview"&&!space.demo&&<Interview key={c.id} candidate={c.id} title={job.title} meeting={c.meeting}/>}
      <Skills wanted={job.skills} has={s?.skills ?? c.card.skills} />
      {s&&<Brief hr job={job} company={space.state.company.name} skills={s.skills}/>}
      {c.message && <Part title="Your invitation"><p className="whitespace-pre-line">{c.message}</p></Part>}
      {s?.message && <Part title={`From ${first}`}><p className="whitespace-pre-line">{s.message}</p></Part>}
      {s?.answers.map((a) => <Part key={a.question} title={a.question}><p className="whitespace-pre-line">{a.answer || "No answer."}</p></Part>)}
      {s && <form className="mt-9" onSubmit={(e) => { e.preventDefault(); space.edit(c.id, { note }, () => space.actions.note(c.id, note), "Note saved."); }}>
        <label htmlFor={`${id}-note`} className="font-head text-xl font-semibold">Your note</label>
        <p className="text-stone">Only your company sees this.</p>
        <textarea id={`${id}-note`} rows={3} maxLength={4000} className="field mt-2" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn mt-2" disabled={note.trim() === c.note}>Save note</button>
      </form>}
    </article>
  );
}

const Line = ({ icon: Icon, children }: { icon: typeof MapPin; children: React.ReactNode }) => <li className="flex items-start gap-2.5"><Icon className="mt-0.5 size-5 shrink-0 text-stone" aria-hidden /><span className="min-w-0">{children}</span></li>;
const Part = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="mt-8"><h3 className="text-xl">{title}</h3><div className="mt-1.5">{children}</div></section>;

function Skills({ wanted, has }: { wanted: string[]; has: string[] }) {
  const rest = has.filter((s) => !wanted.includes(s));
  return (
    <Part title="Skills">
      {wanted.length > 0 && <p className="text-stone">{wanted.filter((s) => has.includes(s)).length} of the {wanted.length} your post asks for.</p>}
      <ul className="mt-3 flex flex-wrap gap-2">
        {[...wanted].sort((a, b) => Number(has.includes(b)) - Number(has.includes(a))).map((s) => has.includes(s)
          ? <li key={s} className="chip border-transparent! bg-meadow-soft!"><Check className="size-4 text-meadow" aria-hidden />{s}</li>
          : <li key={s} className="chip text-stone"><X className="size-4" aria-hidden /><span className="sr-only">Missing: </span>{s}</li>)}
      </ul>
      {rest.length > 0 && <p className="mt-3 text-stone">Also: {rest.slice(0, 20).join(", ")}{rest.length > 20 ? ` and ${rest.length - 20} more` : ""}.</p>}
    </Part>
  );
}

// ------------------------------------------------------------------ people who fit

function Find({ space, job, picked }: { space: HireSpace; job: HireJob; picked: string | null }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ people: PersonCard[]; total: number } | null>(null);
  const [error, setError] = useState("");
  const { actions, state } = space;
  const approved = state.company.status === "approved";

  useEffect(() => {
    if (!approved) return;
    let current = true;
    const wait = setTimeout(async () => {
      const r = await actions.people(job.id, text).catch(() => ({ error: "The list could not be loaded. Check your connection and try again." }));
      if (!current) return;
      if (failed(r)) setError(r.error);
      else { setFound(r); setError(""); }
    }, text ? 250 : 0);
    return () => { current = false; clearTimeout(wait); };
  }, [actions, approved, job.id, text, state.invitesUsed]);

  if (!approved) return <div className="px-4 sm:px-6 lg:px-10"><Empty title="Opens when your company is approved">You will see people who said companies may find them, and who fit this job. We check each company first, to protect them.</Empty></div>;
  const open = found?.people.find((p) => p.person === picked) ?? found?.people[0];
  const left = Math.max(0, state.plan.invites - state.invitesUsed);
  return (
    <TwoSides label="People who fit" picked={!!picked} list={
      <>
        <div className="border-b border-line px-4 py-4 sm:px-6 lg:pl-10">
          <p className="text-stone" aria-live="polite">{found ? `${found.total} ${found.total === 1 ? "person fits" : "people fit"} and can work there.` : "Looking…"} {left} {left === 1 ? "invitation" : "invitations"} left.</p>
          <div className="relative mt-3">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-stone" aria-hidden />
            <input type="search" className="field pl-10" placeholder="Skill, job title or city" aria-label="Search people" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <div className="mt-2 flex flex-wrap gap-2">{job.skills.slice(0,6).map(skill=><button key={skill} className="chip min-h-10 text-sm" aria-pressed={skill===text} onClick={()=>setText(skill===text?"":skill)}>{skill}</button>)}</div>
        </div>
        {error && <p role="alert" className="px-4 py-3 text-trail sm:px-6 lg:pl-10">{error}</p>}
        <ul>{found?.people.map((p) => (
          <li key={p.person}>
            <Link href={jobLink(job.id, `&tab=find&person=${p.person}`)} scroll={false} aria-current={p.person === open?.person ? "true" : undefined} className="block border-b border-line px-4 py-3.5 hover:bg-snow aria-[current=true]:bg-lake-soft sm:px-6 lg:pl-10">
              <span className="block font-semibold">{headline(p)}</span>
              {p.years && <span className="block text-stone">{years(p)}</span>}
              <span className="mt-1 block text-[0.9375rem]"><Match matched={p.matched} asked={p.asked} /></span>
            </Link>
          </li>
        ))}</ul>
        {found?.people.length === 0 && <div className="px-4 sm:px-6 lg:pl-10"><Empty title={text ? "Nobody matches that" : "Nobody fits yet"}>{text ? "Try a broader word." : "More people join every week. Those who fit show up here."}</Empty></div>}
      </>
    }>
      {open && <Ask key={open.person} space={space} job={job} p={open} left={left} />}
    </TwoSides>
  );
}

function Ask({ space, job, p, left }: { space: HireSpace; job: HireJob; p: PersonCard; left: number }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <article className="max-w-[44rem]">
      <Link href={jobLink(job.id, "&tab=find")} scroll={false} className="btn btn-quiet -ml-3 lg:hidden"><ChevronLeft className="size-5" aria-hidden />Everyone who fits</Link>
      <h2 className="mt-2 text-[1.75rem] lg:mt-0">{headline(p)}</h2>
      <p className="mt-1 text-stone">You see their name, contact details and resume if they say yes.</p>
      <ul className="mt-6 grid gap-x-8 gap-y-2 sm:grid-cols-2">
        <Line icon={MapPin}>{[p.city, p.country && countryName(p.country)].filter(Boolean).join(", ") || "Place not given"}</Line>
        {p.years && <Line icon={Briefcase}>{years(p)}</Line>}
        {p.notice && <Line icon={Clock}>Can start after: {p.notice}</Line>}
      </ul>
      <Skills wanted={job.skills} has={p.skills} />
      <form className="mt-9" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await space.change(() => space.actions.invite(job.id, p.person, message), "Invitation sent. They are in your list now."); setBusy(false); }}>
        <label htmlFor={id} className="font-head text-xl font-semibold">Invite them to this job</label>
        <p className="text-stone">They get your message with the job, its pay and your company name.</p>
        <textarea id={id} rows={4} required minLength={20} maxLength={1000} className="field mt-2" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Why them? What would they work on first?" />
        <button className="btn btn-main mt-3" disabled={busy || left === 0 || !job.open || !job.live}><Send className="size-5" aria-hidden />{busy ? "Sending…" : "Send invitation"}</button>
        {left === 0 && <p className="mt-2 text-stone">You have used all your invitations for these 30 days.</p>}
        {(!job.open || !job.live) && <p className="mt-2 text-stone">This job has to be open and public first.</p>}
      </form>
    </article>
  );
}

