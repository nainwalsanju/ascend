"use client";

import { Search as SearchIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { COUNTRIES, ROLE_GROUPS, ROLES, type Role } from "@/lib/classify";
import { source } from "@/lib/workflow";
import { read, type Found } from "./api";
import { CompanyLogo, pay, place } from "./ui";

const BY_NAME = Object.entries(COUNTRIES).sort((a, b) => a[1].name.localeCompare(b[1].name));

/** The product on the front page: say what you do and where you can work, and see today's real open jobs. */
export function Finder({ first }: { first: Found }) {
  const [text, setText] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [country, setCountry] = useState("IN");
  const [found, setFound] = useState(first);
  const [state, setState] = useState("");
  const shown = useRef("||IN");

  useEffect(() => {
    const wanted = `${text.trim()}|${role}|${country}`;
    if (shown.current === wanted) return;
    const abort = new AbortController();
    const wait = setTimeout(() => {
      read<Found>(`/api/jobs?${new URLSearchParams({ roles: role, workIn: country, skills: "", text: text.trim() })}`, abort.signal).then(
        (f) => { setFound(f); setState(""); shown.current = wanted; },
        (err) => { if (!abort.signal.aborted) setState(err.message); },
      );
    }, 250);
    return () => { clearTimeout(wait); abort.abort(); };
  }, [text, role, country]);

  return (
    <section aria-label="Search open jobs">
      <div className="grid gap-2.5 sm:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-stone" aria-hidden />
          <input type="search" className="field min-h-13 pl-11 text-lg" placeholder="Job title, company or city" aria-label="Job title, company or city" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <select className="field min-h-13 sm:w-56" aria-label="Kind of work" value={role} onChange={(e) => setRole(e.target.value as Role | "")}>
          <option value="">Any kind of work</option>
          {ROLE_GROUPS.map((g) => <optgroup key={g.name} label={g.name}>{g.roles.map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</optgroup>)}
        </select>
        <select className="field min-h-13 sm:w-44" aria-label="Country you can work in" value={country} onChange={(e) => setCountry(e.target.value)}>
          {BY_NAME.map(([c, { name }]) => <option key={c} value={c}>{name}</option>)}
        </select>
      </div>
      {state ? <p role="alert" className="mt-5 text-trail">{state}</p> : (
        <p className="mt-5 text-lg" aria-live="polite"><strong className="font-semibold">{found.total.toLocaleString("en")}</strong> open {found.total === 1 ? "job" : "jobs"} you could take from {COUNTRIES[country].name}</p>
      )}
      <ul className="mt-3 divide-y divide-line border-y border-line bg-paper">
        {found.jobs.slice(0, 6).map((job) => (
          <li key={job.id}>
            <Link href={`/demo?view=jobs&job=${encodeURIComponent(job.id)}`} prefetch={false} className="flex items-center gap-4 py-3.5 hover:bg-snow sm:px-2">
              <CompanyLogo domain={job.domain} name={job.company} />
              <span className="min-w-0 flex-1">
                <span className="block leading-snug font-semibold">{job.title}</span>
                <span className="block text-stone">{job.company}, {place(job)} · {source(job.id)[0]}</span>
              </span>
              {pay(job) && <span className="hidden shrink-0 text-stone sm:block">{pay(job)}</span>}
            </Link>
          </li>
        ))}
        {found.total === 0 && <li className="py-8 text-stone">None today. Try a shorter word, another kind of work, or a different country.</li>}
      </ul>
      {found.jobs.slice(0, 6).some((job) => job.id.startsWith("himalayas:")) && (
        <p className="mt-2 text-sm text-stone">Includes remote jobs from <a className="link" href="https://himalayas.app">Himalayas</a>.</p>
      )}
    </section>
  );
}
