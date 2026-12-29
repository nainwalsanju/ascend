import { ArrowRight, Check, Mail, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Journey } from "@/components/journey";
import { SiteFooter, SiteHeader } from "@/components/site";
import { RULES } from "@/lib/hire-types";
import { EARLY, PLANS, pricesOn, rupees, type Plan } from "@/lib/plans";

export const metadata: Metadata = {
  title: "For employers",
  description: "Post a job on Ascend, see who fits it and why, and invite people who said companies may ask them.",
};

const Skill = ({ name, has }: { name: string; has: boolean }) => (
  <li className={`chip ${has ? "border-transparent! bg-meadow-soft!" : "text-stone"}`}>
    {has ? <Check className="size-4 text-meadow" aria-hidden /> : <X className="size-4" aria-hidden />}
    {!has && <span className="sr-only">Missing: </span>}
    {name}
  </li>
);
const SKILLS: [string, boolean][] = [
  ["Tally", true],
  ["GST", true],
  ["Excel", true],
  ["Payroll", true],
  ["SAP", false],
];

/** The one idea to remember: you see the fit first, and the person decides whether you see them. */
function TwoYeses() {
  return (
    <div className="grid items-center gap-5 lg:grid-cols-[1fr_auto_1fr]">
      <figure className="rounded-xl border border-line bg-paper p-6">
        <figcaption className="text-stone">What you see first</figcaption>
        <p className="mt-3 font-head text-2xl font-semibold">Accountant in Pune</p>
        <p className="text-stone">7 years of experience, 4 of 5 skills</p>
        <ul className="mt-4 flex flex-wrap gap-2">
          {SKILLS.map(([name, has]) => (
            <Skill key={name} name={name} has={has} />
          ))}
        </ul>
      </figure>
      <p className="flex items-center gap-2 font-medium text-lake lg:flex-col lg:text-center">
        <ArrowRight className="size-6 rotate-90 lg:rotate-0" aria-hidden />
        They say yes
      </p>
      <figure className="rounded-xl border-2 border-lake bg-paper p-6">
        <figcaption className="text-stone">What you see then</figcaption>
        <p className="mt-3 font-head text-2xl font-semibold">Sneha Kulkarni</p>
        <p className="text-stone">Accountant at Example Traders</p>
        <p className="mt-4 flex items-center gap-2">
          <Mail className="size-5 text-stone" aria-hidden />
          sneha@example.com
        </p>
        <p className="mt-2 text-stone">With their resume, phone number and answers.</p>
      </figure>
    </div>
  );
}

const PlanRow = ({ plan, note }: { plan: Plan; note: string }) => (
  <tr className="border-t border-line align-top">
    <th scope="row" className="py-4 pr-6 text-left font-semibold">
      {plan.name}
    </th>
    <td className="py-4 pr-6 whitespace-nowrap">{plan.price ? rupees(plan.price) : "₹0"}</td>
    <td className="py-4 pr-6">{plan.jobs}</td>
    <td className="py-4 pr-6">{plan.invites}</td>
    <td className="hidden py-4 text-stone sm:table-cell">{note}</td>
  </tr>
);

export default function Employers() {
  const prices = pricesOn();
  return (
    <>
      <SiteHeader hiring />
      <main className="flex-1">
        <section className="hero">
          <div>
            <div className="eyebrow">Ascend for hiring teams</div>
            <h1>
              Find the skills.
              <br />
              <em>Meet the person.</em>
            </h1>
            <p className="mt-6 max-w-md text-lg text-stone">
              Discover candidates who want to hear from you. Review shared portfolios, assign an exercise and agree on a time to
              talk.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/hire" prefetch={false} className="btn btn-main">
                Post a job
              </Link>
              <Link href="/demo/hire" className="btn">
                Try the hiring demo
              </Link>
            </div>
          </div>
          <Journey hiring />
        </section>

        <div className="border-y border-line bg-snow">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <h2 className="text-3xl">You see the fit. They decide on the rest.</h2>
            <p className="mt-2 mb-8 max-w-[60ch] text-lg text-stone">
              People can let companies find them without giving away who they are. Ask someone who fits, and when they say yes you
              get everything you need to call them.
            </p>
            <TwoYeses />
          </div>
        </div>

        <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-5 py-20 lg:grid-cols-[17rem_1fr]">
          <h2 className="text-3xl">How it works</h2>
          <dl className="max-w-2xl space-y-8 text-lg [&_dd]:mt-1 [&_dd]:text-stone [&_dt]:font-semibold">
            <div>
              <dt>Write one post</dt>
              <dd>
                Say what the work is and what it pays. Ascend picks out the skills as you type, and you decide which ones matter.
              </dd>
            </div>
            <div>
              <dt>A person checks your company</dt>
              <dd>Once, before your first job goes public. So people here can trust the jobs they see.</dd>
            </div>
            <div>
              <dt>See who applied, best fit first</dt>
              <dd>Skills they have, skills they lack, their answers and their resume, side by side with the next person.</dd>
            </div>
            <div>
              <dt>Move people along</dt>
              <dd>Shortlist, interview, offer. They see each step, so nobody has to chase you for an answer.</dd>
            </div>
            <div>
              <dt>Share the link anywhere</dt>
              <dd>Each job gets its own public page, set up so Google can list it among its job results.</dd>
            </div>
          </dl>
        </div>

        <div className="border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-5 py-20 lg:grid-cols-[17rem_1fr]">
            <h2 className="text-3xl">What it costs</h2>
            {prices ? (
              <div className="min-w-0 max-w-3xl">
                <table className="w-full text-lg">
                  <thead>
                    <tr className="text-left text-base text-stone [&_th]:pr-6 [&_th]:pb-2 [&_th]:font-medium">
                      <th scope="col">Plan</th>
                      <th scope="col">For 30 days</th>
                      <th scope="col">Open jobs</th>
                      <th scope="col">Invitations</th>
                      <th scope="col" className="hidden sm:table-cell">
                        Good for
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <PlanRow plan={PLANS.free} note="One role at a time" />
                    <PlanRow plan={PLANS.hiring} note="A growing team" />
                    <PlanRow plan={PLANS.team} note="Many roles, or an agency" />
                  </tbody>
                </table>
                <p className="mt-5 text-lg text-stone">
                  Everyone who applies is included on every plan, with their contact details and resume. You pay for 30 days at a
                  time and nothing renews by itself. People looking for work never pay.
                </p>
              </div>
            ) : (
              <div className="max-w-2xl text-lg">
                <p>
                  Free while Ascend is new: {EARLY.jobs} open jobs and {EARLY.invites} invitations a month, and everyone who
                  applies.
                </p>
                <p className="mt-2 text-stone">
                  Nothing starts to cost money without you choosing it. People looking for work never pay.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-5 py-20 lg:grid-cols-[17rem_1fr]">
            <h2 className="text-3xl">What you agree to</h2>
            <div className="max-w-2xl text-lg">
              <ul className="list-disc space-y-3 pl-5">
                {RULES.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              <p className="mt-5 text-stone">Companies that break these are removed, and so are their jobs.</p>
              <Link href="/hire" prefetch={false} className="btn btn-main mt-8">
                Post a job
              </Link>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
