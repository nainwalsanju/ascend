import { currentUser } from "@/lib/auth";
import { companyOf, resumeOf } from "@/lib/hire";

/** The resume of someone who applied to, or said yes to, the signed-in person's company. */
export async function GET(_req: Request, { params }: RouteContext<"/hire/resume/[id]">) {
  const user = await currentUser();
  const company = user && (await companyOf(user.id));
  const file = company && (await resumeOf(company, (await params).id));
  if (!file) return new Response("This resume is not available.", { status: 404 });
  const name = file.name.replace(/[^\w .-]/g, "_").replace(/\.pdf$/i, "") || "resume";
  return new Response(new Uint8Array(file.pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}.pdf"`, "cache-control": "private, no-store", "content-security-policy": "sandbox" },
  });
}
