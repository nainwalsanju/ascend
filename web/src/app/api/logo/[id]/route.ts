import { query } from "@/lib/db";

/** A company's own logo, or its first letter until it adds one. */
export async function GET(_req: Request, { params }: RouteContext<"/api/logo/[id]">) {
  const { id } = await params;
  const [c] = /^[\da-f-]{36}$/.test(id) ? await query<{ name: string; logo: Buffer | null }>("select name, logo from companies where id::text = $1", [id]) : [];
  if (!c) return new Response(null, { status: 404 });
  const cache = { "cache-control": "public, max-age=300, stale-while-revalidate=86400" };
  if (c.logo) return new Response(new Uint8Array(c.logo), { headers: { ...cache, "content-type": "image/png" } });
  const letter = c.name.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase() ?? "";
  return new Response(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#e0eff3"/><text x="32" y="44" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="600" font-size="34" fill="#094d62">${letter}</text></svg>`,
    { headers: { ...cache, "content-type": "image/svg+xml", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" } },
  );
}
