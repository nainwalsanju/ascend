import type { Metadata } from "next";
import { Suspense } from "react";
import { Account } from "@/components/account";
import { Hire } from "@/components/hire";
import { NewCompany } from "@/components/hire-company";
import { requireUser } from "@/lib/auth";
import { companyOf } from "@/lib/hire";
import { settle } from "@/lib/pay";
import { Loading } from "../app/loading-view";
import * as actions from "./actions";
import { loadHire } from "./state";

export const metadata: Metadata = { title: "Hiring", robots: { index: false } };

async function Home() {
  const user = await requireUser();
  let company = await companyOf(user.id);
  if (!company) return <NewCompany email={user.email} />;
  if (await settle(company)) company = (await companyOf(user.id)) ?? company; // paid, but closed the tab before coming back
  return <Hire initial={await loadHire(company)} actions={actions} account={<Account email={user.email} owner={null} review={null} />} />;
}

export default function Page() {
  return <Suspense fallback={<Loading />}><Home /></Suspense>;
}
