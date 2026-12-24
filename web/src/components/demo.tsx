"use client";

import type { Application } from "@/lib/types";
import { questionKey } from "@/lib/answers";
import type { Actions, Found, Me } from "./api";
import { Workspace } from "./workspace";

const nothing = async () => {};
/** The demo keeps everything on the screen only: no account, no saving, nothing sent. */
const actions: Actions = {
  saveFacts: nothing, saveSearch: nothing, saveSkills: nothing, setStage: nothing, saveNote: nothing, forgetAnswer: nothing,
  saveAnswer: async (_job, question) => questionKey(question),
  uploadResume: async () => ({ error: "Uploading is switched off in the demo." }),
};

export function Demo({ me, found, applications }: { me: Me; found: Found; applications: Application[] }) {
  const stages = Object.fromEntries(applications.map((a) => [a.job_id, a.stage]));
  return <Workspace demo me={me} found={found} stages={stages} applications={applications} saved={[]} actions={actions} />;
}
