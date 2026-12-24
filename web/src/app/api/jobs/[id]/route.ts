import type { NextRequest } from "next/server";
import { json, viewer } from "@/lib/http";
import { getJob } from "@/lib/match";

export async function GET(req: NextRequest, { params }: RouteContext<"/api/jobs/[id]">) {
  const { id } = await params;
  const who = await viewer(req.nextUrl.searchParams);
  if (!who) return json({ error: "Sign in again to see this job." }, 401);
  const job = await getJob(decodeURIComponent(id), who.skills);
  return job ? json(job) : json({ error: "This job is no longer listed." }, 404);
}
