import "server-only";
import { currentUser } from "./auth";
import { DEMO_FACTS, DEMO_RESUME, DEMO_SEARCH, DEMO_SKILLS } from "./demo";
import { cleanSearch, getPerson } from "./person";
import { cleanSkills } from "./skills";
import type { Facts, Search } from "./types";

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

export type Viewer = { userId: string | null; facts: Facts; search: Search; skills: string[]; resume_name: string | null };

/**
 * Who is asking. "?as=me" reads the signed-in person from their session. Anything else is the public demo, where the
 * search is sent along with the request and the answers belong to a made-up person.
 */
export async function viewer(params: URLSearchParams): Promise<Viewer | null> {
  if (params.get("as") === "me") {
    const user = await currentUser();
    return user && { userId: user.id, ...(await getPerson(user.id)) };
  }
  const list = (key: string) => (params.get(key) ?? "").split(",").filter(Boolean).slice(0, 100);
  const sent = params.has("workIn");
  return {
    userId: null,
    facts: DEMO_FACTS,
    resume_name: DEMO_RESUME,
    search: sent ? cleanSearch({ roles: list("roles") as Search["roles"], levels: list("levels") as Search["levels"], workIn: list("workIn"), remoteOnly: params.get("remoteOnly") === "1" }) : DEMO_SEARCH,
    skills: params.has("skills") ? cleanSkills(list("skills")) : DEMO_SKILLS,
  };
}
