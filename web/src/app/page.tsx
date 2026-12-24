import { cacheLife } from "next/cache";
import Link from "next/link";
import { Contours } from "@/components/contours";
import { Finder } from "@/components/finder";
import { Mark } from "@/components/ui";
import { countOpenJobs, findJobs } from "@/lib/match";

const REPO = "https://github.com/nainwalsanju/ascend";

async function today() {
  "use cache";
  cacheLife("hours");
  if (!process.env.DATABASE_URL) return null; // a preview build has no database, so the page shows without its numbers
  const [open, first] = await Promise.all([countOpenJobs(), findJobs({ roles: ["backend"], levels: [], workIn: ["IN"], remoteOnly: false }, [])]);
  return { open, first };
}

export default async function Landing() {
  const now = await today();
  return (
    <>
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5">
        <Link href="/" className="flex items-center gap-2.5 font-head text-2xl font-semibold"><Mark /> Ascend</Link>
        <nav aria-label="Account" className="flex items-center gap-1">
          <Link href="/auth/sign-in" className="btn btn-quiet">Sign in</Link>
          <Link href="/auth/sign-up" className="btn hidden sm:inline-flex">Create account</Link>
        </nav>
      </header>
      <main className="flex-1">
        <div className="relative overflow-hidden">
          <Contours className="absolute -top-10 hidden h-[125%] w-[860px] opacity-60 sm:block [mask-image:linear-gradient(to_right,transparent_12%,black_55%)] -right-24 lg:-right-10 lg:opacity-100" />
          <div className="relative mx-auto max-w-6xl px-5 pt-14 pb-20 sm:pt-24 sm:pb-28">
            <h1 className="max-w-[13em] text-5xl sm:text-6xl lg:text-7xl">Software jobs that fit you, with your answers ready.</h1>
            <p className="mt-6 max-w-[34em] text-xl text-stone">Ascend reads the job boards of {now ? `${now.open.companies} companies` : "software companies"} every day, shows the jobs you can take from where you live, and gets your answers ready for each application form.</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/auth/sign-up" className="btn btn-main">Create an account</Link>
              <Link href="/demo" className="btn">Look around first</Link>
            </div>
          </div>
        </div>

        {now && <div className="mx-auto max-w-6xl px-5 pb-20">
          <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[17rem_1fr]">
            <div>
              <h2 className="text-3xl">Open right now</h2>
              <p className="mt-2 text-stone">{now.open.jobs.toLocaleString("en")} software jobs, read straight from each company&rsquo;s own job board. No account needed to look.</p>
            </div>
            <Finder first={{ ...now.first, jobs: now.first.jobs.slice(0, 5) }} />
          </div>
        </div>}

        <div className="border-y border-line bg-snow">
          <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-5 py-20 lg:grid-cols-[17rem_1fr]">
            <h2 className="text-3xl">How it works</h2>
            <dl className="max-w-2xl space-y-8 text-lg [&_dd]:mt-1 [&_dd]:text-stone [&_dt]:font-semibold">
              <div><dt>Upload your resume</dt><dd>Ascend finds your skills in it and counts how many each job asks for. You can see exactly which ones match and which are missing.</dd></div>
              <div><dt>Say where you can work</dt><dd>Jobs in countries where you would need a visa stay out of your list. So do “remote” jobs that turn out to be for one country only.</dd></div>
              <div><dt>Answer each question once</dt><dd>Ascend reads the real application form, fills in what you have already told it, and shows what is left. Copy, check and send it yourself.</dd></div>
              <div><dt>Follow every application</dt><dd>One list from saved to offer, with your notes.</dd></div>
            </dl>
          </div>
        </div>

        <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-5 py-20 lg:grid-cols-[17rem_1fr]">
          <h2 className="text-3xl">What it will not do</h2>
          <ul className="max-w-2xl space-y-5 text-lg text-stone [&_strong]:font-semibold [&_strong]:text-ink">
            <li><strong>Apply for you.</strong> Only you press send.</li>
            <li><strong>Guess.</strong> If you have not told Ascend something, it asks. Questions about gender, race or health are always left to you.</li>
            <li><strong>Keep you in.</strong> Download everything you stored, or delete it, from your account page.</li>
          </ul>
        </div>

        <div className="mx-auto max-w-6xl px-5 pb-24">
          <div className="max-w-2xl lg:ml-[21rem]">
            <h2 className="text-2xl">Want it to fill in the forms too?</h2>
            <p className="mt-2 text-lg text-stone">There is an edition that runs on your own computer. It opens each form in a real browser, fills it in, and sends it when you approve. <a className="link" href={REPO}>Get the code on GitHub</a></p>
          </div>
        </div>
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-x-8 gap-y-2 px-5 py-8 text-stone">
          <p>Company names and icons belong to those companies. Ascend is not connected to them.</p>
          <p className="flex gap-6"><Link className="link" href="/privacy">Privacy</Link><a className="link" href={REPO}>Source code</a></p>
        </div>
      </footer>
    </>
  );
}
