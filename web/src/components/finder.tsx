"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { COUNTRIES, ROLES, type Role } from "@/lib/classify";
import { read, type Found } from "./api";
import { CompanyLogo, pay, place } from "./ui";

const PICK: Role[] = ["backend", "frontend", "fullstack", "ai", "platform", "data", "mobile", "security"];
const BY_NAME = Object.entries(COUNTRIES).sort((a, b) => a[1].name.localeCompare(b[1].name));

/** The product on the front page: pick your work and country, see today's real open jobs. */
export function Finder({ first }: { first: Found }) {
  const [role, setRole] = useState<Role>("backend");
  const [country, setCountry] = useState("IN");
  const [found, setFound] = useState(first);
  const [state, setState] = useState("");
  const shown = useRef("backend IN");

  useEffect(() => {
    const wanted = `${role} ${country}`;
    if (shown.current === wanted) return;
    const abort = new AbortController();
    read<Found>(`/api/jobs?${new URLSearchParams({ roles: role, workIn: country, skills: "" })}`, abort.signal).then(
      (f) => { setFound(f); setState(""); shown.current = wanted; },
      (err) => { if (!abort.signal.aborted) setState(err.message); },
    );
    return () => abort.abort();
  }, [role, country]);

  return (
    <section aria-label="Open jobs right now">
      <div className="flex flex-wrap items-center gap-2">
        {PICK.map((r) => <button key={r} type="button" className="chip" aria-pressed={role === r} onClick={() => setRole(r)}>{ROLES[r]}</button>)}
      </div>
      <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-lg">
        <span aria-live="polite"><strong className="font-semibold">{found.total.toLocaleString("en")}</strong> open {found.total === 1 ? "job" : "jobs"} you could take from</span>
        <select className="field w-auto" aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)}>
          {BY_NAME.map(([c, { name }]) => <option key={c} value={c}>{name}</option>)}
        </select>
      </p>
      {state && <p role="alert" className="mt-3 text-trail">{state}</p>}
      <ul className="mt-4 divide-y divide-line border-y border-line">
        {found.jobs.slice(0, 5).map((job) => (
          <li key={job.id}>
            <Link href={`/demo?view=jobs&job=${encodeURIComponent(job.id)}`} prefetch={false} className="flex items-center gap-4 py-4 hover:bg-snow sm:px-2">
              <CompanyLogo domain={job.domain} name={job.company} />
              <span className="min-w-0 flex-1">
                <span className="block leading-snug font-semibold">{job.title}</span>
                <span className="block text-stone">{job.company}, {place(job)}</span>
              </span>
              {pay(job) && <span className="hidden shrink-0 text-stone sm:block">{pay(job)}</span>}
            </Link>
          </li>
        ))}
        {found.total === 0 && <li className="py-8 text-stone">None today. Try another kind of work, or a different country.</li>}
      </ul>
    </section>
  );
}
