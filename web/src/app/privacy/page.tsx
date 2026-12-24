import type { Metadata } from "next";
import Link from "next/link";
import { Mark } from "@/components/ui";

export const metadata: Metadata = { title: "Privacy", description: "What Ascend keeps, where it is kept, and how to remove it." };

export default function Privacy() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-8">
      <Link href="/" className="inline-flex items-center gap-2.5 font-head text-2xl font-semibold"><Mark /> Ascend</Link>
      <h1 className="mt-12 text-4xl">Privacy</h1>
      <p className="mt-3 text-lg text-stone">Last changed 25 December 2026.</p>
      <div className="mt-8 space-y-8 text-lg [&_h2]:text-2xl [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
        <section><h2>What Ascend keeps</h2><ul>
          <li>Your name, email and password. The password is stored scrambled, so nobody can read it.</li>
          <li>What you add: your details, skills, what you want, saved answers, applications and notes.</li>
          <li>The text of your resume and its file name. The PDF itself is not kept.</li>
        </ul></section>
        <section><h2>Where it is kept</h2><p>In a database run by Neon in Singapore, on a website run by Vercel. Neon also sends the sign-in codes. Both process it on Ascend&rsquo;s behalf.</p></section>
        <section><h2>Who sees it</h2><p>You. It is not sold, shared with employers or sent to an AI. Whoever runs Ascend can reach the database to keep it working, and otherwise sees only how many accounts there are.</p></section>
        <section><h2>What Ascend does not collect</h2><p>There are no ads and no tracking. One cookie keeps you signed in. Answers about gender, race, health and similar are never filled in or kept.</p></section>
        <section><h2>Removing it</h2><p>Your account page has a button that downloads everything and one that deletes everything. Deleting is immediate. Database backups that still hold it are gone within a week.</p></section>
        <section><h2>Questions</h2><p>Open an issue on <a className="link" href="https://github.com/nainwalsanju/ascend/issues">GitHub</a>. Issues are public, so leave personal details out.</p></section>
      </div>
    </main>
  );
}
