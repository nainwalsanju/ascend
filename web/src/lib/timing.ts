import "server-only";
import { query } from "./db";
import { Refused } from "./hire";
import type { Plan } from "./workflow";
import { Queue } from "@vercel/queue";

export const queue = new Queue({ routing: "follow" });

export type Wake = { kind: "search"; revision: string } | { kind: "delivery" };
export function validatePlan(p: Plan) {
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (
    !p ||
    typeof p.zone !== "string" ||
    !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(p.zone) ||
    p.zone.length > 64 ||
    !Array.isArray(p.days) ||
    !p.days.length ||
    p.days.length > 7 ||
    p.days.some((d) => !Number.isInteger(d) || d < 1 || d > 7) ||
    new Set(p.days).size !== p.days.length ||
    ![p.time, p.mail].every((t) => typeof t === "string" && clock.test(t))
  )
    throw new Refused("Choose a time zone, one or more days and valid times.");
  try {
    new Intl.DateTimeFormat("en", { timeZone: p.zone });
  } catch {
    throw new Refused("Choose a valid time zone.");
  }
  return { zone: p.zone, days: p.days, time: p.time, mail: p.mail };
}

// Resolve each local date independently so a daylight saving change does not shift the schedule.
export async function nextTime(plan: Plan, after = new Date(), mail = false) {
  const p = validatePlan(plan);
  const [slot] = await query<{ at: string }>(
    `with dates as (select ($1::timestamptz at time zone $2)::date+n d from generate_series(0,8)n)
 select (d+$3::time) at time zone $2 as at from dates
 where extract(isodow from d)=any($4::int[]) and (d+$3::time) at time zone $2>$1
 order by 1 limit 1`,
    [after, p.zone, mail ? p.mail : p.time, p.days],
  );
  if (!slot) throw new Refused("Choose another time.");
  return slot.at;
}

// A wake only signals work. No contacts, answers, credentials or mail contents enter the queue.
export async function arm(wake: Wake, at: string) {
  if (process.env.VERCEL_ENV !== "production") return true;
  const time = Date.parse(at),
    delay = Math.max(0, Math.ceil((time - Date.now()) / 1000));
  // Far-off emails are picked up by the sweep. A weekly search can wake early and schedule the remaining delay.
  const early = delay > 6 * 86400;
  if (early && wake.kind === "delivery") return true;
  try {
    await queue.send("ascend-due", wake, {
      delaySeconds: early ? 6 * 86400 : delay,
      retentionSeconds: 604800,
      idempotencyKey:
        (wake.kind === "search" ? wake.revision : "delivery") +
        "-" +
        time +
        (early ? "-early" : delay === 0 ? "-recovery-" + Math.floor(Date.now() / 3600000) : ""),
    });
    return true;
  } catch {
    console.warn("Could not schedule a wake. The daily sweep will check outstanding tasks.");
    return false;
  }
}

async function scheduleNext(revision: string, at: string) {
  if (!(await arm({ kind: "search", revision }, at))) throw new Error("Queue unavailable. Redeliver the scheduling signal.");
}
export async function wakeSearch(revision: string) {
  // Only the saved, due revision may run. A pause or reschedule invalidates outstanding wakes.
  const [s] = await query<{ user_id: string; plan: Plan; next_run: string; due: boolean; late: boolean }>(
    `select user_id,plan,next_run,next_run<=now() as due,next_run < now()-interval '1 hour' as late
 from search_agents where revision::text=$1 and mode<>'off' and plan is not null and next_run is not null`,
    [revision],
  );
  if (!s) return false;
  // A retry after advancing the slot only needs to restore its signal. It cannot repeat the application.
  if (!s.due) {
    await scheduleNext(revision, s.next_run);
    return false;
  }
  // Don't advance before the durable daily claim. Redelivery can safely retry pre-claim failures.
  let ran = false;
  if (!s.late) {
    const { runAgent, unavailableBoards } = await import("./agent");
    ran = await runAgent(s.user_id, await unavailableBoards(), revision);
  }
  const next = await nextTime(s.plan);
  const advanced = await query(
    "update search_agents set next_run=$3,missed_at=case when $4 then $2 else missed_at end where revision::text=$1 and next_run=$2 and mode<>'off' returning 1",
    [revision, s.next_run, next, s.late],
  );
  if (advanced.length) await scheduleNext(revision, next);
  return ran;
}

export async function scheduleUpcoming() {
  const pending = await query<{ revision: string; next_run: string }>(`select revision,next_run from search_agents
 where mode<>'off' and plan is not null and next_run<now()+interval '36 hours' order by next_run limit 500`);
  const deliveries = await query<{
    due_at: string;
  }>(`select due_at from candidate_drafts where state='scheduled' and due_at between now() and now()+interval '36 hours'
 union select due_at from candidate_outreach where channel='gmail' and state='scheduled' and due_at between now() and now()+interval '36 hours' order by 1 limit 500`);
  const events = [
    ...pending.map((s) => ({ wake: { kind: "search", revision: s.revision } as Wake, at: s.next_run })),
    ...deliveries.map((d) => ({ wake: { kind: "delivery" } as Wake, at: d.due_at })),
  ];
  let failed = 0;
  for (let i = 0; i < events.length; i += 12) {
    const results = await Promise.all(events.slice(i, i + 12).map((e) => arm(e.wake, e.at)));
    failed += results.filter((x) => !x).length;
  }
  return { checked: events.length, failed };
}
