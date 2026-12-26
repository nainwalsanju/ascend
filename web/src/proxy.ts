import type { NextRequest } from "next/server";
import { getAuth } from "@/lib/auth-server";
import { safeNext } from "@/lib/site";

/** Keeps the session fresh and sends signed-out visitors to the sign-in page. Pages and actions check again themselves. */
export default async function proxy(req: NextRequest) {
  const res = await getAuth().middleware({ loginUrl: "/auth/sign-in" })(req);
  const to = res.headers.get("location");
  if (to && new URL(to, req.url).pathname === "/auth/sign-in") {
    const next = safeNext(req.nextUrl.pathname + req.nextUrl.search);
    // most people who come to hire do not have an account yet
    if (next !== "/app") res.headers.set("location", new URL(`/auth/${next.startsWith("/hire") ? "sign-up" : "sign-in"}?next=${encodeURIComponent(next)}`, req.url).href); // so they end up where they were going
  }
  return res;
}

export const config = { matcher: ["/app/:path*", "/hire/:path*"] };
