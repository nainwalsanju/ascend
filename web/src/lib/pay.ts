import "server-only";
import { query, transaction } from "./db";
import { Refused } from "./hire";
import type { Company } from "./hire-types";
import { PLAN_DAYS, PLANS, pricesOn, type PlanId } from "./plans";
import { SITE } from "./site";

/**
 * Employers pay for 30 days at a time on a Razorpay payment page. Nothing renews by itself and no card details reach Ascend.
 * A plan starts only after Razorpay itself says the link was paid in full, so a made-up return address changes nothing.
 */
const API = "https://api.razorpay.com/v1/payment_links";
const headers = () => ({ "content-type": "application/json", authorization: `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64")}` });

type Link = { id: string; short_url: string; status: string; amount: number; amount_paid: number; currency: string; reference_id: string };

/** Makes a payment page for the plan and returns its address. */
export async function startPayment(company: Company, plan: string): Promise<string> {
  if (!pricesOn()) throw new Refused("Everything is free for now, so there is nothing to pay.");
  if (!(plan in PLANS) || plan === "free") throw new Refused("Choose a plan from the list.");
  const { name, price } = PLANS[plan as PlanId];
  const [{ id }] = await query<{ id: string }>("insert into payments (company_id, plan, amount) values ($1, $2, $3) returning id", [company.id, plan, price]);
  const res = await fetch(API, {
    method: "POST", headers: headers(), signal: AbortSignal.timeout(15_000), cache: "no-store",
    body: JSON.stringify({ amount: price * 100, currency: "INR", reference_id: id, description: `Ascend ${name} plan, ${PLAN_DAYS} days`, callback_url: `${SITE}/hire/paid`, callback_method: "get", reminder_enable: false }),
  });
  if (!res.ok) throw new Refused("The payment page could not be opened. Nothing was charged. Try again in a minute.");
  const link = (await res.json()) as Link;
  await query("update payments set link_id = $2 where id = $1", [id, link.id]);
  return link.short_url;
}

/** Asks Razorpay about this company's unfinished payments and starts the plan for each one that is paid. Safe to run any number of times. */
export async function settle(company: Company): Promise<boolean> {
  if (!pricesOn()) return false;
  const open = await query<{ id: string; link_id: string; amount: number }>(
    "select id, link_id, amount from payments where company_id = $1 and status = 'open' and link_id is not null and created_at > now() - interval '30 days' order by created_at desc limit 5",
    [company.id],
  );
  let started = false;
  for (const p of open) {
    const res = await fetch(`${API}/${encodeURIComponent(p.link_id)}`, { headers: headers(), signal: AbortSignal.timeout(10_000), cache: "no-store" }).catch(() => null);
    const link = res?.ok ? ((await res.json()) as Link) : null;
    if (link?.status === "paid" && link.reference_id === p.id && link.currency === "INR" && link.amount_paid >= p.amount * 100) started = (await markPaid(p.id)) || started;
  }
  return started;
}

/** Paying again for the same plan adds 30 days to what is left. A different plan starts today. */
async function markPaid(id: string): Promise<boolean> {
  return transaction(async (q) => {
    const [paid] = await q<{ company_id: string | null; plan: string }>("update payments set status = 'paid', paid_at = now() where id = $1 and status = 'open' returning company_id, plan", [id]);
    if (!paid?.company_id) return false;
    await q(
      `update companies set plan_until = case when plan = $2 and plan_until > now() then plan_until else now() end + interval '${PLAN_DAYS} days', plan = $2, updated_at = now() where id = $1`,
      [paid.company_id, paid.plan],
    );
    return true;
  });
}
