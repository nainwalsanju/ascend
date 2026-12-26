"use client";

import { useState } from "react";
import { closeReport, decideCompany, decideJob } from "@/app/app/actions";
import type { Review as Queue } from "@/lib/hire";
import { ago, countryName } from "./ui";

/** Only the owner of the site sees this: who may post, posts that need a look, and what people reported. */
export function Review({ first }: { first: Queue }) {
  const [q, setQ] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = (work: () => Promise<Queue>) => async () => {
    setBusy(true);
    setError("");
    try { setQ(await work()); } catch { setError("That was not saved. Check your connection and try again."); }
    setBusy(false);
  };
  const waiting = q.companies.filter((c) => c.status === "waiting");
  const others = q.companies.filter((c) => c.status !== "waiting");
  const nothing = waiting.length + q.jobs.length + q.reports.length === 0;
  return (
    <section className="mt-11">
      <h2 className="text-2xl">Waiting for you</h2>
      <p className="mt-1 max-w-[65ch] text-stone">Look at the website and check that the company and the person are real before you approve. People here share their contact details with approved companies.</p>
      {error && <p role="alert" className="mt-3 text-trail">{error}</p>}
      {nothing && <p className="mt-4 text-lg">Nothing right now.</p>}
      <ul className="mt-4 divide-y divide-line border-line [&:not(:empty)]:border-y">
        {waiting.map((c) => (
          <li key={c.id} className="py-4">
            <p className="text-lg font-semibold">{c.name}</p>
            <p><a className="link" href={`https://${c.website}`} target="_blank" rel="noopener noreferrer nofollow">{c.website}</a>, {c.city}, {countryName(c.country)}. Joined {ago(c.created_at).toLowerCase()}, {c.jobs} {c.jobs === 1 ? "job" : "jobs"} written.</p>
            <p className={c.same_domain ? "text-meadow" : "text-trail"}>{c.email} {c.same_domain ? "is an address at that website." : "is not an address at that website, so check that they really work there."}</p>
            {c.about && <p className="mt-1 max-w-[65ch] whitespace-pre-line text-stone">{c.about}</p>}
            <div className="mt-3 flex gap-2.5"><button className="btn btn-main" disabled={busy} onClick={run(() => decideCompany(c.id, true))}>Approve {c.name}</button><button className="btn" disabled={busy} onClick={run(() => decideCompany(c.id, false))}>Refuse</button></div>
          </li>
        ))}
        {q.jobs.map((j) => (
          <li key={j.id} className="py-4">
            <p className="text-lg font-semibold">{j.title}, {j.company}</p>
            <p className="text-trail">{j.held}</p>
            <details className="mt-1"><summary className="link w-fit">Read the post</summary><p className="mt-2 max-w-[65ch] whitespace-pre-line">{j.description}</p></details>
            <div className="mt-3 flex gap-2.5"><button className="btn btn-main" disabled={busy} onClick={run(() => decideJob(j.id, true))}>Let it go public</button><button className="btn" disabled={busy} onClick={run(() => decideJob(j.id, false))}>Take it down</button></div>
          </li>
        ))}
        {q.reports.map((r) => (
          <li key={r.id} className="py-4">
            <p className="text-lg font-semibold">Reported: {r.title}, {r.company}</p>
            <p className="max-w-[65ch] whitespace-pre-line">{r.reason}</p>
            <div className="mt-3 flex flex-wrap gap-2.5"><button className="btn" disabled={busy} onClick={run(() => closeReport(r.id, false))}>The job is fine</button><button className="btn" disabled={busy} onClick={run(() => closeReport(r.id, true))}>Take the job down</button><button className="btn text-trail" disabled={busy} onClick={run(async () => { await closeReport(r.id, true); return decideCompany(r.company_id, false); })}>Block the company</button></div>
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <details className="mt-5">
          <summary className="link w-fit">{others.length} {others.length === 1 ? "company" : "companies"} already checked</summary>
          <ul className="mt-2 divide-y divide-line border-y border-line">{others.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span>{c.name}, {c.website}. <span className={c.status === "approved" ? "text-meadow" : "text-trail"}>{c.status === "approved" ? "Approved" : "Refused"}</span></span><button className="btn" disabled={busy} onClick={run(() => decideCompany(c.id, c.status !== "approved"))}>{c.status === "approved" ? "Block" : "Approve"}</button></li>
          ))}</ul>
        </details>
      )}
    </section>
  );
}
