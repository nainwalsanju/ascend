import type { Level, Role } from "./classify";

export const EMPLOYMENT = { full_time: "Full time", part_time: "Part time", contract: "Contract", internship: "Internship" } as const;
export type Employment = keyof typeof EMPLOYMENT;
export const WORKPLACE = { onsite: "At the workplace", hybrid: "Partly from home", remote: "Remote" } as const;
export type Workplace = keyof typeof WORKPLACE;

/** Where a person is in one job's hiring list, in the words the company sees. */
export const HIRE_STAGES = { invited: "Invited", new: "New", shortlist: "Shortlist", interview: "Interview", offer: "Offer", hired: "Hired", no: "Not this time", declined: "Said no" } as const;
export type HireStage = keyof typeof HIRE_STAGES;
/** Where a company may move someone. Only the person can say yes or no to an invitation. */
export const MOVES: HireStage[] = ["new", "shortlist", "interview", "offer", "hired", "no"];
/** The same stages in the words the person sees. */
export const THEIR_STAGES: Record<HireStage, string> = { invited: "Invited you", new: "Sent", shortlist: "On their shortlist", interview: "Interview", offer: "Offer", hired: "Hired", no: "Not this time", declined: "You said no" };

export type Company = { id: string; name: string; website: string; city: string; country: string; about: string; status: "waiting" | "approved" | "blocked"; plan: string; plan_until: string | null; has_logo: boolean };
export type CompanyInput = Pick<Company, "name" | "website" | "city" | "country" | "about">;

export type HireJob = {
  id: string; title: string; description: string; roles: Role[]; level: Level; employment: Employment; city: string; country: string; workplace: Workplace;
  pay_min: number; pay_max: number; pay_currency: string; pay_period: "month" | "year"; skills: string[]; questions: string[];
  live: boolean; held: string; open: boolean; expires_at: string; created_at: string;
};
/** Amounts here are per pay_period, as the employer typed them. */
export type JobInput = Pick<HireJob, "title" | "description" | "level" | "employment" | "city" | "country" | "workplace" | "pay_min" | "pay_max" | "pay_currency" | "pay_period" | "skills" | "questions"> & { role: Role };

/** What an employer sees before the person says yes: no name, no contact details, no current company. */
export type PersonCard = { person: string; title: string; years: string; city: string; country: string; notice: string; skills: string[]; matched: number; asked: number };
export type Shared = { name: string; email: string; phone: string; city: string; country: string; links: string[]; title: string; company: string; years: string; notice: string; skills: string[]; resume: string; answers: { question: string; answer: string }[]; message: string };
export type Candidate = { assessment?:import("./update-types").Assessment|null; meeting?: import('./workflow').Meeting | null; id: string; job_id: string; source: "applied" | "invited"; stage: HireStage; message: string; note: string; created_at: string; updated_at: string; card: PersonCard; shared: Shared | null; has_resume: boolean };

/** What a person sees about a company's invitation. */
export type Invitation = { id: string; job_id: string; title: string; company: string; domain: string; website: string; message: string; created_at: string };

/** The promises a company makes before it can post. Shown on the employers page and when a company joins. */
export const RULES = [
  "Every job is real, open now, and shows its pay.",
  "Nobody is asked for money: no fees, deposits, or paid training.",
  "People’s details are used for this hiring only, and never passed on.",
  "Everyone who applies gets an answer, even when it is no.",
];
