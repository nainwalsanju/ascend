"use client";
import { source } from "@/lib/workflow";
import { Interview } from "./interview";

import { ExternalLink, NotebookPen } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { STAGES, type Application, type Stage } from "@/lib/types";
import type { Workspace } from "./api";
import { THEIR_STAGES } from "@/lib/hire-types";
import { Batch } from "./batch";
import { Invitations } from "./invitations";
import { StageSelect } from "./jobs";
import { ago, CompanyLogo, Empty } from "./ui";

// what needs the person comes first
const ORDER: Stage[] = ["offer", "interview", "applied", "saved", "closed"];
const HINT: Partial<Record<Stage, string>> = { applied: "Waiting to hear back.", saved: "Not sent yet." };

export function Applications({ ws }: { ws: Workspace }) {
  const list = ws.applications;
  return (
    <div className="max-w-4xl px-4 pt-5 pb-16 sm:px-6 lg:px-10">
      <h1 className="text-3xl">Your applications</h1>
      {!ws.demo && <div className="mt-3 flex flex-wrap gap-2">
        <Link className="btn" href="?view=schedule">View schedule</Link>
        <Link className="btn" href="?view=messages">Messages</Link>
      </div>}
      <Invitations ws={ws} />
      {!ws.demo && <Batch ws={ws} />}
      {list.length === 0 ? (
        <Empty title="Nothing here yet">
          <p>Save a job, or mark one as sent, and it shows up here so you can follow it to an answer.</p>
          <Link href="?view=jobs" className="btn btn-main mt-5">Look at your jobs</Link>
        </Empty>
      ) : (
        ORDER.map((stage) => {
          const rows = list.filter((a) => a.stage === stage);
          if (rows.length === 0) return null;
          return (
            <section key={stage} className="mt-9">
              <h2 className="text-xl">{STAGES[stage]} <span className="text-stone">{rows.length}</span></h2>
              {HINT[stage] && <p className="text-stone">{HINT[stage]}</p>}
              <ul className="mt-3 divide-y divide-line border-y border-line">{rows.map((a) => <Item key={a.job_id} a={a} ws={ws} />)}</ul>
            </section>
          );
        })
      )}
    </div>
  );
}

function Item({ a, ws }: { a: Application; ws: Workspace }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(a.note);
  const job = { id: a.job_id, company: a.company, domain: a.domain, title: a.title, url: a.url };
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <CompanyLogo domain={a.domain} name={a.company} />
        <div className="min-w-0 flex-1 basis-56">
          {a.job_open ? <Link href={`?view=jobs&job=${encodeURIComponent(a.job_id)}`} className="inline-block py-1 font-semibold hover:underline">{a.title}</Link> : <p className="font-semibold">{a.title}</p>}
          <p className="text-stone">
            {a.company} · {source(a.job_id)[0]}{a.applied_at ? `, sent ${ago(a.applied_at).toLowerCase()}` : ""}{!a.job_open && a.stage !== "closed" ? ". The post has been taken down." : ""}
          </p>
          {!ws.demo && a.stage !== "closed" && <Link className="link inline-block py-1 text-base" href={`?view=messages&job=${encodeURIComponent(a.job_id)}`}>Write a message</Link>}
          {a.meeting&&<Interview title={a.title+" at "+a.company} meeting={a.meeting}/>}
          {a.their_stage && <p className={a.their_stage === "no" || a.their_stage === "new" ? "text-stone" : "font-medium text-meadow"}>{a.their_stage === "new" ? `${a.company} has not answered yet.` : `${a.company}: ${THEIR_STAGES[a.their_stage]}${a.their_date ? `, ${ago(a.their_date).toLowerCase()}` : ""}`}</p>}
        </div>
        <div className="flex items-center gap-2">
          {a.their_stage && <button className="btn btn-quiet" onClick={() => ws.takeBack(a.job_id)}>Take back</button>}
          <StageSelect value={a.stage} label={`Stage for ${a.title} at ${a.company}`} onChange={(s) => ws.move(job, s, `Moved to ${STAGES[s]}.`)} />
          <button className="btn btn-icon" aria-expanded={open} aria-label={`Note for ${a.title}`} title={a.note ? "Your note" : "Add a note"} onClick={() => setOpen(!open)}><NotebookPen className={`size-5 ${a.note ? "text-lake" : ""}`} /></button>
          {a.url && <a className="btn btn-icon" href={a.url} target="_blank" rel="noopener noreferrer" aria-label={`Open the post at ${a.company}`} title="Open the post"><ExternalLink className="size-5" /></a>}
        </div>
      </div>
      {!open && a.note && <p className="mt-2 pl-15 whitespace-pre-line text-stone">{a.note}</p>}
      {open && (
        <form className="mt-3 sm:pl-15" onSubmit={async (e) => { e.preventDefault(); await ws.setNote(a.job_id, note.trim()); setOpen(false); }}>
          <label className="font-medium" htmlFor={id}>Note</label>
          <textarea id={id} rows={3} maxLength={4000} className="field mt-1.5" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Interview times, who you spoke to, what to ask" />
          <div className="mt-2 flex gap-2"><button className="btn btn-main">Save note</button><button type="button" className="btn btn-quiet" onClick={() => { setNote(a.note); setOpen(false); }}>Cancel</button></div>
        </form>
      )}
    </li>
  );
}
