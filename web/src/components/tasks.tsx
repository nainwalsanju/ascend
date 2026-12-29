"use client";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, CircleCheck, Clock3, ListChecks, ScanSearch, SlidersHorizontal, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { Workspace } from "./api";
import type { HireState } from "@/app/hire/state";
import { saveSettings, startSearch, taskData } from "@/app/app/workflow-actions";
import { runAfter } from "@/lib/activity";
import { source, sources, type Settings } from "@/lib/workflow";
import { LEVELS, ROLES } from "@/lib/classify";
import { ago, countryName } from "./ui";
import { Agenda, AssessmentPanel, PlanFields } from "./updates";
import { Interview } from "./interview";

type Data = Awaited<ReturnType<typeof taskData>>;
type Item = {
  group: "Check first" | "To do" | "Waiting";
  title: string;
  detail: string;
  action: string;
  href: string;
  id?: string;
  body?: ReactNode;
};
const groups = ["Check first", "To do", "Waiting"] as const;
function Queue({ items }: { items: Item[] }) {
  const [filter, set] = useState<string>("All");
  useEffect(() => {
    const jump = () => {
      if (location.hash.startsWith("#exercise-") || location.hash.startsWith("#work-")) {
        set("All");
        const target = location.hash.slice(1);
        requestAnimationFrame(() =>
          document.querySelectorAll<HTMLElement>("li[id]").forEach((row) => {
            if (encodeURIComponent(row.id) === target || row.id === target) row.scrollIntoView();
          }),
        );
      }
    };
    window.addEventListener("hashchange", jump);
    return () => window.removeEventListener("hashchange", jump);
  }, []);
  const visible = groups.filter((g) => filter === "All" || filter === g);
  return (
    <section className="min-w-0 flex-1" aria-label="Tasks">
      <div className="flex flex-wrap gap-2 border-b border-line pb-3">
        {["All", ...groups].map((g) => (
          <button
            key={g}
            className="min-h-11 rounded-lg px-3 text-base font-medium text-stone hover:bg-snow aria-pressed:bg-lake-soft aria-pressed:text-lake-deep"
            aria-pressed={g === filter}
            onClick={() => set(g)}
          >
            {g} <span className="tabular-nums">{items.filter((x) => g === "All" || x.group === g).length}</span>
          </button>
        ))}
      </div>
      {visible.map((group, i) => {
        const rows = items.filter((t) => t.group === group);
        const Icon = group === "Check first" ? TriangleAlert : group === "Waiting" ? Clock3 : ListChecks;
        return (
          rows.length > 0 && (
            <div key={i} className="mt-6">
              <h2 className="flex items-center gap-2 text-xl">
                <Icon className={"size-5 " + (group === "Check first" ? "text-trail" : "text-lake")} aria-hidden />
                {group}
              </h2>
              <ul className="divide-y divide-line">
                {rows.map((t, n) => (
                  <li id={t.id} key={t.href + n} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      <div className="min-w-0 flex-1 basis-60">
                        <p className="font-semibold">{t.title}</p>
                        <p className="text-base text-stone">{t.detail}</p>
                      </div>
                      <Link
                        href={t.href}
                        className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-lake hover:underline"
                      >
                        {t.action}
                        <ArrowRight aria-hidden className="size-4" />
                      </Link>
                    </div>
                    {t.body}
                  </li>
                ))}
              </ul>
            </div>
          )
        );
      })}
      {!items.some((r) => filter === "All" || r.group === filter) && (
        <div className="py-10 text-center">
          <CircleCheck className="mx-auto mb-3 size-8 text-meadow" aria-hidden />
          <h2 className="text-xl">Nothing pending here</h2>
          <p className="mt-1 text-stone">New work appears as your applications change.</p>
        </div>
      )}
    </section>
  );
}

export function HiringTasks({ state }: { state: HireState }) {
  const items: Item[] = [];
  const { company, jobs, candidates } = state;
  const [opened] = useState(() => Date.now());
  if (company.status !== "approved")
    items.push({
      group: company.status === "waiting" ? "Waiting" : "Check first",
      title: company.status === "waiting" ? "Company review in progress" : "Company access paused",
      detail: "Check the company details before publishing roles.",
      action: "View company",
      href: "?view=company",
    });
  if (!jobs.length)
    items.push({
      group: "To do",
      title: "Create your first job",
      detail: "Set expectations, pay and questions for applicants.",
      action: "Post a job",
      href: "?view=jobs&new=1",
    });
  for (const j of jobs) {
    const href = "?view=jobs&job=" + encodeURIComponent(j.id);
    if (j.held)
      items.push({ group: "Check first", title: j.title, detail: "Post held · " + j.held, action: "Review post", href });
    else if (j.open && j.live && !candidates.some((c) => c.job_id === j.id))
      items.push({
        group: "To do",
        title: j.title,
        detail: "No applicants yet. Find people who opted in.",
        action: "Find candidates",
        href: href + "&tab=find",
      });
  }
  for (const c of [...candidates].sort((a, b) => a.updated_at.localeCompare(b.updated_at))) {
    const j = jobs.find((j) => j.id === c.job_id);
    if (!j || !["new", "shortlist", "interview", "offer", "invited"].includes(c.stage)) continue;
    if (c.stage === "invited" && (!j.open || !j.live)) continue;
    if (c.assessment && c.shared)
      items.push({
        group: c.assessment.status === "pending" ? "Waiting" : "Check first",
        title: c.shared.name + " · " + j.title,
        detail:
          c.assessment.title +
          " · " +
          { pending: "Awaiting response", done: "Reported complete", declined: "Declined" }[c.assessment.status],
        href: "?view=jobs&job=" + encodeURIComponent(j.id) + "&person=" + encodeURIComponent(c.id) + "#assessment",
        action: "Review assessment",
      });
    const m = c.meeting;
    const expired = m?.status === "proposed" && Date.parse(m.starts) <= opened;
    const pending = c.stage === "invited" || (m?.status === "proposed" && !expired);
    const detail =
      c.stage === "new"
        ? "Application to review"
        : c.stage === "shortlist"
          ? "Shortlisted · Decide the next stage"
          : c.stage === "offer"
            ? "Offer · Record the outcome"
            : c.stage === "invited"
              ? "Invitation sent"
              : m?.status === "change"
                ? "Another time requested"
                : m?.status === "accepted"
                  ? "Interview confirmed"
                  : m
                    ? expired
                      ? "Propose a new time"
                      : "Waiting for a reply"
                    : "Choose an interview time";
    items.push({
      group: expired || m?.status === "change" ? "Check first" : pending ? "Waiting" : "To do",
      title: (c.shared?.name ?? "Invited candidate") + " · " + j.title,
      detail:
        detail +
        " · " +
        (m
          ? new Date(m.starts).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC"
          : ago(c.updated_at)),
      href: "?view=jobs&job=" + encodeURIComponent(j.id) + "&person=" + encodeURIComponent(c.id),
      action: c.stage === "interview" ? "Open interview" : "Open applicant",
    });
  }
  return (
    <div className="mx-auto max-w-4xl px-4 py-6 [overflow-wrap:anywhere] sm:px-8">
      <h1 className="text-4xl">Hiring tasks</h1>
      <p className="mt-2 mb-6 text-stone">
        {company.name} · Review applicants, reply to interview requests and check role approvals. Hiring decisions stay with your
        team.
      </p>
      <div className="desk-card">
        <Queue items={items} />
      </div>
    </div>
  );
}

function tasks(ws: Workspace, { data, agent }: Data) {
  const items: Item[] = [];
  const profile = (title: string, detail: string) =>
    items.push({ group: "Check first", title, detail, href: "?view=profile", action: "Edit profile" });
  if (!agent.search.roles.length || !agent.search.workIn.length || !agent.skills.length)
    profile("Complete your search", "Add roles, work countries and skills to enable daily matching.");
  if (!agent.pdf) profile("Add a resume", "A saved PDF is needed for automatic applications on Ascend.");
  if (agent.paused)
    items.push({
      group: "Check first",
      title: "Daily matching paused",
      detail: "Your profile changed. Review what will be shared.",
      action: "Review settings",
      href: "#automation",
    });
  if (!data.mailbox && data.configured)
    items.push({
      group: "To do",
      title: "Connect Gmail if you want email delivery",
      detail: "Optional · You can still prepare applications without it.",
      action: "Connect Gmail",
      href: "?view=applications#mailbox",
    });
  for (const i of ws.invitations)
    items.push({
      group: "To do",
      title: i.title + " · " + i.company,
      detail: "Invitation · " + ago(i.created_at),
      action: "Reply",
      href: "?view=applications",
    });
  const drafts = new Map(data.drafts.map((d) => [d.job_id, d]));
  for (const a of ws.applications) {
    const d = drafts.get(a.job_id);
    const title = a.title + " · " + a.company;
    const board = source(a.job_id)[0] + " · ";
    const job = encodeURIComponent(a.job_id);
    const m = a.meeting;
    if (a.stage === "closed") continue;
    if (a.assessment)
      items.push({
        group: a.assessment.status === "pending" ? "Check first" : "Waiting",
        id: "exercise-" + a.job_id,
        title,
        detail: board + "Assessment",
        action: "Prepare for the role",
        href: "?view=jobs&job=" + job + "&prep=1",
        body: <AssessmentPanel task={a.assessment} />,
      });
    if (a.their_stage === "interview" || a.stage === "interview") {
      items.push({
        id: "work-" + a.job_id,
        group: m?.status === "change" ? "Waiting" : m?.status === "proposed" ? "Check first" : "To do",
        title,
        detail:
          board +
          (m?.status === "change"
            ? "Waiting for a new time"
            : m?.status === "proposed"
              ? "Reply to the interview proposal"
              : "Prepare for your interview"),
        action: "Interview prep",
        href: "?view=jobs&job=" + job + "&prep=1",
        body: m && <Interview title={title} meeting={m} />,
      });
    } else if (a.stage === "saved") {
      const missing = d?.data.questions.filter(
        (q) => q.required && (!q.answer || q.kind === "file" || q.kind === "personal"),
      ).length;
      const review = d?.state === "review",
        scheduled = d?.state === "scheduled";
      items.push({
        group: review || !a.job_open ? "Check first" : scheduled ? "Waiting" : "To do",
        title,
        detail:
          board +
          (review
            ? "Delivery uncertain. Verify before sending again."
            : !a.job_open
              ? "Listing no longer open"
              : scheduled
                ? "Scheduled"
                : !d
                  ? "Saved · No draft yet"
                  : missing
                    ? missing + " required fields or attachments to check"
                    : d.data.shared
                      ? "Review before applying"
                      : "Finish on the original site"),
        action: review
          ? "Check delivery"
          : !a.job_open
            ? "Review tracker"
            : scheduled
              ? "View schedule"
              : d
                ? "Open draft"
                : "Prepare",
        href: scheduled ? "?view=schedule&focus=" + d.revision : "?view=applications&job=" + job,
      });
    } else if (a.their_stage === "offer" || a.stage === "offer")
      items.push({
        group: "To do",
        title,
        detail: board + "Review the offer and follow up",
        action: "Write a reply",
        href: "?view=messages&job=" + job,
      });
    else if (a.stage === "applied" && a.applied_at && !["no", "hired"].includes(a.their_stage ?? ""))
      items.push({
        group: "Waiting",
        title,
        detail: board + "Applied · " + ago(a.applied_at),
        action: "Follow up",
        href: "?view=messages&job=" + job,
      });
  }
  for (const n of data.outreach) {
    if (n.state === "sent") continue;
    items.push({
      group:
        n.state === "review" || n.pause_reason
          ? "Check first"
          : n.state === "scheduled" && !(n.channel === "linkedin" && n.due_at && Date.parse(n.due_at) <= Date.now())
            ? "Waiting"
            : "To do",
      title: n.title + " · " + n.company,
      detail:
        (n.channel === "gmail" ? "Gmail" : "LinkedIn") +
        " · " +
        (n.pause_reason ??
          (n.state === "review"
            ? "Verify delivery"
            : n.state === "draft"
              ? "Unsent draft"
              : n.channel === "linkedin"
                ? "Manual reminder"
                : "Scheduled")),
      action: "Open message",
      href: "?view=messages&focus=" + n.revision,
    });
  }
  return items;
}

export function CandidateTasks({ ws }: { ws: Workspace }) {
  const [bundle, set] = useState<Data>();
  const [error, fail] = useState(false);
  useEffect(() => {
    let live = true;
    taskData().then(
      (r) => {
        if (live) set(r);
      },
      () => {
        if (live) fail(true);
      },
    );
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (bundle && location.hash === "#inbox") document.getElementById("inbox")?.scrollIntoView();
  }, [bundle]);
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 [overflow-wrap:anywhere] sm:px-7 lg:px-9">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-4xl">Your tasks</h1>
          <p className="mt-1 text-stone">Review applications, replies and interviews in one place.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn btn-main" href="#automation">
            Search settings
          </a>
          <button className="btn" onClick={() => window.location.reload()}>
            Refresh
          </button>
        </div>
      </header>
      {error ? (
        <p role="alert">Could not load your tasks. Refresh to try again.</p>
      ) : !bundle ? (
        <p role="status">Checking your applications…</p>
      ) : (
        <>
          <Agenda apps={ws.applications} data={bundle.data} updates={bundle.updates} />
          <div className="flex flex-col items-start gap-5 lg:flex-row">
            <aside className="order-last w-full min-w-0 lg:w-[22rem]">
              <Automation agent={bundle.agent} />
            </aside>
            <div className="desk-card w-full min-w-0 flex-1">
              <Queue items={tasks(ws, bundle)} />
            </div>
          </div>
          <Coverage agent={bundle.agent} />
        </>
      )}
    </div>
  );
}
function Automation({ agent }: { agent: Data["agent"] }) {
  const { config, paused, runs } = agent;
  const [draft, set] = useState<Settings>(() => ({
    ...config,
    plan: config.plan ?? {
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      days: [1, 2, 3, 4, 5, 6, 7],
      time: "09:00",
      mail: "10:00",
    },
  }));
  const [agreed, agree] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const active = config.mode !== "off" && !paused;
  async function run(change: () => ReturnType<typeof startSearch>) {
    wait(true);
    fail("");
    try {
      const res = await change();
      if (res.error) fail(res.error);
      else window.location.reload();
    } catch {
      fail("Could not confirm the update. Refresh to check.");
    } finally {
      wait(false);
    }
  }
  const search = agent.search;
  const [now] = useState(() => new Date());
  const ran = runs[0]?.started_at.slice(0, 10) === now.toISOString().slice(0, 10);
  return (
    <div id="automation" className="rounded-2xl bg-lake-soft p-5">
      <div className="flex items-center gap-2 text-lake-deep">
        <ScanSearch className="size-6" aria-hidden />
        <h2 className="text-2xl">Daily search</h2>
        <span className="ml-auto rounded-full bg-paper px-3 py-1 text-sm font-semibold">
          {paused ? "Paused" : active ? (config.mode === "apply" ? "Auto-apply" : "Drafts") : "Off"}
        </span>
      </div>
      <p className="mt-3 text-base">
        {active
          ? "Up to " +
            config.daily +
            (config.daily === 1 ? " match" : " matches") +
            " · Next check around " +
            (config.next ? new Date(config.next) : runAfter(now, true, ran)).toLocaleString("en-GB", {
              dateStyle: "medium",
              timeStyle: "short",
            }) +
            " local time."
          : "Find matching jobs and prepare answers from your profile and saved answers."}
      </p>
      {config.missed && (
        <p className="mt-2 text-sm" role="status">
          Missed check · {new Date(config.missed).toLocaleString()}. The worker was over an hour late. You can still run a search
          if you have not run one today.
        </p>
      )}
      {paused && <p className="mt-2 font-medium">Your profile changed. Save your settings again to resume.</p>}
      <details className="mt-3" open={paused}>
        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-medium text-lake-deep">
          <SlidersHorizontal className="size-4" aria-hidden />
          {active ? "Change settings" : "Set up automation"}
        </summary>
        <p className="mb-3 text-base">
          {search.roles.map((r) => ROLES[r]).join(", ") || "Choose roles"} ·{" "}
          {search.levels.map((l) => LEVELS[l]).join(", ") || "Any level"} ·{" "}
          {search.workIn.map(countryName).join(", ") || "Choose countries"}
          {search.remoteOnly ? " · Remote only" : ""}.{" "}
          <Link className="link" href="?view=profile">
            Edit profile
          </Link>
        </p>
        <p className="mb-3 text-base">
          Resume · {agent.pdf ?? "No saved PDF"}
          <br />
          Skills · {agent.skills.join(", ") || "None selected"}
        </p>
        <label className="block">
          Daily action
          <select
            className="field"
            value={draft.mode}
            onChange={(e) => {
              set({ ...draft, mode: e.target.value as Settings["mode"] });
              agree(false);
            }}
          >
            <option value="off">Off</option>
            <option value="draft">Prepare for review</option>
            <option value="apply">Apply to eligible Ascend jobs</option>
          </select>
        </label>
        <label className="mt-3 block">
          Daily job limit
          <select
            className="field"
            value={draft.daily}
            onChange={(e) => {
              agree(false);
              set({ ...draft, daily: Number(e.target.value) });
            }}
          >
            {Array.from({ length: 10 }, (_, i) => (
              <option key={i}>{i + 1}</option>
            ))}
          </select>
        </label>
        <p className="mt-3 text-base">
          Matches from the last 30 days need at least one shared skill. Outside forms always need your final submission.
        </p>
        {draft.plan && draft.mode !== "off" && (
          <PlanFields
            value={draft.plan}
            change={(plan) => {
              set({ ...draft, plan });
              agree(false);
            }}
          />
        )}
        <label className="my-4 flex gap-2 text-base">
          <input
            type="checkbox"
            checked={draft.ai}
            onChange={(e) => {
              set({ ...draft, ai: e.target.checked });
              agree(false);
            }}
          />
          Suggest answers using AI with skills and years only. I will review them.
        </label>
        {draft.mode === "apply" && (
          <>
            <p className="mb-3 text-base">
              Only approved Ascend employers with no screening questions, all listed skills and a matching role, level and country
              qualify. Other matches stay drafts.
            </p>
            <label className="mb-4 flex gap-2 text-base">
              <input type="checkbox" checked={agreed} onChange={(e) => agree(e.target.checked)} />I authorize up to {draft.daily}{" "}
              automatic {draft.daily === 1 ? "application" : "applications"} per UTC day, sharing my saved PDF, contact details,
              location, links, work history, skills and notice period.
            </label>
          </>
        )}
        <button
          className="btn btn-main"
          disabled={
            busy ||
            (draft.mode !== "off" && (!draft.plan?.days.length || !draft.plan.time || !draft.plan.mail)) ||
            (draft.mode === "apply" && !agreed)
          }
          onClick={() => run(() => saveSettings(draft, agreed, agent.version))}
        >
          Save automation
        </button>
      </details>
      {active && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            className="btn btn-main"
            disabled={busy || ran}
            onClick={() => {
              if (config.mode === "draft" || window.confirm("Run today’s search and submit eligible Ascend applications now?"))
                void run(() => startSearch(config.revision));
            }}
          >
            {ran ? "Ran today" : "Run now"}
          </button>
          <button
            disabled={busy}
            className="btn"
            onClick={() => run(() => saveSettings({ ...config, mode: "off" }, false, agent.version))}
          >
            Pause
          </button>
        </div>
      )}
      {active && <p className="mt-2 text-sm">Pausing stops future searches. Cancel existing schedules separately.</p>}
      {busy && <p role="status">Working…</p>}
      {error && (
        <p role="alert" className="mt-3">
          {error}
        </p>
      )}
      {!!runs.length && (
        <div className="mt-4 border-t border-lake/25 pt-4">
          <h3 className="text-lg">Recent searches</h3>
          {runs.map((r, i) => (
            <details key={r.started_at} open={!i} className="mt-2 text-base">
              <summary className="cursor-pointer font-medium">
                {new Date(r.started_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })} ·{" "}
                {r.finished_at
                  ? r.results.length + " selected"
                  : now.getTime() - Date.parse(r.started_at) > 300000
                    ? "Interrupted · Check tracker"
                    : "Running"}
              </summary>
              <p>{r.note}</p>
              {r.results.map((o) => (
                <p className="mt-2" key={o.id}>
                  <Link className="link" href={"?view=applications&job=" + encodeURIComponent(o.id)}>
                    {o.title} · {o.company}
                  </Link>
                  <br />
                  {source(o.id)[0]} · {o.matched}/{o.asked} skills ·{" "}
                  {{ draft: "Draft prepared", applied: "Applied on Ascend", manual: "Check form" }[o.result]}
                </p>
              ))}
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
function Coverage({ agent }: { agent: Data["agent"] }) {
  const scan = agent.scan;
  return (
    <section className="mt-8 border-t border-line pt-5">
      <h2 className="text-2xl">Where we search</h2>
      <p className="mt-2 text-stone">
        {scan
          ? new Date(scan.finished_at).toLocaleString() +
            " · " +
            scan.boards_ok +
            " sources checked · " +
            scan.failed +
            " unavailable. Earlier results may remain visible."
          : "Waiting for the first scan."}{" "}
        The two remote feeds cover recent listings for India, including worldwide roles.
      </p>
      <ul className="mt-3 grid gap-x-8 md:grid-cols-2">
        {Object.entries(sources).map(([key, [name, hint]]) => (
          <li key={key} className="border-b border-line py-3 text-base">
            <strong>
              {key === "himalayas" || key === "jobicy" ? (
                <a href={"https://" + (key === "jobicy" ? "jobicy.com" : "himalayas.app")} className="link">
                  {name}
                </a>
              ) : (
                name
              )}{" "}
              · {agent.counts.find((c) => c.ats === key)?.count.toLocaleString() ?? 0} open
            </strong>
            <p className="text-stone">{hint}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
