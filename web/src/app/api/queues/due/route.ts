import { queue, wakeSearch, type Wake } from "@/lib/timing";
import { deliverDue } from "@/lib/drafts";
import { deliverOutreach } from "@/lib/outreach";

export const maxDuration = 300;
export const POST = queue.handleCallback(async (event: Wake) => {
  if (process.env.VERCEL_ENV !== "production") return;
  if (event?.kind === "search" && typeof event.revision === "string") await wakeSearch(event.revision);
  if (event?.kind === "delivery") await Promise.all([deliverDue(), deliverOutreach()]);
});
