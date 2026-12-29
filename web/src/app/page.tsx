import { cacheLife } from "next/cache";
import Link from "next/link";
import { ArrowRight, CirclePlay, LockKeyhole, Check, CircleCheck, Clock3, UserRoundCheck } from "lucide-react";
import { Finder } from "@/components/finder";
import { Journey } from "@/components/journey";
import { SiteFooter, SiteHeader } from "@/components/site";
import { countOpenJobs, findJobs } from "@/lib/match";

async function today() {
  "use cache";
  cacheLife("hours");
  if (!process.env.DATABASE_URL) return null;
  const [open, first] = await Promise.all([
    countOpenJobs(),
    findJobs({ roles: [], levels: [], workIn: ["IN"], remoteOnly: false }, []),
  ]);
  return { open, first: { ...first, jobs: first.jobs.slice(0, 6) } };
}
export default async function Landing() {
  const now = await today();
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <section className="hero">
          <div>
            <div className="eyebrow">
              <span className="size-2 rounded-full bg-meadow" aria-hidden />
              {now ? now.open.jobs.toLocaleString("en") + " open roles" : "Find your next role"} <span aria-hidden>·</span>{" "}
              Updated daily
            </div>
            <h1>
              From job search
              <br />
              <em>to interview.</em>
            </h1>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-stone">
              Find roles that match your skills. Let Ascend prepare your applications and keep every reply, assessment and
              interview in one place.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link className="btn btn-main" href="/auth/sign-up">
                Start my search <ArrowRight size={18} aria-hidden />
              </Link>
              <Link className="btn" href="/demo">
                <CirclePlay size={18} aria-hidden /> Try the demo
              </Link>
            </div>
            <p className="mt-5 flex items-center gap-2 text-sm text-stone">
              <LockKeyhole size={15} aria-hidden /> Free for candidates. Auto-apply starts off.
            </p>
          </div>
          <Journey />
        </section>
        {now && (
          <section id="openings" className="border-y border-line bg-snow">
            <div className="mx-auto max-w-6xl px-5 py-12 sm:py-16">
              <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-3xl sm:text-4xl">Explore open roles</h2>
                <span className="text-sm text-stone">
                  {now.open.companies.toLocaleString("en")} companies · Filter by where you can work
                </span>
              </div>
              <Finder first={now.first} />
            </div>
          </section>
        )}
        <section id="how" className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="text-3xl sm:text-4xl">What Ascend does for you</h2>
          <div className="mt-8 grid gap-8 sm:grid-cols-3">
            {[
              {
                icon: Clock3,
                title: "Search on your schedule",
                copy: "Choose your days, time zone and daily limit. Ascend checks the latest jobs against the roles and skills you picked.",
              },
              {
                icon: UserRoundCheck,
                title: "Decide what gets sent",
                copy: "Use saved answers and optional AI drafts. Enable auto-apply for eligible Ascend roles. You submit outside forms on the employer’s site.",
              },
              {
                icon: CircleCheck,
                title: "Follow every step",
                copy: "See delivery receipts and interview invitations. Paste an outside reply to track a deadline. Gmail access is send-only.",
              },
            ].map(({ icon: Icon, title, copy }) => (
              <div key={title}>
                <Icon className="mb-4 text-lake" aria-hidden />
                <h3 className="text-xl">{title}</h3>
                <p className="mt-2 text-stone">{copy}</p>
              </div>
            ))}
          </div>
          <div className="mt-12 flex flex-wrap items-center justify-between gap-5 rounded-2xl bg-lake-soft p-6 sm:p-9">
            <div>
              <h2 className="text-2xl">Hiring for your team?</h2>
              <p className="mt-2 flex items-center gap-2 text-stone">
                <Check className="size-4 shrink-0" aria-hidden />
                Find interested candidates and coordinate interviews.
              </p>
            </div>
            <Link className="btn" href="/employers">
              Explore hiring <ArrowRight size={17} aria-hidden />
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
