import type { NextRequest } from "next/server";
import { json, viewer } from "@/lib/http";
import { findJobs } from "@/lib/match";
import { applicationStages } from "@/lib/person";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const who = await viewer(q);
  if (!who) return json({ error: "Sign in again to see your jobs." }, 401);
  const number = (key: string) => (/^\d{1,5}$/.test(q.get(key) ?? "") ? Number(q.get(key)) : undefined);
  // jobs they already dealt with stay out of the list; saved ones stay in
  const hide = who.userId ? Object.entries(await applicationStages(who.userId)).filter(([, s]) => s !== "saved").map(([id]) => id) : [];
  return json(await findJobs(who.search, who.skills, { text: q.get("text") ?? "", days: number("days") || undefined, offset: number("offset"), hide }));
}
