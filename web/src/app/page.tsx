import { cacheLife } from "next/cache";
import Link from "next/link";
import { Contours } from "@/components/contours";
import { Finder } from "@/components/finder";
import { SiteFooter, SiteHeader } from "@/components/site";
import { countOpenJobs, findJobs } from "@/lib/match";
import { REPO } from "@/lib/site";

async function today() {
  "use cache";
  cacheLife("hours");
  if (!process.env.DATABASE_URL) return null; // a preview build has no database, so the page shows without its numbers
  const [open, first] = await Promise.all([countOpenJobs(), findJobs({ roles: [], levels: [], workIn: ["IN"], remoteOnly: false }, [])]);
  return { open, first: { ...first, jobs: first.jobs.slice(0, 6) } };
}

export default async function Landing() {
  const now = await today();
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <div className="relative overflow-hidden">
          <Contours className="absolute -top-52 hidden h-[46rem] w-[860px] opacity-60 [mask-composite:intersect] sm:block [mask-image:linear-gradient(to_right,transparent_12%,black_55%),linear-gradient(to_bottom,black_48%,transparent_70%)] -right-24 lg:-right-10 lg:opacity-100" />
          <div className="relative mx-auto max-w-6xl px-5 pt-12 pb-20 sm:pt-20">
            <h1 className="max-w-[12em] text-5xl sm:text-6xl lg:text-7xl">See the jobs you can really take.</h1>
            <p className="mt-6 max-w-[36em] text-xl text-stone">{now ? `${now.open.jobs.toLocaleString("en")} open jobs` : "Open jobs"} in every kind of work, read each day from {now ? `${now.open.companies} companies’` : "companies’"} own job pages. The ones you would need a visa for stay out of your way.</p>
            <div className="mt-10">{now && <Finder first={now.first} />}</div>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/auth/sign-up" className="btn btn-main">Match them to your resume</Link>
              <Link href="/demo" className="btn">Look around first</Link>
            </div>
          </div>
        </div>

        <div className="border-y border-line bg-snow">
          <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-5 py-20 lg:grid-cols-[17rem_1fr]">
            <h2 className="text-3xl">Looking for work</h2>
            <dl className="max-w-2xl space-y-8 text-lg [&_dd]:mt-1 [&_dd]:text-stone [&_dt]:font-semibold">
              <div><dt>Upload your resume</dt><dd>Ascend finds your skills in it and counts how many each job asks for. You see which ones match and which are missing.</dd></div>
              <div><dt>Answer each question once</dt><dd>Ascend prepares answers for supported forms. See what needs your review in Tasks, alongside interview invitations and replies.</dd></div>
              <div><dt>Let companies ask you</dt><dd>If you switch it on, companies that are hiring can find you by your skills. They learn your name only when you say yes.</dd></div>
              <div><dt>Follow every application</dt><dd>One list from saved to offer. For jobs posted here, you see what the company decided.</dd></div>
            </dl>
          </div>
        </div>

        <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-5 py-20 lg:grid-cols-[17rem_1fr]">
          <h2 className="text-3xl">Hiring</h2>
          <div className="max-w-2xl text-lg">
            <p>Post a job and see who fits it, which skills each person has, and who else you could invite. Any kind of work, any size of company.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/employers" className="btn btn-main">How hiring works</Link>
              <Link href="/demo/hire" className="btn">See it with sample people</Link>
            </div>
          </div>
        </div>

        <div className="border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-5 py-20 lg:grid-cols-[17rem_1fr]">
            <h2 className="text-3xl">What it will not do</h2>
            <ul className="max-w-2xl space-y-5 text-lg text-stone [&_strong]:font-semibold [&_strong]:text-ink">
              <li><strong>Charge you for finding work.</strong> If anyone asks you for money to get a job, it is a scam. Report it and we take it down.</li>
              <li><strong>Apply without permission.</strong> Auto-apply starts off. You can set a daily limit for eligible Ascend jobs. You submit outside forms yourself.</li>
              <li><strong>Guess.</strong> If you have not told Ascend something, it asks. Questions about gender, race or health are always left to you.</li>
              <li><strong>Keep you in.</strong> Download everything you stored, or delete it, from your account page.</li>
            </ul>
          </div>
        </div>

        <div className="mx-auto max-w-6xl px-5 pb-24">
          <div className="max-w-2xl lg:ml-[21rem]">
            <h2 className="text-2xl">Want it to fill in the forms too?</h2>
            <p className="mt-2 text-lg text-stone">There is an edition for software engineers that runs on your own computer. It opens each form in a real browser, fills it in, and sends it when you approve. <a className="link" href={REPO}>Get the code on GitHub</a></p>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
