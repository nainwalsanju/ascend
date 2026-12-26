import { gzipSync } from "node:zlib";
import { currentUser } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET() {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  const rows = await query("select source,collection,records,imported_at from desktop_archive where user_id=$1", [user.id]);
  return new Response(new Uint8Array(gzipSync(JSON.stringify(rows))), {
    headers: {
      "Content-Type": "application/gzip",
      "Cache-Control": "private, no-store",
      "Content-Disposition": "attachment; filename=ascend-desktop.json.gz",
    },
  });
}
