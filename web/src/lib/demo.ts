import type { Shared } from "./hire-types";
import type { Application, Facts, JobRow, Search, Stage } from "./types";

/** The made-up person behind the public demo. The address and phone number are reserved for examples and reach nobody. */
export const DEMO_FACTS: Facts = {
  first_name: "Maya", last_name: "Iyer", email: "maya@example.com", phone: "+91 00000 00000", city: "Bengaluru", country: "IN",
  linkedin: "https://www.linkedin.com/in/example", github: "https://github.com/example", website: "https://example.com",
  current_company: "Example Pay", current_title: "Senior Backend Engineer", years: "6", school: "Example University", degree: "Bachelor's degree",
  notice: "30 days", start: "30 days after an offer", pay_home: "INR 45 lakh a year", pay_abroad: "USD 90,000 a year", relocate: "Yes, with visa support",
};
export const DEMO_SEARCH: Search = { roles: ["backend", "platform", "ai"], levels: ["senior", "mid"], workIn: ["IN"], remoteOnly: false };
export const DEMO_SKILLS = ["Python", "Go", "Java", "TypeScript", "SQL", "PostgreSQL", "Redis", "Kafka", "AWS", "Docker", "Kubernetes", "Terraform", "CI/CD", "Microservices", "Distributed systems", "REST APIs", "gRPC", "Observability", "Incident response", "LLMs"];
export const DEMO_RESUME = "Maya_Iyer_Resume.pdf";

export const DEMO_SHARED: Shared = {
  name: "Maya Iyer", email: "maya@example.com", phone: "+91 00000 00000", city: "Bengaluru", country: "India", links: ["https://www.linkedin.com/in/example", "https://github.com/example"],
  title: "Senior Backend Engineer", company: "Example Pay", years: "6", notice: "30 days", skills: DEMO_SKILLS, resume: DEMO_RESUME, answers: [], message: "",
};

const SAMPLE: { stage: Stage; days: number; note: string }[] = [
  { stage: "interview", days: 9, note: "Sample note: first call on Tuesday at 6 pm. Ask how on-call works." },
  { stage: "applied", days: 4, note: "" },
  { stage: "applied", days: 6, note: "" },
  { stage: "saved", days: 1, note: "" },
];

/** Real open jobs from the end of the list stand in for the made-up person's applications. */
export function sampleApplications(jobs: JobRow[], now = Date.now()): Application[] {
  const picks = jobs.slice(-SAMPLE.length);
  return SAMPLE.slice(0, picks.length).map((s, i) => {
    const date = new Date(now - s.days * 86_400_000).toISOString();
    const { id, company, domain, title } = picks[i];
    return { job_id: id, stage: s.stage, company, domain, title, url: "", note: s.note, applied_at: s.stage === "saved" ? null : date, updated_at: date, job_open: true, their_stage: null, their_date: null };
  });
}
