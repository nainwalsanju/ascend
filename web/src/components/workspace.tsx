"use client";

import { CandidateTasks } from "./tasks";
import { ListChecks, Briefcase, CalendarDays, CircleUser, MessagesSquare, Send, SlidersHorizontal } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { Invitation } from "@/lib/hire-types";
import type { Application } from "@/lib/types";
import type { Actions, Found, Me, SavedAnswer, Workspace as WS } from "./api";
import { Applications } from "./applications";
import { ActivityBoard } from "./activity-board";
import { Jobs } from "./jobs";
import { Profile } from "./profile";
import { Shell, useSay } from "./shell";

const VIEWS = [
  { id: "jobs", label: "Jobs", icon: Briefcase },
  { id:"tasks", label:"Tasks", icon:ListChecks },
  { id: "applications", label: "Applications", short: "Apply", icon: Send },
  { id: "schedule", label: "Schedule", short: "Plan", icon: CalendarDays },
  { id: "messages", label: "Messages", short: "Inbox", icon: MessagesSquare },
  { id: "profile", label: "Profile", icon: SlidersHorizontal },
  { id: "account", label: "Account", short: "Me", icon: CircleUser },
] as const;
type View = (typeof VIEWS)[number]["id"];

type Props = {
  demo?: boolean;
  me: Me;
  found: Found;
  stages: Record<string, string>;
  applications: Application[];
  saved: SavedAnswer[];
  invitations?: Invitation[];
  actions: Actions;
  account?: ReactNode;
};

export function Workspace({ demo = false, found, actions, account, ...initial }: Props) {
  const params = useSearchParams();
  const views = VIEWS.filter(v => (v.id !== "account" || account) && (!demo || (v.id !== "tasks" && v.id !== "schedule" && v.id !== "messages")));
  const view = (views.some((v) => v.id === params.get("view")) ? params.get("view") : !demo && !params.has("job") && (initial.applications.length || initial.invitations?.length) ? "tasks" : "jobs") as View;
  const [me, setMe] = useState(initial.me);
  const [stages, setStages] = useState(initial.stages);
  const [applications, setApplications] = useState(initial.applications);
  const [saved, setSaved] = useState(initial.saved);
  const [invitations, setInvitations] = useState(initial.invitations ?? []);
  const [message, say] = useSay();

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
      demo, me, setMe, stages, applications, saved, setSaved, actions, say, attempt, invitations, setInvitations,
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
          return [{ job_open: true, note: "", url: job.url ?? "", their_stage: null, their_date: null, ...old, job_id: job.id, company: job.company, domain: job.domain, title: job.title, stage, applied_at: old?.applied_at ?? (sent ? now : null), updated_at: now }, ...rest];
        });
        if (!(await attempt(() => actions.setStage(job.id, stage), done))) {
          setStages(before.stages);
          setApplications(before.applications);
        }
      },
      sent(job) {
        const now = new Date().toISOString();
        setStages((s) => ({ ...s, [job.id]: "applied" }));
        setApplications((list) => [{ job_open: true, note: "", ...list.find((a) => a.job_id === job.id), job_id: job.id, company: job.company, domain: job.domain, title: job.title, url: job.url ?? "", stage: "applied", applied_at: now, updated_at: now, their_stage: "new", their_date: now }, ...list.filter((a) => a.job_id !== job.id)]);
        setInvitations((list) => list.filter((i) => i.job_id !== job.id));
        say(`Sent to ${job.company}.`);
      },
      async takeBack(jobId) {
        if (!(await attempt(() => actions.withdraw(jobId), "Taken back. The company can no longer see it."))) return;
        setStages((s) => ({ ...s, [jobId]: "closed" }));
        setApplications((list) => list.map((a) => (a.job_id === jobId ? { ...a, stage: "closed",assessment:null,meeting:null, their_stage: null, their_date: null } : a)));
      },
      async setNote(jobId, note) {
        setApplications((list) => list.map((a) => (a.job_id === jobId ? { ...a, note } : a)));
        await attempt(() => actions.saveNote(jobId, note), "Note saved.");
      },
    }),
    [demo, me, stages, applications, saved, actions, say, attempt, invitations],
  );

  const waiting = applications.filter((a) => a.their_stage === "interview" || a.stage === "interview" || a.stage === "offer" || a.assessment?.status==="pending").length + invitations.length;

  return (
    <Shell
      view={view}
      message={message}
      views={views.map((v) => ({ ...v, count: v.id === (demo?"applications":"tasks") ? waiting : 0, countLabel: "waiting for you" }))}
      demo={demo ? { text: "This is a demo with a made-up person. Nothing is saved or sent.", short: "Demo with a made-up person.", href: "/auth/sign-up", action: "Create your account" } : undefined}
      other={{ text: "Looking for people to hire?", href: demo ? "/demo/hire" : "/hire", action: "Post a job" }}
    >
      {view === "jobs" && <Jobs ws={ws} first={found} />}
      {view==="tasks" && <CandidateTasks ws={ws}/>}
      {view === "applications" && <Applications key={params.get("job")} ws={ws} />}
      {(view === "schedule" || view === "messages") && <ActivityBoard key={view} ws={ws} messages={view==="messages"} />}
      {view === "profile" && <Profile ws={ws} />}
      {view === "account" && account}
    </Shell>
  );
}
