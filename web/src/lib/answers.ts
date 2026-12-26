import { COUNTRIES } from "./classify";
import type { Field } from "./form";
import type { Facts, Question } from "./types";

/**
 * Fills in what the person already told Ascend and leaves the rest to them. Nothing is guessed: a question that
 * matches no fact, or asks something personal or legal that they have not answered, comes back empty.
 */

export const questionKey = (label: string) => label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 200);

const PERSONAL = /\b(gender|sex|race|racial|ethnic\w*|hispanic|latin[oax]|veteran|disabilit\w+|pronouns?|sexual orientation|transgender|lgbt\w*|religio\w+|marital|date of birth|age|criminal|convict\w*|felony|citizen\w*|nationality|passport|aadhaar|social security|ssn|sanction\w*)\b/i;
const ELIGIBILITY = /authori[sz]|sponsor|visa|right to work|eligible to work|legally (?:able|permitted|allowed|entitled)/i;

export type JobContext = { countries: string[]; company: string };

/** The one country a work-permission question is about: named in the question, else the job's only country. */
function countryAsked(label: string, job: JobContext): string | null {
  const text = label.replace(/\bus\b/g, "");
  const named = Object.entries(COUNTRIES).filter(([, c]) => c.re.test(text)).map(([code]) => code);
  if (named.length > 0) return named.length === 1 ? named[0] : null;
  return job.countries.length === 1 && job.countries[0] in COUNTRIES ? job.countries[0] : null;
}

/** Work permission differs by country, so an answer saved for one country is never reused for another. */
export function savedKey(label: string, job: JobContext): string {
  return ELIGIBILITY.test(label) ? `${questionKey(label)} @${countryAsked(label, job) ?? "?"}` : questionKey(label);
}

function pick(value: string, options: string[]): string {
  if (options.length === 0) return value;
  const v = questionKey(value);
  const exact = options.find((o) => questionKey(o) === v);
  if (exact) return exact;
  if (v === "yes" || v === "no") {
    // "Yes, I am authorized" is a yes. Two such options ("Yes, with a visa" / "Yes, a citizen") need the person.
    const same = options.filter((o) => questionKey(o).split(" ")[0] === v);
    return same.length === 1 ? same[0] : "";
  }
  return "";
}

function fromFacts(f: Field, job: JobContext, facts: Facts, workIn: string[]): string {
  const label = f.label.toLowerCase();
  const key = f.key.toLowerCase();
  const full = [facts.first_name, facts.last_name].filter(Boolean).join(" ");

  if (ELIGIBILITY.test(label)) {
    if (workIn.length === 0) return "";
    const country = countryAsked(f.label, job);
    if (!country) return "";
    const allowed = workIn.includes(country);
    const needs = /\b(require|requiring|need|needing)\b.{0,90}\b(sponsor\w*|visa)\b|\bsponsor\w*\b.{0,60}\b(require|required|need|needed)\b/.test(label);
    const may = /authori[sz]ed to work|right to work|eligible to work|legally (?:able|permitted|allowed|entitled)|work authori[sz]ation/.test(label);
    if (/without/.test(label) && may) return pick(allowed ? "Yes" : "No", f.options); // "authorized to work without sponsorship?"
    if (needs === may) return ""; // both or neither: which way round it asks is unclear
    return pick((needs ? !allowed : allowed) ? "Yes" : "No", f.options);
  }
  if (PERSONAL.test(label)) return "";

  const rules: [boolean, string | undefined][] = [
    [key === "first_name" || /\b(first|given) name\b/.test(label), facts.first_name],
    [key === "last_name" || /\b(last|family) name\b|surname/.test(label), facts.last_name],
    [["name", "_systemfield_name"].includes(key) || /^(full |legal |your )*name$/.test(questionKey(label)), full],
    [key === "email" || key === "_systemfield_email" || /^(your |work |personal )?e-?mail( address)?$/.test(label.replace(/[*:?]/g, "").trim()), facts.email],
    [key === "phone" || /^(your |mobile |cell |contact )*(phone|mobile|telephone|contact)( number)?$/.test(questionKey(label)), facts.phone],
    [/linkedin/.test(label) || /linkedin/.test(key), facts.linkedin],
    [/github/.test(label) || /github/.test(key), facts.github],
    [/\b(website|portfolio|personal (site|url|link))\b/.test(label), facts.website],
    [/current(?:ly)?.{0,20}(company|employer)|most recent (company|employer)/.test(label), facts.current_company],
    [/current.{0,12}(title|role|position)|most recent (title|role)/.test(label), facts.current_title],
    [/\b(school|university|college)\b/.test(label), facts.school],
    [/^(highest )?(degree|level of education)/.test(label), facts.degree],
    [/notice period/.test(label), facts.notice],
    [/(start date|when (can|could|would) you.{0,20}start|available to start|earliest.{0,20}start)/.test(label), facts.start],
    [/relocat/.test(label), facts.relocate],
    [/(salary|compensation|\bctc\b|\bpay\b).{0,40}(expect|requirement|desired|range)|(expected|desired).{0,20}(salary|compensation|ctc|pay)/.test(label) && !/current/.test(label),
      job.countries.length === 1 && workIn.includes(job.countries[0]) ? facts.pay_home : facts.pay_abroad],
    [/years of.{0,40}experience/.test(label) && !/\b(with|in|using|as)\b/.test(label), facts.years],
    [key === "location" || key === "_systemfield_location" || /^(current )?(location|city)$/.test(questionKey(label)) || /where are you (currently )?(located|based)/.test(label),
      [facts.city, facts.country && COUNTRIES[facts.country]?.name].filter(Boolean).join(", ")],
    [/^country( of residence)?$|which country (do you|are you)/.test(questionKey(label)), facts.country && COUNTRIES[facts.country]?.name],
  ];
  const hit = rules.find(([applies]) => applies);
  return hit?.[1] ? pick(hit[1], f.options) : "";
}

export function answerForm(fields: Field[], job: JobContext, facts: Facts, workIn: string[], saved: Record<string, string>, resumeName: string | null): Question[] {
  return fields.map((f) => {
    const base = { key: f.key, label: f.label, required: f.required, options: f.options };
    if (f.type === "file") {
      const resume = /resume|\bcv\b/i.test(`${f.label} ${f.key}`);
      return { ...base, kind: "file" as const, answer: resume ? (resumeName ?? "") : "", from: resume && resumeName ? ("resume" as const) : ("none" as const) };
    }
    const kind = f.personal || (PERSONAL.test(f.label) && !ELIGIBILITY.test(f.label)) ? ("personal" as const) : f.type;
    if (kind === "personal") return { ...base, kind, answer: "", from: "none" as const };
    const key = savedKey(f.label, job);
    const own = !key.endsWith(" @?") && Object.hasOwn(saved, key) ? saved[key] : "";
    const kept = own ? pick(own, f.options) : "";
    if (kept) return { ...base, kind, answer: kept, from: "saved" as const };
    const known = fromFacts(f, job, facts, workIn);
    return { ...base, kind, answer: known, from: known ? ("you" as const) : ("none" as const) };
  });
}
