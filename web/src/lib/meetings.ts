import "server-only";
import { transaction } from "./db";
import { Refused } from "./hire";
import { modes, type MeetingRequest } from "./workflow";

const expired = "This interview changed or is no longer available. Refresh to see the latest details.";
function validate(text: unknown, max: number) {
  if (typeof text !== "string" || text.length > max || text.includes("\0"))
    throw new Refused("Check the length of your message.");
  return text.trim();
}
export async function propose(user: string, id: string, revision: string | null, request: MeetingRequest | null) {
  if (typeof id !== "string" || !/^([0-9a-f-]{36})$/.test(id) || (revision !== null && typeof revision !== "string"))
    throw new Refused(expired);
  await transaction(async (q) => {
    const [candidate] = await q(
      `select x.id,i.revision from candidates x join company_people p on p.company_id=x.company_id
      join companies c on c.id=x.company_id join jobs j on j.id=x.job_id and j.company_id=x.company_id
      left join interviews i on i.candidate_id=x.id
      where p.user_id=$1 and x.id=$2 and x.stage='interview' and c.status='approved' and j.live
      for update of x`,
      [user, id],
    );
    if (!candidate || candidate.revision !== revision) throw new Refused(expired);
    if (request === null) {
      if (
        !revision ||
        !(await q("delete from interviews where candidate_id=$1 and revision=$2 returning 1", [id, revision])).length
      )
        throw new Refused(expired);
      return;
    }
    const time = Date.parse(request?.starts);
    if (
      typeof request?.starts !== "string" ||
      !Number.isFinite(time) ||
      time <= Date.now() ||
      time > Date.now() + 180 * 86400000 ||
      typeof request.format !== "string" ||
      !Object.hasOwn(modes, request.format)
    )
      throw new Refused("Choose a format and a future time within 180 days.");
    const info = validate(request.instructions, 600);
    if (!info) throw new Refused("Add joining instructions or a meeting place.");
    const changed = await q(
      `insert into interviews(candidate_id,starts,format,instructions)
      values ($1,$2,$3,$4) on conflict(candidate_id) do update set starts=excluded.starts,format=excluded.format,
      instructions=excluded.instructions,status='proposed',reply='',revision=gen_random_uuid()
      where interviews.revision=$5 and interviews.status<>'accepted' returning 1`,
      [id, new Date(time), request.format, info, revision],
    );
    if (!changed.length) throw new Refused("Cancel the confirmed interview before proposing another time.");
  });
}
export async function respond(user: string, revision: string, status: "accepted" | "change", reply: string) {
  if (typeof revision !== "string" || !["accepted", "change"].includes(status)) throw new Refused(expired);
  const message = validate(reply, 500);
  if (status === "change" && !message) throw new Refused("Tell the hiring team when you are available.");
  await transaction(async (q) => {
    const [row] = await q(
      `select x.id from candidates x join interviews i on i.candidate_id=x.id
       join companies c on c.id=x.company_id join jobs j on j.id=x.job_id
       where x.user_id=$1 and i.revision::text=$2 and x.stage='interview' and j.live and c.status='approved' for update of x`,
      [user, revision],
    );
    if (
      !row ||
      !(
        await q(
          `update interviews set status=$3,reply=$4,revision=gen_random_uuid()
      where candidate_id=$1 and revision::text=$2 and (starts>now() or (status='proposed' and $3='change')) and
       (status='proposed' or (status='accepted' and $3='change')) returning 1`,
          [row.id, revision, status, message],
        )
      ).length
    )
      throw new Refused(expired);
  });
}
