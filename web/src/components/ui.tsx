import { COUNTRIES, UNKNOWN_PLACE } from "@/lib/classify";
import type { JobRow } from "@/lib/types";

export function Mark({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="7" className="fill-lake" />
      <path d="M5.5 24 16 6.5 26.5 24M11.5 24 16 16.5 20.5 24" fill="none" className="stroke-on-lake" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// these have no usable icon on their own site, so they show their first letter; example.com is the demo's company
const NO_ICON = new Set(["abbvie.com", "example.com", "glance.com", "weaviate.io", "zeta.tech"]);

/** The company's own icon, on white in both themes because many are drawn for a white page. Companies that post here keep theirs in the database. */
export function CompanyLogo({ domain, name, size = 44 }: { domain: string; name: string; size?: number }) {
  const own = domain.startsWith("ascend:");
  return (
    <span className="grid shrink-0 place-items-center overflow-hidden rounded-[10px] border border-line bg-white" style={{ width: size, height: size }}>
      {!domain || NO_ICON.has(domain) ? (
        <span className="font-head text-lg font-semibold text-[#10262f]" aria-hidden>{name[0]}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- small local files that need no resizing
        <img src={own ? `/api/logo/${domain.slice(7)}` : `/logos/${domain}.png`} alt="" width={size - 14} height={size - 14} loading="lazy" className="object-contain" style={{ width: size - 14, height: size - 14 }} />
      )}
    </span>
  );
}

const SYMBOL: Record<string, string> = { USD: "US$", GBP: "£", EUR: "€", INR: "₹", CAD: "CA$", AUD: "A$", SGD: "S$" };

/** Amounts are stored per year. Jobs that pay by the month say so. */
export function pay(job: Pick<JobRow, "pay_min" | "pay_max" | "pay_currency"> & { pay_period?: "month" | "year" }): string | null {
  const { pay_min: min, pay_max: max, pay_currency: currency } = job;
  if (!min || !max || !currency) return null;
  if (job.pay_period === "month") {
    const [a, b] = [min, max].map((n) => Math.round(n / 12).toLocaleString(currency === "INR" ? "en-IN" : "en"));
    return `${SYMBOL[currency] ?? `${currency} `}${a === b ? a : `${a} to ${b}`} a month`;
  }
  const inr = currency === "INR";
  const short = (n: number) => (inr ? `${+(n / 100_000).toFixed(1)}` : `${Math.round(n / 1000)}k`);
  const range = min === max ? short(min) : `${short(min)} to ${short(max)}`;
  return `${SYMBOL[currency] ?? `${currency} `}${range}${inr ? " lakh" : ""} a year`;
}

export function place(job: Pick<JobRow, "location" | "remote" | "worldwide">): string {
  if (job.worldwide) return "Remote, any country";
  const parts = job.location.split(/;|\|/).map((p) => p.trim()).filter(Boolean);
  const shown = parts.length > 2 ? `${parts[0]} and ${parts.length - 1} more places` : parts.join(" or ");
  if (!shown) return job.remote ? "Remote" : "Place not given";
  return job.remote && !/remote|home/i.test(shown) ? `${shown}, remote` : shown;
}

export function ago(iso: string, now = Date.now()): string {
  const days = Math.floor((now - Date.parse(iso)) / 86_400_000);
  if (days < 1) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

export const countryName = (code: string) => (code === UNKNOWN_PLACE ? "Other" : (COUNTRIES[code]?.name ?? code));

/** How much of what the post asks for the person has. */
export function Match({ matched, asked }: { matched: number; asked: number }) {
  if (asked === 0) return <span className="text-stone">No skills named in the post</span>;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-line" aria-hidden>
        <span className="block h-full rounded-full bg-meadow" style={{ width: `${(matched / asked) * 100}%` }} />
      </span>
      {matched} of {asked} skills
    </span>
  );
}

export function Empty({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="max-w-md py-12">
      <h2 className="text-2xl">{title}</h2>
      <div className="mt-2 text-stone">{children}</div>
    </div>
  );
}
