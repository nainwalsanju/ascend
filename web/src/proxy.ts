import type { NextRequest } from "next/server";
import { getAuth } from "@/lib/auth-server";

/** Keeps the session fresh and sends signed-out visitors to the sign-in page. Pages and actions check again themselves. */
export default function proxy(req: NextRequest) {
  return getAuth().middleware({ loginUrl: "/auth/sign-in" })(req);
}

export const config = { matcher: ["/app/:path*"] };
