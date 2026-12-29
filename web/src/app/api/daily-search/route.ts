import { scheduleUpcoming } from "@/lib/timing";
import { authorizedCron } from "@/lib/cron";
import { dailyAgents, unavailableBoards } from "@/lib/agent";

export const maxDuration = 300;
export async function GET(req: Request) {
  if (!authorizedCron(req)) return new Response("Unauthorized", { status: 401 });
  const deadline = Date.now() + 285000;
  const [legacy, timed] = await Promise.all([dailyAgents(deadline, await unavailableBoards()), scheduleUpcoming()]);
  return Response.json({ ...legacy, timed });
}
