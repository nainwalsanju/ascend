import { timingSafeEqual } from "node:crypto";
import { query } from "@/lib/db";
import { deliverDue } from "@/lib/drafts";
import { deliverOutreach } from "@/lib/outreach";
import { scanJobs } from "@/lib/scan";

export const maxDuration = 300;

/** Vercel calls this once a day (vercel.json) and proves it with CRON_SECRET. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return new Response("Unauthorized", { status: 401 });
  const [scan, deliveries, outreach] = await Promise.all([
    scanJobs(query),
    deliverDue().catch(() => ({ unavailable: true })),
    deliverOutreach().catch(() => ({ unavailable: true })),
  ]);
  return Response.json({ ...scan, deliveries, outreach });
}
