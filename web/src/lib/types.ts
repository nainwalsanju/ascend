import type { Level, Role } from "./classify";

export type Search = {
  roles: Role[];
  levels: Level[];
  /** Countries where the person can already work without a visa. */
  workIn: string[];
  remoteOnly: boolean;
};

export const EMPTY_SEARCH: Search = { roles: [], levels: [], workIn: [], remoteOnly: false };

/** What a person tells Ascend once, so it can answer the questions every application asks. */
export const FACTS = {
  first_name: "First name",
  last_name: "Last name",
  email: "Email for employers",
  phone: "Phone, with country code",
  city: "City",
  country: "Country you live in",
  linkedin: "LinkedIn",
  github: "GitHub",
  website: "Website",
  current_company: "Current company",
  current_title: "Current job title",
  years: "Years of experience",
  school: "University",
  degree: "Degree",
  notice: "Notice period",
  start: "Earliest start date",
  pay_home: "Expected pay, jobs in your country",
  pay_abroad: "Expected pay, other jobs",
  relocate: "Willing to relocate?",
} as const;
export type FactKey = keyof typeof FACTS;
export type Facts = Partial<Record<FactKey, string>>;

export const STAGES = { saved: "Saved", applied: "Applied", interview: "Interview", offer: "Offer", closed: "Closed" } as const;
export type Stage = keyof typeof STAGES;

export type JobRow = {
  id: string; company: string; domain: string; title: string; location: string;
  pay_min: number | null; pay_max: number | null; pay_currency: string | null;
  remote: boolean; worldwide: boolean; level: Level; roles: Role[];
  /** Skills the post names that the person has, and how many it names in total. */
  matched: number; asked: number; listed_at: string;
};

export type JobDetail = JobRow & { skills: string[]; description: string; url: string; apply_url: string; ats: string; closed: boolean };

export type Question = {
  key: string; label: string; required: boolean; options: string[];
  kind: "text" | "long" | "choice" | "file" | "personal";
  answer: string;
  /** Where the answer came from. "none" means only the person can answer it. */
  from: "you" | "saved" | "resume" | "none";
};

export type Application = {
  job_id: string; stage: Stage; company: string; domain: string; title: string; url: string; note: string;
  applied_at: string | null; updated_at: string; job_open: boolean;
};
