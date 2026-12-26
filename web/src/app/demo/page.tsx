import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Demo } from "@/components/demo";
import { DEMO_FACTS, DEMO_RESUME, DEMO_SEARCH, DEMO_SKILLS, sampleApplications } from "@/lib/demo";
import { findJobs } from "@/lib/match";
import { Loading } from "../app/loading-view";

export const metadata: Metadata = { title: "Demo", description: "Look around Ascend with a made-up person and today's real open jobs. Nothing is saved or sent." };

async function Load() {
  await connection();
  const found = await findJobs(DEMO_SEARCH, DEMO_SKILLS);
  return <Demo me={{ facts: DEMO_FACTS, search: DEMO_SEARCH, skills: DEMO_SKILLS, resume_name: DEMO_RESUME, open_to_work: true }} found={found} applications={sampleApplications(found.jobs)} />;
}

export default function DemoPage() {
  return <Suspense fallback={<Loading />}><Load /></Suspense>;
}
