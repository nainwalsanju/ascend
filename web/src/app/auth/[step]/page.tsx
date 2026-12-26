import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AuthForm, type Step } from "@/components/auth-form";
import { Mark } from "@/components/ui";
import { safeNext } from "@/lib/site";

const TITLES: Record<Step, string> = { "sign-in": "Sign in", "sign-up": "Create your account", reset: "Reset your password" };

export const generateStaticParams = () => Object.keys(TITLES).map((step) => ({ step }));

export async function generateMetadata({ params }: PageProps<"/auth/[step]">): Promise<Metadata> {
  return { title: TITLES[(await params).step as Step], robots: { index: false } };
}

async function Form({ params, searchParams }: PageProps<"/auth/[step]">) {
  const { step } = await params;
  if (!(step in TITLES)) notFound();
  const { invited, next } = await searchParams;
  return <AuthForm key={step} step={step as Step} invited={invited === "1"} next={safeNext(next)} />;
}

export default function AuthPage(props: PageProps<"/auth/[step]">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-5 py-10 sm:py-16">
      <Link href="/" className="mb-10 inline-flex items-center gap-2.5 font-head text-2xl font-semibold"><Mark /> Ascend</Link>
      <Suspense><Form {...props} /></Suspense>
    </main>
  );
}
