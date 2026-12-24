"use client";

import { Briefcase, CircleUser, Send, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Application } from "@/lib/types";
import type { Actions, Found, Me, SavedAnswer, Workspace as WS } from "./api";
import { Applications } from "./applications";
import { Jobs } from "./jobs";
import { Profile } from "./profile";
import { Mark } from "./ui";

const VIEWS = [
  { id: "jobs", label: "Jobs", icon: Briefcase },
  { id: "applications", label: "Applications", icon: Send },
  { id: "profile", label: "Profile", icon: SlidersHorizontal },
  { id: "account", label: "Account", icon: CircleUser },
] as const;
type View = (typeof VIEWS)[number]["id"];

type Props = {
  demo?: boolean;
  me: Me;
  found: Found;
  stages: Record<string, string>;
  applications: Application[];
  saved: SavedAnswer[];
  actions: Actions;
  account?: ReactNode;
};

export function Workspace({ demo = false, found, actions, account, ...initial }: Props) {
  const params = useSearchParams();
  const view = (VIEWS.some((v) => v.id === params.get("view")) ? params.get("view") : "jobs") as View;
  const [me, setMe] = useState(initial.me);
  const [stages, setStages] = useState(initial.stages);
  const [applications, setApplications] = useState(initial.applications);
  const [saved, setSaved] = useState(initial.saved);
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const say = useCallback((text: string) => {
    setMessage(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), 4000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const attempt = useCallback<WS["attempt"]>(
    async (run, done) => {
      try {
        await run();
        if (done) say(done);
        return true;
      } catch {
        say("That was not saved. Check your connection and try again.");
        return false;
      }
    },
    [say],
  );

  const ws = useMemo<WS>(
    () => ({
      demo, me, setMe, stages, applications, saved, setSaved, actions, say, attempt,
      async move(job, stage, done) {
        const before = { stages, applications };
        const now = new Date().toISOString();
        setStages((s) => {
          const next = { ...s };
          if (stage) next[job.id] = stage;
          else delete next[job.id];
          return next;
        });
        setApplications((list) => {
          const old = list.find((a) => a.job_id === job.id);
          const rest = list.filter((a) => a.job_id !== job.id);
          if (!stage || stage === "hidden") return rest;
          const sent = stage === "applied" || stage === "interview" || stage === "offer";
          return [{ job_open: true, note: "", url: job.url ?? "", ...old, job_id: job.id, company: job.company, domain: job.domain, title: job.title, stage, applied_at: old?.applied_at ?? (sent ? now : null), updated_at: now }, ...rest];
        });
        if (!(await attempt(() => actions.setStage(job.id, stage), done))) {
          setStages(before.stages);
          setApplications(before.applications);
        }
      },
      async setNote(jobId, note) {
        setApplications((list) => list.map((a) => (a.job_id === jobId ? { ...a, note } : a)));
        await attempt(() => actions.saveNote(jobId, note), "Note saved.");
      },
    }),
    [demo, me, stages, applications, saved, actions, say, attempt],
  );

  const waiting = applications.filter((a) => a.stage === "interview" || a.stage === "offer").length;

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <nav aria-label="Main" className="order-last sticky bottom-0 z-20 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:order-first md:top-0 md:h-dvh md:w-52 md:shrink-0 md:border-t-0 md:border-r md:px-3 md:py-6">
        <Link href="/" className="mb-8 hidden items-center gap-2.5 px-3 font-head text-2xl font-semibold md:flex">
          <Mark /> Ascend
        </Link>
        <ul className="flex md:flex-col md:gap-1">
          {VIEWS.filter((v) => v.id !== "account" || account).map(({ id, label, icon: Icon }) => (
            <li key={id} className="flex-1">
              <Link
                href={`?view=${id}`}
                scroll
                aria-current={view === id ? "page" : undefined}
                className="flex flex-col items-center gap-0.5 rounded-lg px-1 py-2 text-[0.8125rem] text-stone hover:text-ink aria-[current=page]:text-lake md:flex-row md:gap-3 md:px-3 md:py-2.5 md:text-base md:hover:bg-snow md:aria-[current=page]:bg-lake-soft md:aria-[current=page]:font-medium md:aria-[current=page]:text-lake-deep"
              >
                <Icon className="size-[1.35rem]" aria-hidden />
                <span>{label}</span>
                {id === "applications" && waiting > 0 && (
                  <span className="hidden rounded-full bg-trail px-2 text-sm font-medium text-paper md:ml-auto md:inline" title={`${waiting} waiting for you`}>{waiting}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
        {demo && (
          <div className="mt-8 hidden px-3 text-[0.9375rem] text-stone md:block">
            <p>This is a demo with a made-up person. Nothing is saved or sent.</p>
            <Link href="/auth/sign-up" className="link mt-3 inline-block font-medium">Create your account</Link>
          </div>
        )}
      </nav>
      <main className="min-w-0 flex-1">
        {demo && (
          <p className="flex flex-wrap justify-between gap-x-4 border-b border-line bg-snow px-4 py-2 text-[0.9375rem] md:hidden">
            Demo with a made-up person. <Link href="/auth/sign-up" className="link font-medium">Create your account</Link>
          </p>
        )}
        {view === "jobs" && <Jobs ws={ws} first={found} />}
        {view === "applications" && <Applications ws={ws} />}
        {view === "profile" && <Profile ws={ws} />}
        {view === "account" && account}
      </main>
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 md:bottom-6">
        {message && <p className="rise rounded-lg bg-ink px-4 py-2.5 font-medium text-paper">{message}</p>}
      </div>
    </div>
  );
}
