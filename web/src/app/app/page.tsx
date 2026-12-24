import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { Account } from "@/components/account";
import { Start } from "@/components/start";
import { Workspace } from "@/components/workspace";
import { requireUser } from "@/lib/auth";
import { invitations } from "@/lib/apply";
import { reviewQueue } from "@/lib/hire";
import { findJobs } from "@/lib/match";
import * as person from "@/lib/person";
import * as actions from "./actions";
import { Loading } from "./loading-view";

export const metadata: Metadata = { title: "Your jobs", robots: { index: false } };
export const maxDuration = 300; // the owner can start a job scan from here

async function Home() {
  const user = await requireUser();
  const invite = (await cookies()).get("ascend_invite")?.value;
  if (invite) await person.claimInvite(user.id, invite);

  const { facts, search, skills, resume_name, open_to_work, is_owner, ready_at } = await person.getPerson(user.id);
  const me = { facts, search, skills, resume_name, open_to_work };
  if (!ready_at) return <Start me={me.facts.email ? me : { ...me, facts: { ...facts, email: user.email } }} />;

  const stages = await person.applicationStages(user.id);
  const hide = Object.entries(stages).filter(([, s]) => s !== "saved").map(([id]) => id);
  const [found, applications, saved, asking, owner, review] = await Promise.all([
    findJobs(search, skills, { hide }), person.listApplications(user.id), person.savedAnswers(user.id), invitations(user.id), is_owner ? person.ownerNumbers() : null, is_owner ? reviewQueue() : null,
  ]);
  return <Workspace me={me} found={found} stages={stages} applications={applications} saved={saved} invitations={asking} actions={actions} account={<Account email={user.email} owner={owner} review={review} />} />;
}

export default function Page() {
  return <Suspense fallback={<Loading />}><Home /></Suspense>;
}
