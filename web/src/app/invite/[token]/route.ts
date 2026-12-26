import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { inviteIsOpen } from "@/lib/person";

/** Remembers a one-time invite for a day, then hands over to sign-up. The account page uses it once (see /app). */
export async function GET(_req: Request, { params }: RouteContext<"/invite/[token]">) {
  const { token } = await params;
  if (!(await inviteIsOpen(token))) redirect("/auth/sign-in");
  (await cookies()).set("ascend_invite", token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/app", maxAge: 86_400 });
  redirect("/auth/sign-up?invited=1");
}
