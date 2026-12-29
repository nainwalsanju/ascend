import "server-only";
import {nextTime} from "./timing";
import { signature } from "./agent-consent";
import type { Outcome } from "./workflow";
import { preview, submit } from "./apply";
import { answerForm } from "./answers";
import { query, transaction } from "./db";
import type { Decision, Draft, DraftData, Edits, Inbox } from "./draft-types";
import { readForm } from "./form";
import { deliverMail, gmailReady, validMail } from "./gmail";
import { Refused } from "./hire";
import { getPerson, savedAnswers } from "./person";
import { suggest } from "./suggestions";
import type { User } from "./auth";

const columns = "job_id,revision,data,state,channel,due_at";
const stale = "This draft changed. Refresh your applications before continuing.";
type Job = {
  id: string;
  title: string;
  company: string;
  countries: string[];
  ats: string;
  board: string;
  ats_job_id: string;
  company_id: string | null;
  apply_url: string;
  skills: string[];
  fingerprint: string;
  pdf_hash: string | null;
};

// The content and recipient the candidate reviewed must still match when the daily run starts.
const eligible = `select j.id,j.title,j.company,j.countries,j.ats,j.board,j.ats_job_id,j.company_id,j.apply_url,j.skills,
  (select encode(sha256(pdf),'hex') from resume_files where user_id=p.user_id) as pdf_hash,
  encode(sha256(convert_to(jsonb_build_array(j.company_id,j.company,j.title,j.description,j.questions,j.apply_url,j.countries,p.search->'workIn',
    p.facts,p.skills,(select sha256(pdf) from resume_files where user_id=p.user_id))::text,'UTF8')),'hex') as fingerprint
  from applications a join jobs j on j.id=a.job_id join profiles p on p.user_id=a.user_id
  where a.user_id=$1 and a.stage='saved' and a.applied_at is null and j.live and j.closed_at is null
    and (j.expires_at is null or j.expires_at>now()) and not exists
    (select 1 from candidates x where x.job_id=j.id and x.user_id=a.user_id and x.stage not in ('invited','declined'))`;

export async function workspace(userId: string): Promise<Inbox> {
  const drafts = await query<Draft>(
    `select ${columns},(select x.started_at from candidate_deliveries x where x.user_id=d.user_id and x.job_id=d.job_id and x.revision=d.revision) started_at
    from candidate_drafts d where d.user_id=$1 and state <> 'sent'
    and exists(select 1 from applications a where a.user_id=d.user_id and a.job_id=d.job_id and a.stage='saved') order by updated_at desc`,
    [userId],
  );
  const [mailbox] = await query<{ address: string; version: string }>(
    "select address,version from candidate_mailboxes where user_id=$1",
    [userId],
  );
  const [schedule]=await query<{plan:import("./workflow").Plan}>("select plan from search_agents where user_id=$1 and plan is not null",[userId]);
  return { drafts, mailbox,configured:gmailReady(), suggestedTime:schedule? await nextTime(schedule.plan,new Date(),true):undefined };
}

export async function prepare(
  user: User,
  ids: string[],
  ai: boolean,
  run?: { revision: string; apply: boolean; results: Outcome[] },
) {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 10 ||
    ids.some((id) => typeof id !== "string" || id.length > 500) ||
    new Set(ids).size !== ids.length
  )
    throw new Refused("Select between one and ten different saved jobs.");
  const jobs = await query<Job>(
    eligible +
      ` and j.id=any($2) and not exists(select 1 from candidate_deliveries x where x.user_id=a.user_id and x.job_id=j.id) and not exists(select 1 from candidate_drafts d where d.user_id=a.user_id and d.job_id=j.id)`,
    [user.id, ids],
  );
  if (jobs.length !== ids.length)
    throw new Refused(
      "Choose open saved jobs without existing drafts or previous submission attempts. Check your desktop archive for earlier attempts.",
    );
  const [limit] = await query(
    `insert into candidate_usage(user_id,day,jobs) values ($1,current_date,$2)
    on conflict(user_id) do update set day=current_date,jobs=case when candidate_usage.day=current_date then candidate_usage.jobs+$2 else $2 end
    where candidate_usage.day<>current_date or candidate_usage.jobs+$2<=40 returning 1`,
    [user.id, jobs.length],
  );
  if (!limit) throw new Refused("You can prepare 40 jobs per day. Try again tomorrow.");
  const person = await getPerson(user.id);
  const bank = Object.fromEntries((await savedAnswers(user.id)).map((a) => [a.qkey, a.answer]));
  const ready: { job: Job; data: DraftData }[] = [];
  const failed: string[] = [];
  for (let i = 0; i < jobs.length; i += 4) {
    await Promise.all(
      jobs.slice(i, i + 4).map(async (job) => {
        try {
          const direct = job.company_id ? await preview(user, job.id) : null;
          if (job.company_id && (!direct || direct.sent)) throw new Error();
          const form = direct ? null : await readForm(job.ats, job.board, job.ats_job_id);
          if (form && !form.open) throw new Error();
          const questions = direct
            ? direct.questions
            : answerForm(form!.fields, job, person.facts, person.search.workIn, bank, person.resume_name);
          if (questions.length > 100 || JSON.stringify(questions).length > 100000) throw new Error();
          ready.push({
            job,
            data: {
              questions,
              shared: direct?.shared,
              complete: form?.complete ?? true,
              url: /^https:\/\//i.test(job.apply_url) ? job.apply_url : "",
              message: "",
              mail: { to: "", subject: ("Application for " + job.title).replace(/[\r\n]/g, " ").slice(0, 150), body: "" },
              fingerprint: job.fingerprint,
            },
          });
        } catch {
          failed.push(job.title);
        }
      }),
    );
  }
  const notice =
    ai && ready.length
      ? await suggest({
          skills: person.skills,
          years: person.facts.years,
          jobs: ready.map(({ job, data }) => ({ skills: job.skills, questions: data.questions })),
        })
      : "";
  const outcomes = await transaction(async (q) => {
    const states = new Map<string, Outcome["result"]>();
    if (run) {
      const [active] = await q(
        `select 1 from search_agents s join profiles p on p.user_id=s.user_id
        where s.user_id=$1 and s.revision=$2 and s.mode=$3 and s.consent=${signature} for update of s,p`,
        [user.id, run.revision, run.apply ? "apply" : "draft"],
      );
      if (!active) throw new Refused("Settings or profile changed. Review your saved jobs.");
    }
    for (const { job, data } of ready) {
      const [row] = await q(
        `insert into candidate_drafts(user_id,job_id,data) select user_id,job_id,$3 from applications
        where user_id=$1 and job_id=$2 and stage='saved' and applied_at is null on conflict do nothing returning 1`,
        [user.id, job.id, JSON.stringify(data)],
      );
      if (!row) {
        failed.push(job.title);
        continue;
      }
      states.set(job.id, "draft");
      // Only the native, question-free path can submit under advance consent.
      if (
        run?.apply &&
        !run.results.find((r) => r.id === job.id)?.recovered &&
        job.company_id &&
        data.shared?.resume &&
        data.shared.name &&
        data.shared.email &&
        !data.questions.length
      ) {
        const [current] = await q<Job>(
          eligible +
            ` and j.id=$2 and j.ats='ascend' and j.questions='[]'::jsonb
          and exists(select 1 from companies c where c.id=j.company_id and c.status='approved' for share)
          and not exists(select 1 from candidates x where x.user_id=$1 and x.job_id=j.id)
          and not exists(select 1 from company_people c where c.company_id=j.company_id and c.user_id=$1)
          and j.countries && array(select jsonb_array_elements_text(p.search->'workIn'))
          and j.roles && array(select jsonb_array_elements_text(p.search->'roles'))
          and (p.search->'levels') ? j.level and (not coalesce((p.search->>'remoteOnly')::boolean,false) or j.remote)
          and cardinality(j.skills)>0 and j.skills <@ p.skills
          for update of a,j`,
          [user.id, job.id],
        );
        if (current?.fingerprint === data.fingerprint) {
          await submit(q, user.id, job.id, data.shared, {}, "", undefined, current.pdf_hash);
          states.set(job.id, "applied");
        }
      }
    }
    return states;
  });
  for (const outcome of run?.results ?? []) outcome.result = outcomes.get(outcome.id) ?? "manual";
  return [notice, failed.length ? "Could not prepare " + failed.join(", ") + ". Open the employer's form to check." : ""]
    .filter(Boolean)
    .join(" ");
}

function edit(data: DraftData, edits: Edits) {
  const { answers, message, mail } = edits ?? {};
  if (
    !Array.isArray(answers) ||
    answers.length !== data.questions.length ||
    typeof message !== "string" ||
    message.length > 2000 ||
    !mail ||
    typeof mail.to !== "string" ||
    mail.to.length > 254 ||
    typeof mail.subject !== "string" ||
    mail.subject.length > 150 ||
    typeof mail.body !== "string" ||
    mail.body.length > 6000
  )
    throw new Refused("Check your answers and message.");
  data.questions.forEach((question, i) => {
    const answer = answers[i];
    if (answer === question.answer) return;
    if (
      typeof answer !== "string" ||
      answer.length > 3000 ||
      question.kind === "file" ||
      question.kind === "personal" ||
      (answer && question.options.length && !question.options.includes(answer))
    )
      throw new Refused("Check the answer choices.");
    question.answer = answer.trim();
    question.from = question.answer ? "edited" : "none";
  });
  data.message = message;
  data.mail = { to: mail.to.trim(), subject: mail.subject, body: mail.body };
}

export async function decide(userId: string, revision: string, edits: Edits, decision: Decision) {
  await transaction(async (q) => {
    const [draft] = await q<Draft>(`select ${columns} from candidate_drafts where user_id=$1 and revision=$2 for update`, [
      userId,
      revision,
    ]);
    if (!draft || draft.state === "sent") throw new Refused(stale);
    if (decision?.kind === "cancel" && draft.state === "scheduled") {
      await q(
        "update candidate_drafts set state='draft',due_at=null,revision=gen_random_uuid() where user_id=$1 and revision=$2",
        [userId, revision],
      );
      return;
    }
    if (draft.state === "scheduled") throw new Refused("Cancel the schedule before editing.");
    if (draft.state === "review") {
      if (decision?.kind !== "unsent" && decision?.kind !== "confirmed")
        throw new Refused("Check the previous delivery before making changes.");
      const args = [userId, draft.job_id, revision];
      const attempt =
        " where user_id=$1 and job_id=$2 and revision=$3 and state='review' and started_at<now()-interval '5 minutes' returning 1";
      if (decision.kind === "confirmed") {
        if (!(await q("update candidate_deliveries set state='sent'" + attempt, args)).length)
          throw new Refused("Check again in five minutes.");
        await q(
          "update applications set stage='applied',applied_at=now(),updated_at=now() where user_id=$1 and job_id=$2",
          args.slice(0, 2),
        );
        await q("update candidate_drafts set state='sent',revision=gen_random_uuid() where user_id=$1 and revision=$2", [
          userId,
          revision,
        ]);
      } else {
        if (!(await q("delete from candidate_deliveries" + attempt, args)).length)
          throw new Refused("Check again in five minutes.");
        await q(
          "update candidate_drafts set state='draft',due_at=null,revision=gen_random_uuid() where user_id=$1 and revision=$2",
          [userId, revision],
        );
      }
      return;
    }
    if (decision?.kind === "discard") {
      await q("delete from candidate_drafts where user_id=$1 and revision=$2", [userId, revision]);
      return;
    }

    edit(draft.data, edits);
    const { data } = draft;
    if (decision?.kind === "external") {
      if (data.shared || !data.url) throw new Refused("Only mark an application you submitted on an outside site.");
      const done = await q(
        `update applications set stage='applied',applied_at=now(),updated_at=now()
         where user_id=$1 and job_id=$2 and stage='saved' and applied_at is null returning 1`,
        [userId, draft.job_id],
      );
      if (!done.length) throw new Refused(stale);
      await q(
        `update candidate_drafts set state='sent',data=$3,channel=null,due_at=null,updated_at=now(),revision=gen_random_uuid()
        where user_id=$1 and revision=$2`,
        [userId, revision, JSON.stringify(data)],
      );
      return;
    }
    let due = null;
    let channel = null;
    if (decision?.kind === "gmail" || decision?.kind === "ascend") {
      channel = decision.kind;
      due = new Date(decision.due);
      if (
        typeof decision.due !== "string" ||
        !Number.isFinite(due.getTime()) ||
        due.getTime() <= Date.now() ||
        due.getTime() > Date.now() + 90 * 86400000
      )
        throw new Refused("Choose a future time within 90 days.");
      const [current] = await q<Job>(eligible + " and j.id=$2 for update of a", [userId, draft.job_id]);
      if (current?.fingerprint !== data.fingerprint)
        throw new Refused("The job or profile changed. Discard and prepare a fresh draft.");
      if (channel === "gmail") {
        if (
          (
            await q(
              "select 1 from candidate_outreach where user_id=$1 and job_id=$2 and channel='gmail' and state in ('scheduled','review')",
              [userId, draft.job_id],
            )
          ).length
        )
          throw new Refused("Check your outreach email for this job before scheduling another email.");
        const [sender] = decision.mailbox
          ? await q("select address from candidate_mailboxes where user_id=$1 and version=$2 for share", [
              userId,
              decision.mailbox,
            ])
          : [];
        if (!gmailReady() || !validMail(data.mail) || !sender)
          throw new Refused("Check your Gmail connection, recipient, subject and message.");
        data.mailbox = decision.mailbox;
        data.sender = sender.address;
      } else if (
        !current.company_id ||
        !data.shared?.name ||
        data.questions.some((x) => x.required && x.kind !== "personal" && !x.answer.trim())
      ) {
        throw new Refused("Check your name and required answers. Outside forms must be sent on the employer's site.");
      }
    } else if (decision?.kind !== "save") throw new Refused(stale);
    await q(
      `update candidate_drafts set data=$3,revision=gen_random_uuid(),state=$4,channel=$5,due_at=$6,updated_at=now()
      where user_id=$1 and revision=$2`,
      [userId, revision, JSON.stringify(data), due ? "scheduled" : "draft", channel, due],
    );
  });
}

// Claim once before any network request. A timeout or crash leaves the row for manual review, never an automatic retry.
async function deliverBatch() {
  const due = await query<Draft & { user_id: string }>(`with due as (
      select user_id,job_id from candidate_drafts where state='scheduled' and due_at<=now() order by due_at limit 10 for update skip locked), claimed as (
    update candidate_drafts d set state='review',revision=gen_random_uuid() from due
    where d.user_id=due.user_id and d.job_id=due.job_id returning d.*), attempts as (
      insert into candidate_deliveries(user_id,job_id,state,channel,revision)
      select user_id,job_id,'review',channel,revision from claimed on conflict do nothing returning user_id,job_id,revision)
    select claimed.* from claimed join attempts using(user_id,job_id,revision)`);
  let delivered = 0;
  const deliver = async (draft: (typeof due)[number]) => {
    const { user_id: id, job_id: job, data, revision } = draft;
    try {
      await transaction(async (q) => {
        const [current] = await q<Job>(
          eligible +
            ` and j.id=$2 and exists(select 1 from candidate_drafts d
          where d.user_id=$1 and d.job_id=$2 and d.revision=$3 and d.state='review' for update) for update of a,j,p`,
          [id, job, revision],
        );
        if (!current || current.fingerprint !== data.fingerprint) throw new Error();
        if (draft.channel === "ascend" && current.company_id && data.shared) {
          await submit(
            q,
            id,
            job,
            data.shared,
            Object.fromEntries(data.questions.map((x) => [x.label, x.answer])),
            data.message,
            revision,
            current.pdf_hash,
          );
        } else if (draft.channel === "gmail" && data.mailbox) {
          await deliverMail(id, data.mailbox, data.mail, q);
          await q("update candidate_deliveries set state='sent' where user_id=$1 and revision=$2", [id, revision]);
          await q("update candidate_drafts set state='sent',due_at=null where user_id=$1 and revision=$2", [id, revision]);
          await q("update applications set stage='applied',applied_at=now(),updated_at=now() where user_id=$1 and job_id=$2", [
            id,
            job,
          ]);
        } else throw new Error();
      });
      delivered++;
    } catch {
      /* Failure, changed data or uncertain delivery. The candidate must check. */
    }
  };
  for (let i = 0; i < due.length; i += 3) await Promise.all(due.slice(i, i + 3).map(deliver));
  return { claimed: due.length, delivered };
}

export async function deliverDue() {
  const stop = Date.now() + 210000;
  const result = { claimed: 0, delivered: 0 };
  do {
    const batch = await deliverBatch();
    result.claimed += batch.claimed;
    result.delivered += batch.delivered;
    if (batch.claimed < 10) break;
  } while (Date.now() < stop);
  return result;
}
