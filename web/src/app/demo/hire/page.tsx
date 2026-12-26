import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { HireDemo } from "@/components/hire-demo";
import { demoHire } from "@/lib/demo-hire";
import { Loading } from "../../app/loading-view";

export const metadata: Metadata = { title: "Hiring demo", description: "Look around the hiring side of Ascend with a made-up company and made-up people. Nothing is saved or sent." };

async function Load() {
  await connection(); // the sample dates count back from today
  return <HireDemo {...demoHire()} />;
}

export default function HireDemoPage() {
  return <Suspense fallback={<Loading />}><Load /></Suspense>;
}
