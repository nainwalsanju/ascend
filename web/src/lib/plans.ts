/** What an employer can do on each plan. People looking for work never pay, so there is nothing about them here. */

export type PlanId = "free" | "hiring" | "team";
export type Plan = { name: string; /** Rupees for 30 days. */ price: number; /** Jobs open at once. */ jobs: number; /** Invitations in any 30 days. */ invites: number };

export const PLANS: Record<PlanId, Plan> = {
  free: { name: "Free", price: 0, jobs: 1, invites: 10 },
  hiring: { name: "Hiring", price: 1999, jobs: 5, invites: 100 },
  team: { name: "Team", price: 4999, jobs: 25, invites: 500 },
};
/** Until prices are switched on, everyone gets this. */
export const EARLY: Plan = { ...PLANS.hiring, name: "Early access", price: 0 };
export const PLAN_DAYS = 30;

/** Prices appear, and limits apply, only once the owner has added payment keys. The free hosting plan does not allow charging. */
export const pricesOn = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

export function planOf(company: { plan: string; plan_until: string | null }, on = pricesOn(), now = Date.now()): Plan {
  if (!on) return EARLY;
  const paid = company.plan in PLANS && company.plan_until && Date.parse(company.plan_until) > now;
  return paid ? PLANS[company.plan as PlanId] : PLANS.free;
}

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
