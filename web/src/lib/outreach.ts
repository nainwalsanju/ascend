import "server-only";
import { linkedInProfile, type Activity, type NoteAction, type Outreach, type Receipt } from "./activity-types";
import { query, transaction } from "./db";
import { workspace } from "./drafts";
import { deliverMail, gmailReady, validAddress, validMail } from "./gmail";
import { Refused } from "./hire";

const fields =
  "job_id,company,title,channel,recipient,subject,body,state,revision,sender,pause_reason,due_at,updated_at,attempted_at,sent_at,manual";
export function listOutreach(user: string) {
  return query<Outreach>(`select ${fields} from candidate_outreach where user_id=$1 order by updated_at desc`, [user]);
}

export async function activity(user: string): Promise<Activity> {
  const [inbox, outreach, receipts] = await Promise.all([
    workspace(user),
    listOutreach(user),
    query<Receipt>(
      `select x.job_id,x.channel,x.state,x.started_at,coalesce(a.title,j.title) title,coalesce(a.company,j.company) company,
        case when x.channel='gmail' then d.data->'mail' end mail,
        case when x.channel='gmail' then d.data->>'sender' end sender,
        case when x.channel='ascend' then c.shared end shared
      from candidate_deliveries x
      left join applications a on a.user_id=x.user_id and a.job_id=x.job_id
      left join jobs j on j.id=x.job_id
      left join candidate_drafts d on d.user_id=x.user_id and d.job_id=x.job_id
      left join candidates c on c.user_id=x.user_id and c.job_id=x.job_id and c.stage not in ('invited','declined')
      where x.user_id=$1 and (x.state='sent' or x.channel='desktop' or d.revision is distinct from x.revision)
      order by x.started_at desc`,
      [user],
    ),
  ]);
  return { ...inbox, outreach, receipts };
}

const openPost =
  "j.live and j.closed_at is null and (j.expires_at is null or j.expires_at>now()) and j.company=a.company and j.title=a.title";
// Native posts have no scanner hash. Bind approval to the posting the applicant reviewed.
const jobVersion = `encode(sha256(convert_to(jsonb_build_array(j.company_id,j.company,j.title,j.description,j.questions,
  j.apply_url,j.location,j.countries,j.skills,j.remote,j.pay_min,j.pay_max,j.pay_currency,j.pay_period,j.content_hash)::text,'UTF8')),'hex')`;
const stale = "This message changed. Refresh before trying again.";
const uuid = (v: unknown) => typeof v === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);

export async function changeNote(user: string, action: NoteAction) {
  if (!action || typeof action !== "object") throw new Refused(stale);
  if (action.kind !== "save" && action.kind !== "schedule") {
    if (!("revision" in action) || !uuid(action.revision)) throw new Refused(stale);
    const update = "update candidate_outreach set revision=gen_random_uuid(),updated_at=now(),";
    const where = " where user_id=$1 and revision=$2 and ";
    const reset = "state='draft',due_at=null,sender=null,mailbox_version=null,attempted_at=null";
    const sent = "state='sent',sent_at=now(),manual=true";
    const review = "state='review' and attempted_at<now()-interval '5 minutes'";
    let sql;
    switch (action.kind) {
      case "cancel":
        sql = update + reset + where + "state='scheduled'";
        break;
      case "discard":
        sql = "delete from candidate_outreach" + where + "state='draft'";
        break;
      case "manual":
        sql = update + sent + where + "channel='linkedin' and state in ('scheduled','draft')";
        break;
      case "confirmed":
        sql = update + sent + where + review;
        break;
      case "unsent":
        sql = update + reset + where + review;
        break;
      default:
        throw new Refused(stale);
    }
    if (!(await query(sql + " returning 1", [user, action.revision])).length)
      throw new Refused(
        action.kind === "confirmed" || action.kind === "unsent" ? "Refresh or wait five minutes after the attempt." : stale,
      );
    return;
  }
  const n = action.note;
  if (
    !n ||
    typeof n.job !== "string" ||
    !n.job ||
    n.job.length > 500 ||
    (n.revision !== undefined && !uuid(n.revision)) ||
    (n.channel !== "gmail" && n.channel !== "linkedin") ||
    typeof n.recipient !== "string" ||
    n.recipient.length > 500 ||
    typeof n.subject !== "string" ||
    n.subject.length > 150 ||
    /[\r\n]/.test(n.subject) ||
    typeof n.body !== "string" ||
    !n.body.trim() ||
    n.body.length > 6000
  )
    throw new Refused("Check the message and job.");
  const gmail = n.channel === "gmail";
  const to = gmail ? n.recipient.trim() : linkedInProfile(n.recipient);
  if (gmail ? !validAddress(to) : !to)
    throw new Refused(gmail ? "Enter one email address." : "Use a LinkedIn profile URL ending in /in/your-contact.");
  const subject = gmail ? n.subject.trim() : "";
  const body = n.body.trim();
  if (gmail && !validMail({ to, subject, body })) throw new Refused("Check the email subject and body.");
  const scheduled = action.kind === "schedule";
  const due = scheduled && typeof action.due === "string" ? Date.parse(action.due) : 0;
  if (scheduled && (!Number.isFinite(due) || due <= Date.now() || due > Date.now() + 90 * 86400000))
    throw new Refused("Choose a future time within 90 days.");
  await transaction(async (q) => {
    const [job] = await q(
      `select company,title from applications where user_id=$1 and job_id=$2
      and stage not in ('hidden','closed') for update`,
      [user, n.job],
    );
    if (!job) throw new Refused("Choose an active job from Applications.");
    let sender = null;
    let version = null;
    if (scheduled && gmail) {
      const [post] = await q(
        `select ${jobVersion} as version from jobs j join applications a on a.job_id=j.id
        where a.user_id=$1 and a.job_id=$2 and ${openPost} for share of j`,
        [user, n.job],
      );
      if (!post) throw new Refused("This post changed or closed. Save a draft instead.");
      version = post.version;
      if (!gmailReady() || !uuid(action.mailbox)) throw new Refused("Connect Gmail before scheduling.");
      const [account] = await q("select address,version from candidate_mailboxes where user_id=$1 and version=$2 for update", [
        user,
        action.mailbox,
      ]);
      if (!account) throw new Refused("Reconnect Gmail and review the sender.");
      sender = account;
      const [blocked] = await q(
        `select 1 from candidate_drafts where user_id=$1 and job_id=$2 and channel='gmail' and state in ('scheduled','review')`,
        [user, n.job],
      );
      if (blocked) throw new Refused("Finish the application email for this job before scheduling outreach.");
      const [limit] = await q(
        `select count(*)::int as n from candidate_outreach where user_id=$1 and channel='gmail'
        and (state='scheduled' or attempted_at>now()-interval '1 day' or sent_at>now()-interval '1 day')`,
        [user],
      );
      if (limit.n >= 10) throw new Refused("You can have ten outreach emails queued or attempted in 24 hours.");
    }
    const result = await q(
      `insert into candidate_outreach as o
      (user_id,job_id,channel,company,title,recipient,subject,body,state,due_at,mailbox_version,sender,job_version)
      select $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$14 where $13::uuid is null or exists
        (select 1 from candidate_outreach where user_id=$1 and job_id=$2 and channel=$3 and revision=$13 and state='draft')
      on conflict(user_id,job_id,channel) do update set company=excluded.company,title=excluded.title,recipient=excluded.recipient,subject=excluded.subject,body=excluded.body,
        state=excluded.state,due_at=excluded.due_at,mailbox_version=excluded.mailbox_version,sender=excluded.sender,
        job_version=excluded.job_version,pause_reason=null,updated_at=now(),revision=gen_random_uuid()
      where o.state='draft' and o.revision=$13 returning 1`,
      [
        user,
        n.job,
        n.channel,
        job.company,
        job.title,
        to,
        subject,
        body,
        scheduled ? "scheduled" : "draft",
        scheduled ? new Date(due) : null,
        sender?.version,
        sender?.address,
        n.revision,
        version,
      ],
    );
    if (!result.length) throw new Refused("There’s already a message for this job and channel. Refresh to view it.");
  });
}

// Commit the claim before touching Gmail. A crash cannot schedule the same send again.
export async function deliverOutreach() {
  const result = { claimed: 0, delivered: 0 };
  const stop = Date.now() + 200000;
  while (Date.now() < stop) {
    const batch = await query<Outreach & { user_id: string; mailbox_version: string }>(`with next as (
        select user_id,job_id,channel from candidate_outreach where channel='gmail' and state='scheduled' and due_at<=now()
        order by due_at limit 3 for update skip locked)
      update candidate_outreach o set state='review',attempted_at=now(),updated_at=now(),revision=gen_random_uuid()
      from next where o.user_id=next.user_id and o.job_id=next.job_id and o.channel=next.channel returning o.*`);
    result.claimed += batch.length;
    await Promise.all(
      batch.map(async (note) => {
        try {
          const sent = await transaction(async (q) => {
            const [active] = await q(
              `select 1 from applications a join candidate_outreach o using (user_id,job_id) join jobs j on j.id=a.job_id
            where a.user_id=$1 and a.job_id=$2 and a.stage not in ('closed','hidden') and a.company=o.company and a.title=o.title
            and o.revision=$3 and o.state='review' and ${openPost} and ${jobVersion}=o.job_version for update of a,o for share of j`,
              [note.user_id, note.job_id, note.revision],
            );
            const [sender] = await q("select 1 from candidate_mailboxes where user_id=$1 and version=$2 for share", [
              note.user_id,
              note.mailbox_version,
            ]);
            if (!active || !sender) {
              await q(
                `update candidate_outreach set state='draft',due_at=null,attempted_at=null,sender=null,mailbox_version=null,
                revision=gen_random_uuid(),updated_at=now(),pause_reason=$3
                where user_id=$1 and revision=$2 and state='review'`,
                [
                  note.user_id,
                  note.revision,
                  !active ? "The job changed or closed. Nothing was sent." : "Gmail changed. Nothing was sent.",
                ],
              );
              return false;
            }
            await deliverMail(note.user_id, note.mailbox_version, { to: note.recipient, subject: note.subject, body: note.body }, q);
            await q("update candidate_outreach set state='sent',sent_at=now(),updated_at=now() where user_id=$1 and revision=$2", [
              note.user_id,
              note.revision,
            ]);
            return true;
          });
          if (sent) result.delivered++;
        } catch {
          /* The candidate must check Sent before resolving an uncertain result. */
        }
      }),
    );
    if (batch.length < 3) break;
  }
  return result;
}
