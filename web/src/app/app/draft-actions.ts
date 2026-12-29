"use server";

import {arm} from "@/lib/timing";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { decide, prepare, workspace } from "@/lib/drafts";
import type { Decision, Edits } from "@/lib/draft-types";
import { beginGmail, disconnect } from "@/lib/gmail";
import { Refused } from "@/lib/hire";
import { query } from "@/lib/db";
import { activity, changeNote } from "@/lib/outreach";
import type { NoteAction } from "@/lib/activity-types";

export async function loadActivity() {
  return activity((await requireUser()).id);
}

export async function updateOutreach(action: NoteAction) {
  const user = await requireUser();
  try {
    await changeNote(user.id, action);
    const backup=action.kind==="schedule"&&action.note.channel==="gmail"&&!(await arm({kind:"delivery"},action.due));
    return { data: await activity(user.id),backup };
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    throw e;
  }
}

export async function loadDrafts() {
  return workspace((await requireUser()).id);
}

export async function prepareDrafts(ids: string[], ai: boolean) {
  const user = await requireUser();
  try {
    return { notice: await prepare(user, ids, ai === true), inbox: await workspace(user.id) };
  } catch (e) {
    if (e instanceof Refused) return { notice: e.message };
    throw e;
  }
}

export async function changeDraft(revision: string, edits: Edits, decision: Decision) {
  const user = await requireUser();
  try {
    if (typeof revision !== "string" || !/^[a-f0-9-]{36}$/i.test(revision)) throw new Refused("Choose a saved draft.");
    await decide(user.id, revision, edits, decision);
    const backup=(decision.kind==="ascend"||decision.kind==="gmail")&&!(await arm({kind:"delivery"},decision.due));
    return { inbox: await workspace(user.id),backup };
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    throw e;
  }
}

export async function connectGmail() {
  const user = await requireUser();
  const { url, cookie } = beginGmail(user.id);
  (await cookies()).set("__Host-gmail-connect", cookie, { path: "/", secure: true, httpOnly: true, sameSite: "lax", maxAge: 600 });
  redirect(url);
}

export async function disconnectGmail() {
  const user = await requireUser();
  await disconnect(user.id);
  return workspace(user.id);
}

export async function editSaved(key: string, answer: string) {
  const user = await requireUser();
  if (typeof answer !== "string" || !answer.trim() || answer.length > 5000 || typeof key !== "string")
    throw new Error("Invalid answer");
  const rows = await query("update saved_answers set answer=$3,updated_at=now() where user_id=$1 and qkey=$2 returning 1", [
    user.id,
    key,
    answer.trim(),
  ]);
  if (!rows.length) throw new Error("Refresh your profile");
}
