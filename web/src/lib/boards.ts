import { createHash } from "node:crypto";
import companies from "./companies.json";
import { checkPay, readLevel, readPay, readPlace, readRoles, type Pay } from "./classify";
import { findSkills } from "./skills";

export type Company = { ats: string; board: string; name: string; domain: string };
export const COMPANIES:Company[] = [...companies,
  {ats:"jobicy",name:"Jobicy",board:"india",domain:"jobicy.com"},
  {ats:"himalayas",name:"Himalayas",board:"india",domain:"himalayas.app"},
];

export type ScannedJob = {
  id: string; ats: string; board: string; ats_job_id: string; company: string; domain: string;
  title: string; location: string; url: string; apply_url: string; description: string;
  pay_min: number | null; pay_max: number | null; pay_currency: string | null;
  countries: string[]; remote: boolean; worldwide: boolean; roles: string[]; level: string; skills: string[];
  posted_at: string | null; expires_at:string|null;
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
  more?: string; employer?:string; expiry?:string;
};

export function toJob(c: Company, r: Raw): ScannedJob {
  const place = readPlace(r.location, r.remote, r.text);
  const pay = (r.pay && checkPay(r.pay, place.countries)) ?? readPay(r.text);
  return {
    id: jobId(c, r), ats: c.ats, board: c.board, ats_job_id: r.id, company: r.employer??c.name, domain: r.employer?'':c.domain,
    title: r.title.replace(/_/g, " ").replace(/\s+/g, " ").trim(), location: r.location.trim(), url: r.url, apply_url: r.applyUrl, description: r.text.slice(0, 9000),
    pay_min: pay ? Math.round(pay.min) : null, pay_max: pay ? Math.round(pay.max) : null, pay_currency: pay?.currency ?? null,
    ...place, roles: readRoles(r.title), level: readLevel(r.title), skills: findSkills(`${r.title}\n${r.text}`),
    posted_at: r.postedAt ?? null, expires_at:r.expiry??null,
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

// These are rolling discovery feeds, not complete snapshots of one employer.
export function rolling(ats:string){return ats==="jobicy"||ats==="himalayas"}
function feedUrl(value:unknown,domain:string){
  if(typeof value!=="string" || new URL(value).origin!=="https://"+domain || new URL(value).username || new URL(value).password) throw new Error("Unexpected feed destination");
  return value;
}
export function feedRows(c:Company,rows:Record<string,unknown>[]):Raw[]{
  if(!Array.isArray(rows)) throw new Error("Missing feed results");
  const h=c.ats==="himalayas";
  return rows.map(j=>{
    const url=feedUrl(h?j.guid:j.url,c.domain);
    const applyUrl=h?feedUrl(j.applicationLink,c.domain):url;
    const title=h?j.title:j.jobTitle;
    const expiry=new Date(h?Number(j.expiryDate)*1000:String(j.expiryDate)).toISOString();
    const postedAt=new Date(h?Number(j.pubDate)*1000:String(j.pubDate)).toISOString();
    if(typeof title!=="string"||!title.trim()||typeof j.companyName!=="string"||!j.companyName.trim()||(!h&&!j.id)) throw new Error("Missing job identity");
    const location=h?(Array.isArray(j.locationRestrictions)&&j.locationRestrictions.length?j.locationRestrictions.join(", "):"Worldwide"):String(j.jobGeo||"India");
    const id=h?createHash("sha256").update(new URL(url).pathname).digest("hex").slice(0,32):String(j.id);
    if(id.length>420)throw new Error("Unexpected job identifier");
    return {id,title,location,employer:j.companyName,remote:true,url,applyUrl,expiry,postedAt,text:toText(String((h?j.description:j.jobDescription)??""))};
  });
}
async function readFeed(c:Company){
  const rows=new Map<string,Raw>();
  for(let page=1;page<=5;page++){
    const data=await get(c.ats==="jobicy"?"https://jobicy.com/api/jobs?count=100&geo=india":"https://himalayas.app/jobs/api/search?country=India&page="+page);
    for(const r of feedRows(c,data.jobs)) rows.set(r.id,r);
    if(!data.jobs.length||c.ats==="jobicy")break;
  }
  return [...rows.values()];
}

/** Every open job at one company. Throws when the board cannot be read, so its jobs are never marked closed by mistake. */
export async function readBoard(c: Company): Promise<Raw[]> {
  if(rolling(c.ats))return readFeed(c);
  const reader = READERS[c.ats];
  const all: Raw[] = [];
  let expected:number|undefined;
  for (let from = 0, total = 1; from < total; from += 100) {
    const data = await get(reader.url(c.board, from));
    const page=reader.read(data,c);
    total = reader.total?.(data) ?? 0;
    if(reader.total){ expected ??= total; if(total!==expected)throw new Error('Board changed during pagination'); }
    if(reader.total && (!Number.isSafeInteger(total)||total<0||total>50000||page.length<Math.min(100,total-from)))throw new Error("Incomplete board page");
    if(page.some(r=>!r.id||r.id==="undefined"||r.id==="null"||!r.title||!/^https:\/\//.test(r.url)||!/^https:\/\//.test(r.applyUrl)))
      throw new Error("Invalid listing. Keep the previous board snapshot.");
    all.push(...page);
  }
  const seen = new Set<string>();
  const unique=all.filter(r=>!seen.has(r.id)&&!!seen.add(r.id));
  if(reader.total && unique.length!==expected)throw new Error("Board changed during pagination");
  return unique;
}

/** The whole of one job, for boards whose list leaves out the text. */
export const readWhole = async (c: Company, r: Raw): Promise<Raw> => (r.more ? READERS[c.ats].readMore!(await get(r.more), r) : r);
export const jobId = (c: Company, r: Raw) => `${c.ats}:${c.board}:${r.id}`;
