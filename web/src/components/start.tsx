"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import * as actions from "@/app/app/actions";
import type { Me } from "./api";
import { Findable, ResumeBox, SearchBox, SkillsBox } from "./profile";
import { Mark } from "./ui";

/** First visit: three steps, in order, then the job list. */
export function Start({ me: initial }: { me: Me }) {
  const router = useRouter();
  const [me, setMe] = useState(initial);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const attempt = async (run: () => Promise<unknown>) => {
    try { await run(); return true; } catch { setMessage("That was not saved. Check your connection and try again."); return false; }
  };
  const ready = me.search.workIn.length > 0 && me.skills.length > 0;
  // the country on the resume is a good first guess for where they can work; it stays easy to change
  const read = (next: Me) => setMe(next.search.workIn.length === 0 && next.facts.country ? { ...next, search: { ...next.search, workIn: [next.facts.country] } } : next);

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10">
      <p className="mb-10 flex items-center gap-2.5 font-head text-2xl font-semibold"><Mark /> Ascend</p>
      <h1 className="text-4xl">Three things, then your jobs</h1>
      <ol className="mt-10 space-y-12">
        <Step n={1} title="Your resume" hint="Ascend reads your skills and contact details from it. You can skip this and pick skills yourself.">
          <ResumeBox ws={{ demo: false, me, setMe: read, actions, say: setMessage }} />
        </Step>
        <Step n={2} title="Your skills" hint={me.skills.length ? "Remove any that are wrong and add what is missing." : "Add the ones you use at work."}>
          <SkillsBox ws={{ me, setMe, attempt, actions }} />
        </Step>
        <Step n={3} title="What you want"><SearchBox me={me} onChange={(search) => setMe({ ...me, search })} /></Step>
      </ol>
      <div className="mt-12 border-t border-line pt-6"><Findable ws={{ me, setMe, attempt, actions }} /></div>
      <div className="mt-6 pt-2">
        <button className="btn btn-main" disabled={!ready || busy} onClick={async () => { setBusy(true); if (await attempt(() => actions.saveSearch(me.search))) router.refresh(); else setBusy(false); }}>{busy ? "Finding your jobs…" : "Show my jobs"}</button>
        {!ready && <p className="mt-3 text-stone">Add at least one skill and one country to go on.</p>}
        <p role="status" className="mt-3">{message}</p>
      </div>
    </main>
  );
}

const Step = ({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) => (
  <li className="grid gap-x-5 sm:grid-cols-[2.5rem_1fr]">
    <span aria-hidden className="hidden size-10 place-items-center rounded-full border border-lake font-head text-lg font-semibold text-lake sm:grid">{n}</span>
    <div className="min-w-0"><h2 className="pt-1 text-2xl">{title}</h2>{hint && <p className="mt-1 text-stone">{hint}</p>}<div className="mt-4">{children}</div></div>
  </li>
);
