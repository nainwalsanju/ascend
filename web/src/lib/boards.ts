import companies from "./companies.json";
import { checkPay, readLevel, readPay, readPlace, readRoles, type Pay } from "./classify";
import { findSkills } from "./skills";

export type Company = { ats: string; board: string; name: string; domain: string };
export const COMPANIES = companies as Company[];

export type ScannedJob = {
  id: string; ats: string; board: string; ats_job_id: string; company: string; domain: string;
  title: string; location: string; url: string; apply_url: string; description: string;
  pay_min: number | null; pay_max: number | null; pay_currency: string | null;
  countries: string[]; remote: boolean; worldwide: boolean; roles: string[]; level: string; skills: string[];
  posted_at: string | null;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", bull: "•", hellip: "…" };
const decode = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
    if (code) return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    return ENTITIES[String(name).toLowerCase()] ?? all;
  });

/** Job text as plain paragraphs. The result is only ever shown as text, never as HTML. */
export function toText(html: string): string {
  const once = /&lt;\/?\w/.test(html) ? decode(html) : html; // Greenhouse sends its HTML escaped
  return decode(
    once
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<li[^>]*>/gi, "\n• ")
      .replace(/<\/(p|div|h\d|ul|ol|li)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n• ?\n/g, "\n• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type Raw = {
  id: string; title: string; location: string; url: string; applyUrl: string; text: string; remote?: boolean; pay?: Pay | null; postedAt?: string | null;
  /** Set when the list leaves out the text: where the rest of this one job is. */
  more?: string;
};

export function toJob(c: Company, r: Raw): ScannedJob {
  const place = readPlace(r.location, r.remote, r.text);
  const pay = (r.pay && checkPay(r.pay, place.countries)) ?? readPay(r.text);
  return {
    id: jobId(c, r), ats: c.ats, board: c.board, ats_job_id: r.id, company: c.name, domain: c.domain,
    title: r.title.replace(/_/g, " ").replace(/\s+/g, " ").trim(), location: r.location.trim(), url: r.url, apply_url: r.applyUrl, description: r.text.slice(0, 9000),
    pay_min: pay ? Math.round(pay.min) : null, pay_max: pay ? Math.round(pay.max) : null, pay_currency: pay?.currency ?? null,
    ...place, roles: readRoles(r.title), level: readLevel(r.title), skills: findSkills(`${r.title}\n${r.text}`),
    posted_at: r.postedAt ?? null,
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any -- these are the job boards' own JSON shapes */
/** Employers type the city by hand: "bangalore", "Bengaluru, KA, India". */
const indianCity = (city = "") => {
  const name = city.split(",")[0].trim();
  return name && !/^india$/i.test(name) ? `${name[0].toUpperCase()}${name.slice(1)}, India` : "India";
};

type Reader = { url: (board: string, from: number) => string; read: (data: any, c: Company) => Raw[]; total?: (data: any) => number; readMore?: (data: any, r: Raw) => Raw };
const READERS: Record<string, Reader> = {
  greenhouse: {
    url: (b) => `https://boards-api.greenhouse.io/v1/boards/${b}/jobs?content=true`,
    read: (d, c) =>
      d.jobs.map((j: any) => ({
        id: String(j.id), title: j.title ?? "", location: j.location?.name ?? "", url: j.absolute_url,
        applyUrl: `https://job-boards.greenhouse.io/embed/job_app?for=${c.board}&token=${j.id}`,
        text: toText(j.content ?? ""), postedAt: j.first_published ?? j.updated_at ?? null,
      })),
  },
  ashby: {
    url: (b) => `https://api.ashbyhq.com/posting-api/job-board/${b}?includeCompensation=true`,
    read: (d) =>
      d.jobs.filter((j: any) => j.isListed !== false).map((j: any) => {
        const salary = (j.compensation?.summaryComponents ?? []).find((s: any) => s?.compensationType === "Salary" && s.minValue && /year/i.test(s.interval ?? "year"));
        const places = [j.location, ...(j.secondaryLocations ?? []).map((s: any) => s.location)].filter(Boolean);
        return {
          id: String(j.id), title: j.title ?? "", location: [...new Set(places)].join("; "), url: j.jobUrl, applyUrl: j.applyUrl ?? `${j.jobUrl}/application`,
          text: j.descriptionHtml ? toText(j.descriptionHtml) : (j.descriptionPlain ?? ""), remote: j.isRemote === true, postedAt: j.publishedAt ?? null,
          pay: salary ? { min: salary.minValue, max: salary.maxValue ?? salary.minValue, currency: (salary.currencyCode ?? "USD").toUpperCase() } : null,
        };
      }),
  },
  lever: {
    url: (b) => `https://api.lever.co/v0/postings/${b}?mode=json`,
    read: (d) =>
      d.map((j: any) => ({
        id: String(j.id), title: j.text ?? "", location: (j.categories?.allLocations ?? [j.categories?.location]).filter(Boolean).join("; "),
        url: j.hostedUrl, applyUrl: j.applyUrl ?? `${j.hostedUrl}/apply`, remote: j.workplaceType === "remote",
        text: [j.descriptionPlain, ...(j.lists ?? []).map((l: any) => `${l.text}\n${toText(l.content ?? "")}`), j.additionalPlain].filter(Boolean).join("\n\n"),
        postedAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
      })),
  },
  // Used for large employers with a hundred countries each, so only their jobs in India are read.
  smartrecruiters: {
    url: (b, from) => `https://api.smartrecruiters.com/v1/companies/${b}/postings?country=in&limit=100&offset=${from}`,
    total: (d) => d.totalFound,
    read: (d, c) =>
      d.content.map((j: any) => ({
        id: String(j.id), title: j.name ?? "", location: indianCity(j.location?.city), remote: j.location?.remote === true,
        url: `https://jobs.smartrecruiters.com/${c.board}/${j.id}`, applyUrl: `https://jobs.smartrecruiters.com/${c.board}/${j.id}?oga=true`,
        text: "", postedAt: j.releasedDate ?? null, more: `https://api.smartrecruiters.com/v1/companies/${c.board}/postings/${j.id}`,
      })),
    readMore: (d, r) => {
      const part = d.jobAd?.sections ?? {};
      const text = [part.jobDescription, part.qualifications, part.additionalInformation, part.companyDescription].filter((p) => p?.text).map((p) => `${p.title}\n${toText(p.text)}`).join("\n\n");
      return { ...r, text, url: d.postingUrl ?? r.url, applyUrl: d.applyUrl ?? r.applyUrl };
    },
  },
};
/* eslint-enable @typescript-eslint/no-explicit-any */

async function get(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000), cache: "no-store" });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

/** Every open job at one company. Throws when the board cannot be read, so its jobs are never marked closed by mistake. */
export async function readBoard(c: Company): Promise<Raw[]> {
  const reader = READERS[c.ats];
  const all: Raw[] = [];
  for (let from = 0, total = 1; from < total; from += 100) {
    const data = await get(reader.url(c.board, from));
    all.push(...reader.read(data, c));
    total = reader.total?.(data) ?? 0;
  }
  const seen = new Set<string>();
  return all.filter((r) => r.title && /^https:\/\//.test(r.url ?? "") && /^https:\/\//.test(r.applyUrl ?? "") && !seen.has(r.id) && !!seen.add(r.id));
}

/** The whole of one job, for boards whose list leaves out the text. */
export const readWhole = async (c: Company, r: Raw): Promise<Raw> => (r.more ? READERS[c.ats].readMore!(await get(r.more), r) : r);
export const jobId = (c: Company, r: Raw) => `${c.ats}:${c.board}:${r.id}`;
