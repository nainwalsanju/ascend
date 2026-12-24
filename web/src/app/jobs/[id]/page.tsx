import { Banknote, Briefcase, Clock, MapPin } from "lucide-react";
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { SiteFooter, SiteHeader } from "@/components/site";
import { CompanyLogo, pay, place } from "@/components/ui";
import { LEVELS } from "@/lib/classify";
import { EMPLOYMENT } from "@/lib/hire-types";
import { getJob } from "@/lib/match";
import type { JobDetail } from "@/lib/types";

/** The public page of a job posted on Ascend: something to share, and something search engines can list. */
async function find(id: string): Promise<JobDetail | null> {
  "use cache";
  cacheLife("minutes");
  if (!process.env.DATABASE_URL || !/^[\da-f-]{36}$/.test(id)) return null;
  const job = await getJob(`ascend:${id}`, []);
  return job && !job.closed ? job : null;
}

export async function generateMetadata({ params }: PageProps<"/jobs/[id]">): Promise<Metadata> {
  const { id } = await params;
  const job = await find(id);
  if (!job) return { title: "Job closed", robots: { index: false } };
  const description = `${job.company} is hiring in ${place(job)}. ${pay(job)}. ${job.description.replace(/\s+/g, " ").slice(0, 110)}…`;
  return { title: `${job.title} at ${job.company}`, description, alternates: { canonical: `/jobs/${id}` }, openGraph: { title: `${job.title} at ${job.company}`, description, type: "website" } };
}

const HOURS = { full_time: "FULL_TIME", part_time: "PART_TIME", contract: "CONTRACTOR", internship: "INTERN" } as const;
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** https://developers.google.com/search/docs/appearance/structured-data/job-posting */
function posting(job: JobDetail) {
  const month = job.pay_period === "month";
  const country = job.location.split(", ").at(-1)?.replace(" (partly from home)", "");
  return {
    "@context": "https://schema.org", "@type": "JobPosting", title: job.title, datePosted: job.listed_at, validThrough: job.expires_at,
    description: job.description.split(/\n\n+/).map((p) => `<p>${escape(p).replace(/\n/g, "<br>")}</p>`).join(""),
    identifier: { "@type": "PropertyValue", name: job.company, value: job.id }, employmentType: job.employment ? HOURS[job.employment] : undefined,
    hiringOrganization: { "@type": "Organization", name: job.company, sameAs: `https://${job.website}` },
    jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: job.location.split(", ")[0], addressCountry: country } },
    ...(job.remote ? { jobLocationType: "TELECOMMUTE", applicantLocationRequirements: { "@type": "Country", name: country } } : {}),
    baseSalary: { "@type": "MonetaryAmount", currency: job.pay_currency, value: { "@type": "QuantitativeValue", minValue: job.pay_min! / (month ? 12 : 1), maxValue: job.pay_max! / (month ? 12 : 1), unitText: month ? "MONTH" : "YEAR" } },
  };
}

async function Job({ params }: PageProps<"/jobs/[id]">) {
  const { id } = await params;
  const job = await find(id);
  if (!job) return (
    <div className="py-16"><h1 className="text-4xl">This job has closed</h1><p className="mt-3 text-lg text-stone">The company is not taking applications for it any more.</p><Link href="/" className="btn btn-main mt-6">Find open jobs</Link></div>
  );
  const apply = `/app?view=jobs&job=${encodeURIComponent(job.id)}&apply=1`;
  return (
    <article className="py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(posting(job)).replace(/</g, "\\u003c") }} />
      <div className="flex items-start gap-5">
        <CompanyLogo domain={job.domain} name={job.company} size={64} />
        <div className="min-w-0"><h1 className="text-4xl sm:text-5xl">{job.title}</h1><p className="mt-2 text-xl text-stone">{job.company}</p></div>
      </div>
      <ul className="mt-7 flex flex-wrap gap-x-7 gap-y-2 text-lg [&_svg]:size-5 [&_svg]:text-stone [&>li]:flex [&>li]:items-center [&>li]:gap-2">
        <li><MapPin aria-hidden />{place(job)}</li>
        <li><Banknote aria-hidden />{pay(job)}</li>
        <li><Briefcase aria-hidden />{LEVELS[job.level]}{job.employment ? `, ${EMPLOYMENT[job.employment].toLowerCase()}` : ""}</li>
        <li><Clock aria-hidden />Posted {new Date(job.listed_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}</li>
      </ul>
      <Link href={apply} prefetch={false} className="btn btn-main mt-7">Apply for this job</Link>
      <h2 className="mt-12 text-2xl">About the job</h2>
      <p className="mt-3 max-w-[70ch] text-lg whitespace-pre-line">{job.description}</p>
      {job.skills.length > 0 && <><h2 className="mt-10 text-2xl">What they ask for</h2><ul className="mt-4 flex flex-wrap gap-2">{job.skills.map((s) => <li key={s} className="chip">{s}</li>)}</ul></>}
      <h2 className="mt-10 text-2xl">About {job.company}</h2>
      {job.about && <p className="mt-3 max-w-[70ch] text-lg whitespace-pre-line">{job.about}</p>}
      <p className="mt-3 text-lg"><a className="link" href={`https://${job.website}`} rel="noopener noreferrer nofollow" target="_blank">{job.website}</a></p>
      <p className="mt-10 max-w-[60ch] text-stone">Applying is free. If anyone asks you for money for this job, do not pay, and report it from the job in your Ascend account.</p>
    </article>
  );
}

export default function JobPage(props: PageProps<"/jobs/[id]">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-5"><Suspense fallback={<p role="status" className="py-16 text-stone">Opening the job…</p>}><Job {...props} /></Suspense></main>
      <SiteFooter />
    </>
  );
}
