import type { HireState } from "@/app/hire/state";
import type { Candidate, HireJob, HireStage, PersonCard, Shared } from "./hire-types";
import { EARLY } from "./plans";

/** The made-up company and people behind the hiring demo. Every address and phone number is reserved for examples and reaches nobody. */

const DAY = 86_400_000;
const at = (now: number, days: number) => new Date(now - days * DAY).toISOString();

type Seed = [name: string, title: string, company: string, years: string, city: string, notice: string, skills: string[]];
type InList = { seed: Seed; stage: HireStage; days: number; answers?: string[]; message?: string; note?: string; invited?: string };

const JOBS: (Pick<HireJob, "id" | "title" | "roles" | "level" | "pay_min" | "pay_max" | "pay_period" | "skills" | "questions" | "description"> & { days: number; people: InList[]; find: Seed[] })[] = [
  {
    id: "ascend:store", title: "Store manager", roles: ["hospitality"], level: "manager", pay_min: 38000, pay_max: 48000, pay_period: "month", days: 6,
    skills: ["Inventory management", "Visual merchandising", "Point of sale", "Customer service", "Training people"], questions: ["Which languages do you speak with customers?"],
    description: "Run our store in Koregaon Park with a team of nine. You plan the shifts, keep the shelves full, and make sure customers want to come back.\n\nYou need three years in a shop, a year of leading people, and a head for stock control. We teach you our point of sale system in the first week.\n\nSix days a week, 10 to 7, with one weekend a month off.",
    people: [
      { seed: ["Ritu Deshmukh", "Assistant store manager", "Example Fashions", "5", "Pune", "30 days", ["Inventory management", "Visual merchandising", "Point of sale", "Customer service", "Training people", "Excel"]], stage: "new", days: 1, answers: ["Marathi, Hindi and English. A little Kannada."], message: "I have run the floor alone every Sunday for two years and I am ready for my own store." },
      { seed: ["Imran Shaikh", "Department supervisor", "Example Mart", "7", "Pune", "15 days", ["Inventory management", "Point of sale", "Customer service", "Training people"]], stage: "new", days: 2, answers: ["Hindi, English and Marathi."] },
      { seed: ["Farah Khan", "Store manager", "Example Shoes", "9", "Pimpri", "60 days", ["Inventory management", "Visual merchandising", "Point of sale", "Customer service", "Training people", "Budgeting"]], stage: "interview", days: 5, answers: ["English, Hindi, Marathi and Urdu."], note: "Sample note: strong on stock. Second round with the area manager on Thursday." },
      { seed: ["Joel D'Souza", "Sales associate", "Example Books", "2", "Pune", "7 days", ["Customer service", "Point of sale"]], stage: "no", days: 5, answers: ["English and Konkani."] },
      { seed: ["Kavya Rao", "Floor manager", "Example Home", "6", "Pune", "30 days", ["Visual merchandising", "Customer service", "Training people"]], stage: "invited", days: 1, invited: "Sample invitation: you have led a floor and trained new staff, which is most of this job. Would you like to run a store of your own?" },
    ],
    find: [
      ["", "Assistant store manager", "", "4", "Pune", "30 days", ["Inventory management", "Point of sale", "Customer service", "Training people"]],
      ["", "Restaurant manager", "", "8", "Pune", "30 days", ["Inventory management", "Customer service", "Training people", "Food safety"]],
      ["", "Visual merchandiser", "", "5", "Mumbai", "45 days", ["Visual merchandising", "Adobe Photoshop", "Customer service"]],
      ["", "Cashier", "", "3", "Pune", "7 days", ["Point of sale", "Customer service"]],
    ],
  },
  {
    id: "ascend:accounts", title: "Accountant", roles: ["finance"], level: "mid", pay_min: 420000, pay_max: 600000, pay_period: "year", days: 12,
    skills: ["Tally", "GST", "Excel", "Reconciliation", "Accounts payable"], questions: [],
    description: "Keep the books for our six stores. You record purchases, match the bank every week, file GST on time and answer our auditor's questions.\n\nYou know Tally and Excel well and have closed at least two financial years. You work with our finance lead, who sits next to you.",
    people: [
      { seed: ["Sneha Kulkarni", "Accountant", "Example Traders", "7", "Pune", "30 days", ["Tally", "GST", "Excel", "Payroll", "Reconciliation"]], stage: "new", days: 0 },
      { seed: ["Arjun Nair", "Accounts executive", "Example Logistics", "3", "Kochi", "30 days", ["Tally", "Excel", "Accounts payable"]], stage: "shortlist", days: 4, message: "I am moving to Pune in January for family, so I do not need help with relocation." },
      { seed: ["Meera Joshi", "Senior accountant", "Example Foods", "11", "Pune", "90 days", ["Tally", "GST", "Excel", "Reconciliation", "Accounts payable", "Audit", "SAP"]], stage: "offer", days: 10, note: "Sample note: offer sent. She answers by Friday." },
    ],
    find: [
      ["", "Accounts assistant", "", "2", "Pune", "15 days", ["Tally", "GST", "Data entry"]],
      ["", "Tax associate", "", "4", "Mumbai", "60 days", ["GST", "Taxation", "Excel", "Reconciliation"]],
      ["", "Finance executive", "", "6", "Pune", "30 days", ["Excel", "Reconciliation", "Accounts payable", "SAP"]],
    ],
  },
  {
    id: "ascend:backend", title: "Backend engineer", roles: ["backend"], level: "senior", pay_min: 2400000, pay_max: 3600000, pay_period: "year", days: 3,
    skills: ["Python", "PostgreSQL", "REST APIs", "Docker", "Redis"], questions: ["What is the last thing you built that real people used?"],
    description: "Build the system our stores run on: orders, stock and loyalty points, used by 60 people all day.\n\nYou write Python, know your way around PostgreSQL, and care when something is slow. You are the third engineer, so you choose tools and talk to the people who use what you make.",
    people: [
      { seed: ["Maya Iyer", "Senior backend engineer", "Example Pay", "6", "Bengaluru", "30 days", ["Python", "PostgreSQL", "REST APIs", "Docker", "Redis", "Kafka", "AWS"]], stage: "new", days: 1, answers: ["A refund system that 400 support staff use every day. It cut the time per refund from six minutes to one."] },
      { seed: ["Dev Malhotra", "Software engineer", "Example Labs", "4", "Pune", "60 days", ["Python", "Django", "PostgreSQL", "Docker"]], stage: "shortlist", days: 2, answers: ["An appointment app for a chain of clinics."] },
    ],
    find: [
      ["", "Full stack developer", "", "5", "Pune", "30 days", ["Python", "React", "PostgreSQL", "REST APIs", "Docker"]],
      ["", "Backend developer", "", "3", "Hyderabad", "30 days", ["Python", "FastAPI", "Redis", "PostgreSQL"]],
      ["", "Platform engineer", "", "8", "Pune", "90 days", ["Docker", "Kubernetes", "Terraform", "Python"]],
    ],
  },
];

const card = ([, title, , years, city, notice, skills]: Seed, wanted: string[], person: string): PersonCard => ({ person, title, years, city, country: "IN", notice, skills, matched: wanted.filter((s) => skills.includes(s)).length, asked: wanted.length });
const shared = ([name, title, company, years, city, notice, skills]: Seed, questions: string[], p: InList): Shared => ({
  name, title, company, years, city, country: "India", notice, skills, email: `${name.split(" ")[0].toLowerCase()}@example.com`, phone: "+91 00000 00000", links: [], resume: "resume.pdf", message: p.message ?? "",
  answers: questions.map((question, i) => ({ question, answer: p.answers?.[i] ?? "" })),
});

export function demoHire(now = Date.now()): { state: HireState; find: Record<string, PersonCard[]> } {
  const jobs: HireJob[] = JOBS.map((j) => ({
    id: j.id, title: j.title, description: j.description, roles: j.roles, level: j.level, employment: "full_time", city: "Pune", country: "IN", workplace: "onsite", pay_min: j.pay_min, pay_max: j.pay_max, pay_currency: "INR", pay_period: j.pay_period,
    skills: j.skills, questions: j.questions, live: true, held: "", open: true, created_at: at(now, j.days), expires_at: at(now, j.days - 30),
  }));
  const candidates: Candidate[] = JOBS.flatMap((j) => j.people.map((p, i): Candidate => ({
    id: `${j.id}-${i}`, job_id: j.id, source: p.stage === "invited" ? "invited" : "applied", stage: p.stage, message: p.invited ?? "", note: p.note ?? "", created_at: at(now, p.days), updated_at: at(now, p.days),
    card: card(p.seed, j.skills, `${j.id}-${i}`), shared: p.stage === "invited" ? null : shared(p.seed, j.questions, p), has_resume: p.stage !== "invited",
  })));
  return {
    state: {
      company: { id: "demo", name: "Example Stores", website: "example.com", city: "Pune", country: "IN", about: "Six neighbourhood stores in Pune selling things for the home. Family-owned since 1994, with 60 people.", status: "approved", plan: "free", plan_until: null, has_logo: false },
      jobs, candidates, invitesUsed: 1, plan: EARLY, prices: false,
    },
    find: Object.fromEntries(JOBS.map((j) => [j.id, j.find.map((s, i) => card(s, j.skills, `${j.id}-find-${i}`)).sort((a, b) => b.matched - a.matched)])),
  };
}
