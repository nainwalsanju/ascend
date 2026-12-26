"use client";

import { FileText, Trash2, X } from "lucide-react";
import { useId, useState } from "react";
import { COUNTRIES, LEVELS, ROLE_GROUPS, ROLES, type Level, type Role } from "@/lib/classify";
import { SKILLS } from "@/lib/skills";
import { FACTS, type FactKey, type Search } from "@/lib/types";
import type { Me, Workspace } from "./api";
import { countryName } from "./ui";

const BY_NAME = Object.entries(COUNTRIES).sort((a, b) => a[1].name.localeCompare(b[1].name));

export function Profile({ ws }: { ws: Workspace }) {
  const [round, setRound] = useState(0); // a new resume can fill in blanks, so the form starts again from the saved values
  return (
    <div className="max-w-3xl px-4 pt-5 pb-16 sm:px-6 lg:px-10">
      <h1 className="text-3xl">Your profile</h1>
      <Section title="Resume" hint="A PDF with selectable text. Ascend reads your skills and contact details from it. The file itself goes only to companies you apply to, or say yes to, on Ascend.">
        <ResumeBox ws={ws} onRead={() => setRound(round + 1)} />
      </Section>
      <Section title="Skills" hint="Used to rank your jobs."><SkillsBox ws={ws} /></Section>
      <Section id="search" title="What you want"><SearchBox me={ws.me} onChange={(search) => {
        const before = ws.me;
        ws.setMe({ ...ws.me, search });
        ws.attempt(() => ws.actions.saveSearch(search)).then((ok) => ok || ws.setMe(before));
      }} /></Section>
      <Section title="Let companies find you"><Findable ws={ws} /></Section>
      <Section title="About you" hint="Application forms ask for these again and again. Leave out anything you would rather type yourself."><FactsForm key={round} ws={ws} /></Section>
      {ws.saved.length > 0 && (
        <Section title="Saved answers" hint="Used when a form asks the same question.">
          <ul className="divide-y divide-line border-y border-line">
            {ws.saved.map((s) => (
              <li key={s.qkey} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1"><p className="text-stone">{s.question}</p><p className="font-medium whitespace-pre-line">{s.answer}</p></div>
                <button className="btn btn-icon btn-quiet" aria-label={`Remove the answer to ${s.question}`} title="Remove" onClick={async () => {
                  const before = ws.saved;
                  ws.setSaved(before.filter((x) => x.qkey !== s.qkey));
                  if (!(await ws.attempt(() => ws.actions.forgetAnswer(s.qkey), "Answer removed."))) ws.setSaved(before);
                }}><Trash2 className="size-5" /></button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

/** Off until the person turns it on. Says exactly what a company sees before and after a yes. */
export function Findable({ ws }: { ws: Pick<Workspace, "me" | "setMe" | "attempt" | "actions"> }) {
  const { me } = ws;
  const { current_title: title, city, years } = me.facts;
  return (
    <div>
      <label className="flex max-w-[60ch] items-start gap-3">
        <input type="checkbox" className="mt-1 size-5 shrink-0 accent-lake" checked={me.open_to_work} onChange={async (e) => {
          const open = e.target.checked;
          ws.setMe({ ...me, open_to_work: open });
          if (!(await ws.attempt(() => ws.actions.setOpenToWork(open), open ? "Companies can find you now." : "Companies can no longer find you."))) ws.setMe(me);
        }} />
        <span><span className="font-medium">Companies that are hiring can find me and ask</span><span className="block text-stone">They see your job title, city, years of experience, notice period and skills. Not your name, contact details, current company, pay or resume. Those are sent only if you say yes to a company.</span></span>
      </label>
      {me.open_to_work && <p className="mt-3 rounded-lg bg-snow px-4 py-3">They see: <strong className="font-semibold">{[title || "Open to work", city && `in ${city}`].filter(Boolean).join(" ")}</strong>{years ? `, ${years} years of experience` : ""}, {me.skills.length} skills.{!title && " Add your job title below, or most companies will skip you."}</p>}
    </div>
  );
}

const Section = ({ id, title, hint, children }: { id?: string; title: string; hint?: string; children: React.ReactNode }) => (
  <section id={id} className="mt-11">
    <h2 className="text-2xl">{title}</h2>
    {hint && <p className="mt-1 max-w-[60ch] text-stone">{hint}</p>}
    <div className="mt-4">{children}</div>
  </section>
);

export function ResumeBox({ ws, onRead }: { ws: Pick<Workspace, "demo" | "me" | "setMe" | "actions" | "say">; onRead?: () => void }) {
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <div>
      {ws.me.resume_name && <p className="mb-3 flex items-center gap-2 font-medium"><FileText className="size-5 text-stone" aria-hidden />{ws.me.resume_name}</p>}
      {ws.demo ? <p className="text-stone">Uploading is switched off in the demo.</p> : (
        <>
          <label htmlFor={id} className={`btn ${busy ? "opacity-55" : ""} focus-within:outline-2 focus-within:outline-lake`}>
            {busy ? "Reading your resume…" : ws.me.resume_name ? "Replace it" : "Choose your resume PDF"}
            <input id={id} type="file" accept="application/pdf,.pdf" className="sr-only" disabled={busy} onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (file.size > 4 * 1024 * 1024) return setState("That PDF is larger than 4 MB. Export a smaller one and try again.");
              setBusy(true);
              setState("");
              const form = new FormData();
              form.set("resume", file);
              const result = await ws.actions.uploadResume(form).catch(() => ({ error: "The upload did not finish. Check your connection and try again." }));
              setBusy(false);
              if ("error" in result) return setState(result.error);
              const { facts, search, skills, resume_name, open_to_work } = result.person;
              ws.setMe({ facts, search, skills, resume_name, open_to_work });
              onRead?.();
              ws.say(`Resume read. ${skills.length} skills found.`);
            }} />
          </label>
          {state && <p role="alert" className="mt-3 text-trail">{state}</p>}
        </>
      )}
    </div>
  );
}

export function SkillsBox({ ws }: { ws: Pick<Workspace, "me" | "setMe" | "attempt" | "actions"> }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const id = useId();
  const save = async (skills: string[]) => {
    const before = ws.me;
    ws.setMe({ ...before, skills });
    if (!(await ws.attempt(() => ws.actions.saveSkills(skills)))) ws.setMe(before);
  };
  const add = () => {
    const name = SKILLS.find((s) => s.toLowerCase() === text.trim().toLowerCase());
    if (!name) return setError(`Ascend does not look for “${text.trim()}” in job posts yet. Pick one from the list.`);
    setError("");
    setText("");
    if (!ws.me.skills.includes(name)) save([...ws.me.skills, name]);
  };
  return (
    <div>
      <ul className="flex flex-wrap gap-2">
        {ws.me.skills.map((s) => (
          <li key={s} className="chip pr-1.5">{s}<button className="grid size-7 place-items-center rounded-full text-stone hover:bg-snow hover:text-ink" aria-label={`Remove ${s}`} onClick={() => save(ws.me.skills.filter((x) => x !== s))}><X className="size-4" /></button></li>
        ))}
      </ul>
      <form className="mt-4 flex max-w-sm gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add(); }}>
        <input className="field" list={id} aria-label="Add a skill" placeholder="Add a skill" value={text} onChange={(e) => setText(e.target.value)} />
        <datalist id={id}>{SKILLS.filter((s) => !ws.me.skills.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>
        <button className="btn">Add</button>
      </form>
      {error && <p role="alert" className="mt-2 text-trail">{error}</p>}
    </div>
  );
}

export function SearchBox({ me, onChange }: { me: Me; onChange: (s: Search) => void }) {
  const { search } = me;
  const id = useId();
  const flip = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <div className="space-y-7">
      <fieldset>
        <legend className="font-medium">Where can you work without a visa?</legend>
        <p className="text-stone">You see jobs in these countries, and remote jobs open to any country.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {search.workIn.map((c) => (
            <span key={c} className="chip pr-1.5">{countryName(c)}<button type="button" className="grid size-7 place-items-center rounded-full text-stone hover:bg-snow hover:text-ink" aria-label={`Remove ${countryName(c)}`} onClick={() => onChange({ ...search, workIn: search.workIn.filter((x) => x !== c) })}><X className="size-4" /></button></span>
          ))}
          <select id={id} aria-label="Add a country" className="field w-auto" value="" onChange={(e) => e.target.value && onChange({ ...search, workIn: flip(search.workIn, e.target.value) })}>
            <option value="">Add a country</option>
            {BY_NAME.filter(([c]) => !search.workIn.includes(c)).map(([c, { name }]) => <option key={c} value={c}>{name}</option>)}
          </select>
        </div>
      </fieldset>
      <fieldset>
        <legend className="font-medium">Kind of work</legend>
        <p className="text-stone">Choose none to see all of it.</p>
        {ROLE_GROUPS.map((g) => (
          <div key={g.name} role="group" aria-label={g.name} className="mt-4">
            <p className="text-stone" aria-hidden>{g.name}</p>
            <div className="mt-1.5 flex flex-wrap gap-2">{g.roles.map((r) => <label key={r} className="chip"><input type="checkbox" className="sr-only" checked={search.roles.includes(r)} onChange={() => onChange({ ...search, roles: flip<Role>(search.roles, r) })} />{ROLES[r]}</label>)}</div>
          </div>
        ))}
      </fieldset>
      <Choices legend="Level" options={LEVELS} value={search.levels} onChange={(v) => onChange({ ...search, levels: flip<Level>(search.levels, v) })} />
      <label className="flex items-center gap-3 font-medium"><input type="checkbox" className="size-5 accent-lake" checked={search.remoteOnly} onChange={(e) => onChange({ ...search, remoteOnly: e.target.checked })} />Only show remote jobs</label>
    </div>
  );
}

function Choices<T extends string>({ legend, hint, options, value, onChange }: { legend: string; hint?: string; options: Record<T, string>; value: T[]; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="font-medium">{legend}</legend>
      {hint && <p className="text-stone">{hint}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {(Object.entries(options) as [T, string][]).map(([key, name]) => (
          <label key={key} className="chip"><input type="checkbox" className="sr-only" checked={value.includes(key)} onChange={() => onChange(key)} />{name}</label>
        ))}
      </div>
    </fieldset>
  );
}

const HINTS: Partial<Record<FactKey, string>> = { notice: "30 days", start: "30 days after an offer", pay_home: "INR 30 lakh a year", pay_abroad: "USD 80,000 a year", relocate: "Yes, with visa support", phone: "+91 …" };
const TYPES: Partial<Record<FactKey, { type?: string; autoComplete?: string }>> = {
  first_name: { autoComplete: "given-name" }, last_name: { autoComplete: "family-name" }, email: { type: "email", autoComplete: "email" }, phone: { type: "tel", autoComplete: "tel" },
};

function FactsForm({ ws }: { ws: Workspace }) {
  const [facts, setFacts] = useState<Record<string, string>>(ws.me.facts as Record<string, string>);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const changed = (Object.keys(FACTS) as FactKey[]).some((k) => (facts[k] ?? "") !== (ws.me.facts[k] ?? ""));
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      if (await ws.attempt(() => ws.actions.saveFacts(facts), "Details saved.")) ws.setMe({ ...ws.me, facts });
      setBusy(false);
    }}>
      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        {(Object.entries(FACTS) as [FactKey, string][]).map(([key, label]) => (
          <div key={key}>
            <label htmlFor={`${id}-${key}`} className="mb-1 block text-stone">{label}</label>
            {key === "country" ? (
              <select id={`${id}-${key}`} className="field" value={facts.country ?? ""} onChange={(e) => setFacts({ ...facts, country: e.target.value })}>
                <option value="">Choose one</option>
                {BY_NAME.map(([c, { name }]) => <option key={c} value={c}>{name}</option>)}
              </select>
            ) : (
              <input id={`${id}-${key}`} className="field" maxLength={300} placeholder={HINTS[key]} {...TYPES[key]} value={facts[key] ?? ""} onChange={(e) => setFacts({ ...facts, [key]: e.target.value })} />
            )}
          </div>
        ))}
      </div>
      <button className="btn btn-main mt-6" disabled={busy || !changed}>{busy ? "Saving…" : "Save details"}</button>
    </form>
  );
}
