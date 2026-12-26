"use client";

import Link from "next/link";
import { useState } from "react";
import type { Workspace } from "./api";
import { ago, CompanyLogo } from "./ui";

/** Companies that found this person and asked. They do not know who it is until the answer is yes. */
export function Invitations({ ws }: { ws: Workspace }) {
  const [busy, setBusy] = useState("");
  if (ws.invitations.length === 0) return null;
  return (
    <section className="mt-9">
      <h2 className="text-xl">Companies asking about you <span className="text-stone">{ws.invitations.length}</span></h2>
      <p className="max-w-[65ch] text-stone">They do not know your name yet. Open the job to read it and say yes, which sends them your details.</p>
      <ul className="mt-3 divide-y divide-line border-y border-line">
        {ws.invitations.map((i) => (
          <li key={i.id} className="py-5 sm:flex sm:gap-4">
            <CompanyLogo domain={i.domain} name={i.company} />
            <div className="mt-3 min-w-0 flex-1 sm:mt-0">
              <p className="font-semibold">{i.title}</p>
              <p className="text-stone">{i.company}, {i.website}. {ago(i.created_at)}</p>
              <p className="mt-2 max-w-[65ch] whitespace-pre-line">{i.message}</p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Link className="btn btn-main" href={`?view=jobs&job=${encodeURIComponent(i.job_id)}`}>Read the job</Link>
                <button className="btn btn-quiet" disabled={!!busy} onClick={async () => { setBusy(i.id); if (await ws.attempt(() => ws.actions.sayNo(i.job_id), `${i.company} will see a polite no.`)) ws.setInvitations(ws.invitations.filter((x) => x.id !== i.id)); setBusy(""); }}>No, thanks</button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
