"use client";

import { ChevronLeft, Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { LEVELS, ROLE_GROUPS, ROLES, type Role } from "@/lib/classify";
import { EMPLOYMENT, WORKPLACE, type HireJob, type JobInput } from "@/lib/hire-types";
import { findSkills, SKILLS } from "@/lib/skills";
import type { HireSpace } from "./hire";
import { BY_NAME } from "./hire-company";

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD"];
type Draft = Omit<JobInput, "pay_min" | "pay_max" | "role"> & { role: Role | ""; pay_min: string; pay_max: string };

export function JobForm({ space, job }: { space: HireSpace; job?: HireJob }) {
  const router = useRouter();
  const { company } = space.state;
  const [d, setD] = useState<Draft>(job ? { ...job, role: job.roles[0], pay_min: String(job.pay_min), pay_max: String(job.pay_max) } : {
    title: "", description: "", role: "", level: "mid", employment: "full_time", city: company.city, country: company.country, workplace: "onsite", pay_min: "", pay_max: "", pay_currency: company.country === "IN" ? "INR" : "USD", pay_period: company.country === "IN" ? "month" : "year", skills: [], questions: [],
  });
  const [ownSkills, setOwnSkills] = useState(!!job); // until they change the list, it follows the text
  const [skill, setSkill] = useState("");
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  const set = (part: Partial<Draft>) => setD((x) => ({ ...x, ...part }));
  const skills = ownSkills ? d.skills : findSkills(`${d.title}\n${d.description}`).slice(0, 20);
  const back = job ? `?view=jobs&job=${encodeURIComponent(job.id)}` : "?view=jobs";
  const field = (key: string, label: string, children: React.ReactNode, hint?: string, wide = false) => (
    <div className={wide ? "sm:col-span-2" : ""}><label htmlFor={`${id}-${key}`} className="mb-1 block font-medium">{label}</label>{children}{hint && <p className="mt-1 text-[0.9375rem] text-stone">{hint}</p>}</div>
  );
  const pick = (key: "level" | "employment" | "workplace", options: Record<string, string>) => (
    <select id={`${id}-${key}`} className="field" value={d[key]} onChange={(e) => set({ [key]: e.target.value })}>{Object.entries(options).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>
  );
  const addSkill = () => {
    const name = SKILLS.find((s) => s.toLowerCase() === skill.trim().toLowerCase());
    if (!name) return setError(`Ascend does not know the skill “${skill.trim()}” yet. Pick one from the list, or mention it in the text.`);
    setError(""); setSkill(""); setOwnSkills(true); set({ skills: [...new Set([...skills, name])] });
  };

  return (
    <div className="max-w-3xl px-4 pt-3 pb-20 sm:px-6 lg:px-10">
      <Link href={back} className="btn btn-quiet -ml-3"><ChevronLeft className="size-5" aria-hidden />Back</Link>
      <h1 className="mt-1 text-3xl">{job ? "Change this job" : "Post a job"}</h1>
      <form className="mt-7" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        const input: JobInput = { ...d, role: d.role as Role, skills, pay_min: Number(d.pay_min), pay_max: Number(d.pay_max || d.pay_min) };
        const r = await space.actions.saveJob(input, job?.id).catch(() => ({ error: "That was not saved. Check your connection and try again." }));
        setBusy(false);
        if ("error" in r) return setError(r.error);
        await space.change(async () => r, job ? "Job saved." : r.jobs[0]?.held ? "Saved. We take a look before it goes public." : company.status === "approved" ? "Your job is public." : "Saved. It goes public once your company is approved.");
        const known = new Set(space.state.jobs.map((j) => j.id));
        router.push(`?view=jobs&job=${encodeURIComponent(job?.id ?? r.jobs.find((j) => !known.has(j.id))?.id ?? "")}`);
      }}>
        <div className="grid gap-5 sm:grid-cols-2">
          {field("title", "Job title", <input id={`${id}-title`} className="field" required maxLength={100} value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="Store manager" />, "The words people search for. Leave out codes and capitals.", true)}
          {field("role", "Kind of work", (
            <select id={`${id}-role`} className="field" required value={d.role} onChange={(e) => set({ role: e.target.value as Role })}>
              <option value="">Choose one</option>
              {ROLE_GROUPS.map((g) => <optgroup key={g.name} label={g.name}>{g.roles.map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</optgroup>)}
            </select>
          ))}
          {field("level", "Level", pick("level", LEVELS))}
          {field("employment", "Hours", pick("employment", EMPLOYMENT))}
          {field("workplace", "Where they work", pick("workplace", WORKPLACE))}
          {field("city", "City", <input id={`${id}-city`} className="field" required maxLength={60} value={d.city} onChange={(e) => set({ city: e.target.value })} />)}
          {field("country", "Country", <select id={`${id}-country`} className="field" required value={d.country} onChange={(e) => set({ country: e.target.value })}>{BY_NAME.map(([c, { name }]) => <option key={c} value={c}>{name}</option>)}</select>, d.workplace === "remote" ? "People who can work in this country see the job." : undefined)}
        </div>

        <fieldset className="mt-8">
          <legend className="font-medium">Pay</legend>
          <p className="text-stone">Always shown. People skip jobs that hide it.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <select className="field w-auto" aria-label="Currency" value={d.pay_currency} onChange={(e) => set({ pay_currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
            <input className="field w-32" type="number" min={1} required inputMode="numeric" aria-label="Lowest pay" placeholder={d.pay_period === "month" ? "25000" : "600000"} value={d.pay_min} onChange={(e) => set({ pay_min: e.target.value })} />
            <span>to</span>
            <input className="field w-32" type="number" min={1} inputMode="numeric" aria-label="Highest pay" placeholder={d.pay_period === "month" ? "32000" : "900000"} value={d.pay_max} onChange={(e) => set({ pay_max: e.target.value })} />
            <select className="field w-auto" aria-label="Pay is per" value={d.pay_period} onChange={(e) => set({ pay_period: e.target.value as "month" | "year" })}><option value="month">a month</option><option value="year">a year</option></select>
          </div>
        </fieldset>

        <div className="mt-8">{field("description", "About the job", <textarea id={`${id}-description`} className="field" rows={11} required minLength={120} maxLength={8000} value={d.description} onChange={(e) => set({ description: e.target.value })} placeholder={"What will they do in a normal week?\nWhat do they need to know already, and what can they learn with you?\nWhen do they work, and with whom?"} />)}</div>

        <section className="mt-8">
          <h2 className="text-xl">Skills to match on</h2>
          <p className="text-stone">{ownSkills ? "People are ranked by how many of these they have." : "Read from your text as you write. Remove what is not essential."}</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {skills.map((s) => <li key={s} className="chip pr-1.5">{s}<button type="button" className="grid size-7 place-items-center rounded-full text-stone hover:bg-snow hover:text-ink" aria-label={`Remove ${s}`} onClick={() => { setOwnSkills(true); set({ skills: skills.filter((x) => x !== s) }); }}><X className="size-4" /></button></li>)}
            {skills.length === 0 && <li className="text-stone">None found yet.</li>}
          </ul>
          <div className="mt-3 flex max-w-sm gap-2">
            <input className="field" list={`${id}-skills`} aria-label="Add a skill" placeholder="Add a skill" value={skill} onChange={(e) => setSkill(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (skill.trim()) addSkill(); } }} />
            <datalist id={`${id}-skills`}>{SKILLS.filter((s) => !skills.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>
            <button type="button" className="btn" onClick={() => skill.trim() && addSkill()}>Add</button>
          </div>
        </section>

        <section className="mt-8">
          <h2 className="text-xl">Questions for people who apply</h2>
          <p className="text-stone">Up to five, and none is fine. Their name, contact details, skills and resume come with every application.</p>
          <ul className="mt-3 space-y-2">{d.questions.map((q) => <li key={q} className="flex items-center gap-2"><span className="min-w-0 flex-1">{q}</span><button type="button" className="btn btn-icon btn-quiet" aria-label={`Remove the question ${q}`} onClick={() => set({ questions: d.questions.filter((x) => x !== q) })}><X className="size-5" /></button></li>)}</ul>
          {d.questions.length < 5 && <div className="mt-2 flex gap-2">
            <input className="field" maxLength={200} aria-label="Add a question" placeholder="Which shifts can you work?" value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (question.trim()) { set({ questions: [...new Set([...d.questions, question.trim()])] }); setQuestion(""); } } }} />
            <button type="button" className="btn" onClick={() => { if (question.trim()) { set({ questions: [...new Set([...d.questions, question.trim()])] }); setQuestion(""); } }}><Plus className="size-5" aria-hidden />Add</button>
          </div>}
        </section>

        {error && <p role="alert" className="mt-6 text-trail">{error}</p>}
        <div className="mt-8 border-t border-line pt-5"><button className="btn btn-main" disabled={busy}>{busy ? "Saving…" : job ? "Save changes" : "Post this job"}</button>{!job && <p className="mt-2 text-stone">It stays open for 30 days. You can close it or open it again at any time.</p>}</div>
      </form>
    </div>
  );
}
