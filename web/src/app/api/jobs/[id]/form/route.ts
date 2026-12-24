import type { NextRequest } from "next/server";
import { cacheLife } from "next/cache";
import { answerForm } from "@/lib/answers";
import { query } from "@/lib/db";
import { readForm } from "@/lib/form";
import { json, viewer } from "@/lib/http";
import { savedAnswers } from "@/lib/person";

/** The questions are the same for everyone, so an employer's site is asked at most once an hour per job. */
async function formOf(ats: string, board: string, jobId: string) {
  "use cache";
  cacheLife("hours");
  return readForm(ats, board, jobId);
}

export async function GET(req: NextRequest, { params }: RouteContext<"/api/jobs/[id]/form">) {
  const { id } = await params;
  const who = await viewer(req.nextUrl.searchParams);
  if (!who) return json({ error: "Sign in again to see your answers." }, 401);
  const [job] = await query<{ ats: string; board: string; ats_job_id: string; company: string; countries: string[] }>(
    "select ats, board, ats_job_id, company, countries from jobs where id = $1 and company_id is null", // jobs posted here have their own form
    [decodeURIComponent(id)],
  );
  if (!job) return json({ error: "This job is no longer listed." }, 404);
  try {
    const form = await formOf(job.ats, job.board, job.ats_job_id);
    const saved = who.userId ? Object.fromEntries((await savedAnswers(who.userId)).map((a) => [a.qkey, a.answer])) : {};
    return json({ open: form.open, complete: form.complete, questions: answerForm(form.fields, job, who.facts, who.search.workIn, saved, who.resume_name) });
  } catch {
    return json({ error: `${job.company}'s form could not be read just now. Open it on their site, or try again in a minute.` }, 502);
  }
}
