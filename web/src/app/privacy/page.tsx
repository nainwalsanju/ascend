import type { Metadata } from "next";
import Link from "next/link";
import { Mark } from "@/components/ui";

export const metadata: Metadata = { title: "Privacy", description: "What Ascend keeps, who can see it, and how to remove it." };

export default function Privacy() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-8">
      <Link href="/" className="inline-flex items-center gap-2.5 font-head text-2xl font-semibold"><Mark /> Ascend</Link>
      <h1 className="mt-12 text-4xl">Privacy</h1>
      <p className="mt-3 text-lg text-stone">Last changed 25 December 2026.</p>
      <div className="mt-8 space-y-8 text-lg [&_h2]:text-2xl [&_h3]:mt-4 [&_h3]:text-lg [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
        <section><h2>If you are looking for work</h2>
          <h3>What Ascend keeps</h3><ul>
            <li>Your name, email and password. The password is stored scrambled, so nobody can read it.</li>
            <li>What you add: your details, skills, what you want, saved answers, applications and notes.</li>
            <li>Your resume: its text, and the PDF itself if it is 2 MB or smaller.</li>
          </ul>
          <h3>What companies see</h3><ul>
            <li>Nothing, until you choose one of the two below. Both start switched off.</li>
            <li>If you apply to a job posted on Ascend, that company gets exactly what the page shows you before you send it. Take the application back and they lose access.</li>
            <li>If you let companies find you, approved companies see your job title, city, country, years of experience, notice period and skills. They do not see your name, contact details, current company, pay or resume unless you say yes to them.</li>
            <li>Jobs on other companies&rsquo; own sites get nothing from Ascend. You copy your answers and send them yourself.</li>
            <li>A company may have saved your details on its own computers while it had access. Ascend cannot remove those, so ask the company.</li>
          </ul>
        </section>
        <section><h2>If you are hiring</h2><p>Ascend keeps your company&rsquo;s details, logo, jobs, notes and invitations, your email, and a record of payments if you make any. Your company, jobs and logo are public once approved. Your email is seen only by the person who checks new companies. Card details go to the payment company and never reach Ascend.</p></section>
        <section><h2>Where it is kept</h2><p>In a database run by Neon in Singapore, on a website run by Vercel. Neon also sends the sign-in codes. Both process it on Ascend&rsquo;s behalf.</p></section>
        <section><h2>What never happens</h2><p>Your details are not sold, and Ascend does not send them to an AI. Matching is plain counting of skills. There are no ads and no tracking. One cookie keeps you signed in. Answers about gender, race, health and similar are never filled in for you. Whoever runs Ascend can reach the database to keep it working.</p></section>
        <section><h2>Removing it</h2><p>Your account page has a button that downloads everything and one that deletes everything, including what companies here can see. Deleting is immediate. Database backups that still hold it are gone within a week.</p></section>
        <section><h2>Questions</h2><p>Open an issue on <a className="link" href="https://github.com/nainwalsanju/ascend/issues">GitHub</a>. Issues are public, so leave personal details out.</p></section>
      </div>
    </main>
  );
}
