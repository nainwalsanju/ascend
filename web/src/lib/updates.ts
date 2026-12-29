import "server-only";
import { query, transaction } from "./db";
import { Refused } from "./hire";
import { kinds, safeLink, type Update, type Imported, type RequestTask } from "./update-types";

const stale = "This item changed or is no longer available. Refresh to check.";
function deadline(value: unknown, upcoming = false) {
  const t = typeof value === "string" ? Date.parse(value) : NaN;
  if (!Number.isFinite(t) || t > Date.now() + 366 * 86400000 || (upcoming && t <= Date.now()))
    throw new Refused("Check the date and time. Choose a deadline within one year.");
  return new Date(t);
}
function clean(x: unknown, max: number) {
  if (typeof x !== "string" || !x.trim() || x.length > max || x.includes("\0")) throw new Refused("Check the text and length.");
  return x.trim();
}
function link(x: unknown) {
  const value = safeLink(x);
  if (!value) throw new Refused("Use a public HTTPS link without sign-in details.");
  return value;
}
export async function updatesFor(user: string) {
  return query<Update>(
    `select u.id,u.job_id as job,u.kind,u.body,u.link,u.due,u.done,u.created_at,u.title,u.company from application_updates u where u.user_id=$1 order by u.done,u.due nulls last,u.created_at desc`,
    [user],
  );
}
export async function addUpdate(user: string, input: Imported) {
  if (!input || typeof input.kind !== "string" || !Object.hasOwn(kinds, input.kind))
    throw new Refused("Choose the type of update.");
  const body = clean(input.body, 3000),
    job = clean(input.job, 500);
  await transaction(async (q) => {
    await q("select user_id from profiles where user_id=$1 for update", [user]);
    const saved = await q(
      `insert into application_updates(user_id,job_id,title,company,kind,body,link,due)
 select user_id,job_id,title,company,$3,$4,$5,$6 from applications where user_id=$1 and job_id=$2 and stage<>'hidden'
 and (select count(*) from application_updates where user_id=$1)<200 returning id`,
      [user, job, input.kind, body, input.link === "" ? "" : link(input.link), input.due === null ? null : deadline(input.due)],
    );
    if (!saved.length) throw new Refused("Choose a tracked application or remove an old update if you have reached 200.");
  });
}
export async function finishUpdate(user: string, id: string, action: "done" | "delete" | "reopen") {
  if (!["done", "delete", "reopen"].includes(action)) throw new Refused(stale);
  const sql =
    action === "delete"
      ? "delete from application_updates"
      : action === "done"
        ? "update application_updates set done=true"
        : "update application_updates set done=false";
  if (!(await query(sql + " where user_id=$1 and id::text=$2 returning 1", [user, clean(id, 36)])).length)
    throw new Refused(stale);
}
export async function assignAssessment(user: string, id: string, rev: string | null, req: RequestTask | null) {
  await transaction(async (q) => {
    const [c] = await q(
      `select x.id from candidates x join company_people p on p.company_id=x.company_id
 join companies c on c.id=x.company_id join jobs j on j.id=x.job_id and j.company_id=x.company_id
 where p.user_id=$1 and x.id::text=$2 and c.status='approved' and j.live
 and x.stage in ('new','shortlist','interview') for update of x`,
      [user, clean(id, 36)],
    );
    if (!c) throw new Refused(stale);
    const rows =
      req === null
        ? await q("delete from assessments where candidate_id=$1 and revision::text=$2 and status='pending' returning 1", [
            id,
            clean(rev, 36),
          ])
        : await q(
            `insert into assessments(candidate_id,title,link,due) values($1,$2,$3,$4)
 on conflict do nothing returning 1`,
            [id, clean(req.title, 130), link(req.link), deadline(req.due, true)],
          );
    if (!rows.length) throw new Refused(stale);
  });
}
export async function respondAssessment(user: string, revision: string, status: "done" | "declined") {
  if (!["done", "declined"].includes(status)) throw new Refused(stale);
  const rows = await query(
    `update assessments a set status=$3,revision=gen_random_uuid(),updated_at=now()
 from candidates x join companies c on c.id=x.company_id join jobs j on j.id=x.job_id
 where x.id=a.candidate_id and x.user_id=$1 and a.revision::text=$2 and a.status='pending'
 and x.stage in ('new','shortlist','interview') and c.status='approved' and j.live returning 1`,
    [user, clean(revision, 36), status],
  );
  if (!rows.length) throw new Refused(stale);
}
