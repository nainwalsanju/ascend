import { cookies } from "next/headers";
import { currentUser } from "@/lib/auth";
import { finishGmail } from "@/lib/gmail";
import { SITE } from "@/lib/site";

export async function GET(request: Request) {
  const user = await currentUser();
  const params = new URL(request.url).searchParams;
  const jar = await cookies();
  const cookie = jar.get("__Host-gmail-connect")?.value;
  jar.set("__Host-gmail-connect", "", { secure: true, httpOnly: true, path: "/", maxAge: 0 });
  let status = "failed";
  try {
    if (user && cookie && params.has("state") && params.has("code")) {
      await finishGmail(user.id, params.get("state")!, cookie, params.get("code")!);
      status = "connected";
    }
  } catch {
    /* Never log an OAuth response or callback parameters. */
  }
  return Response.redirect(SITE + "/app?view=applications&gmail=" + status, 303);
}
