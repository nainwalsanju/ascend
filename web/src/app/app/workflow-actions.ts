"use server";
import { requireUser } from "@/lib/auth";
import { Refused } from "@/lib/hire";
import { agentInfo, configure, runAgent, unavailableBoards } from "@/lib/agent";
import { respond, propose } from "@/lib/meetings";
import type { MeetingRequest, Settings } from "@/lib/workflow";
import { activity } from "@/lib/outreach";

import { addUpdate, assignAssessment, finishUpdate, respondAssessment, updatesFor } from "@/lib/updates";
import type { Imported, RequestTask } from "@/lib/update-types";

export async function importNote(note: Imported) {
  return action((id) => addUpdate(id, note));
}
export async function changeUpdate(key: string, op: "done" | "delete" | "reopen") {
  return action((id) => finishUpdate(id, key, op));
}
export async function setAssessment(person: string, revision: string | null, task: RequestTask | null) {
  return action((id) => assignAssessment(id, person, revision, task));
}
export async function replyAssessment(revision: string, state: "done" | "declined") {
  return action((id) => respondAssessment(id, revision, state));
}
export async function taskData() {
  const user = await requireUser();
  const [agent, data, updates] = await Promise.all([agentInfo(user.id), activity(user.id), updatesFor(user.id)]);
  return { agent, data, updates };
}
async function action(change: (id: string) => Promise<void>) {
  const user = await requireUser();
  try {
    await change(user.id);
    return { ok: true as const };
  } catch (e) {
    return { error: e instanceof Refused ? e.message : "The update could not be confirmed. Refresh to check." };
  }
}
export async function saveSettings(settings: Settings, agreed: boolean, version: string) {
  return action(async (id) => {
    if (settings?.mode === "apply" && agreed !== true)
      throw new Refused("Confirm what will be shared before enabling direct applications.");
    if (typeof version !== "string") throw new Refused("Refresh your settings.");
    await configure(id, settings, version);
  });
}
export async function startSearch(revision: string | null) {
  return action(async (id) => {
    if (typeof revision !== "string" || !(await runAgent(id, await unavailableBoards(), revision)))
      throw new Refused("Enable daily matching first. Each account can run once per UTC day.");
  });
}
export async function replyInterview(revision: string, status: "accepted" | "change", reply: string) {
  return action((id) => respond(id, revision, status, reply));
}
export async function offerInterview(candidate: string, revision: string | null, request: MeetingRequest | null) {
  return action((id) => propose(id, candidate, revision, request));
}
