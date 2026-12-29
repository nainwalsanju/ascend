import type { Metadata } from "next";
import Link from "next/link";
import { Mark } from "@/components/ui";

export const metadata: Metadata = { title: "Privacy", description: "What Ascend keeps, who can see it, and how to remove it." };

export default function Privacy() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-8">
      <Link href="/" className="inline-flex items-center gap-2.5 font-head text-2xl font-semibold"><Mark /> Ascend</Link>
      <h1 className="mt-12 text-4xl">Privacy</h1>
      <p className="mt-3 text-lg text-stone">Last changed 27 December 2026.</p>
      <div className="mt-8 space-y-8 text-lg [&_h2]:text-2xl [&_h3]:mt-4 [&_h3]:text-lg [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5">
        <section><h2>If you are looking for work</h2>
          <h3>What Ascend keeps</h3><ul>
            <li>Your name, email and password. The password is stored scrambled, so nobody can read it.</li>
            <li>What you add: your details, skills, what you want, saved answers, applications and notes.</li>
            <li>Your resume: its text, and the PDF itself if it is 2 MB or smaller.</li>
          </ul>
          <h3>What companies see</h3><ul>
            <li>You choose when to share your details. Discovery and daily matching start switched off.</li>
            <li>For a manual application, the company sees the details you review before sending. Withdrawing removes its access.</li>
            <li>If you turn on auto-apply, eligible Ascend employers receive your saved PDF, name, contact details, location, links, employment details, skills and notice period, up to your daily limit. A profile or PDF change pauses automatic applications until you confirm again.</li>
            <li>If you let companies find you, approved companies see your job title, city, country, years of experience, notice period and skills. They do not see your name, contact details, current company, pay or resume unless you say yes to them.</li>
            <li>You submit outside forms on the company&rsquo;s site. If you approve a scheduled email, only its subject and body go to the address you entered, from your connected account.</li>
            <li>A company may have saved your details on its own computers while it had access. Ascend cannot remove those, so ask the company.</li>
          </ul>
        </section>
        <section><h2>If you are hiring</h2><p>Ascend keeps your company&rsquo;s details, logo, jobs, notes and invitations, your email, and a record of payments if you make any. Your company, jobs and logo are public once approved. Your email is seen only by the person who checks new companies. Card details go to the payment company and never reach Ascend.</p></section>
        <section><h2>Where it is kept</h2><p>In a database run by Neon in Singapore, on a website run by Vercel. Neon also sends the sign-in codes. Both process it on Ascend&rsquo;s behalf.</p></section>
        <section><h2>Daily matching and interviews</h2>
          <p>Ascend stores your automation choices and run history in your private account. Turn off future searches in Tasks. Review any separately scheduled emails in Applications and Messages.</p>
          <p>Only you and the hiring team for that application see the proposed time, instructions and replies. Withdrawing the application removes the interview from Ascend. Remove any downloaded calendar copies yourself.</p>
        </section>
        <section><h2>Employer updates and assessments</h2>
          <p>Gmail can send approved messages. Ascend cannot read your inbox. Text you paste into Tasks stays private to your account. Delete a note there or export it with your account data. Leave out codes and private access links.</p>
          <p>For an Ascend application, the hiring team and the applicant can see a shared assessment, its deadline and the applicant’s response. Withdrawing removes the shared assessment. External assessment sites have their own privacy policies.</p>
          <p>Vercel Queues receives a delivery signal or a random schedule reference and a delay. Your schedule and the contents of the application stay in the database.</p>
        </section>
        <section><h2>Application drafts</h2><p>Your drafts, schedules and imported desktop archive are private to your account. If you choose AI drafting, Vercel AI Gateway and its model provider receive skill tags, years of experience, question types and supported skill choices. They receive no contact details, saved answers or resume text. Review suggestions before using them.</p>
          <p>Connecting Gmail lets Ascend verify your Google address and send messages you approve. Ascend stores that address and an encrypted authorization token until you disconnect or delete your account. Ascend cannot read your inbox through this connection. Disconnect under Applications to cancel pending emails. You can also revoke access in your Google account. Messages already sent remain in Gmail and with recipients.</p>
          <p>Messages stores the recipient, sender, text, job, dates and status in your private account. You can export these records or delete your account. LinkedIn reminders stay in Ascend. You open the profile and send the message yourself.</p>
          <p>The optional Chrome helper temporarily holds the answers you select in browser memory. It can fill empty fields on a matching employer form for five minutes. Employers may see values as soon as the helper fills them. You decide when to submit.</p>
          <p>Ascend uses Google data only for these features, in line with the <a className="link" href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including Limited Use requirements.</p>
        </section>
        <section><h2>Other safeguards</h2><p>Your details are not sold. Matching counts skills. There are no ads or tracking. Cookies keep you signed in and secure the Gmail connection. Answers about gender, race, health and similar are never filled in for you. Whoever runs Ascend can reach the database to keep it working.</p></section>
        <section><h2>Removing it</h2><p>Your account page has a button that downloads your profile, answers, drafts and applications and one that deletes everything, including what companies here can see. Deleting is immediate. Database backups that still hold it are gone within a week.</p></section>
        <section><h2>Questions</h2><p>Open an issue on <a className="link" href="https://github.com/nainwalsanju/ascend/issues">GitHub</a>. Issues are public, so leave personal details out.</p></section>
      </div>
    </main>
  );
}
