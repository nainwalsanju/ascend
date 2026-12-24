import type { MetadataRoute } from "next";
import { cacheLife } from "next/cache";
import { query } from "@/lib/db";
import { SITE } from "@/lib/site";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheLife("hours");
  const jobs = process.env.DATABASE_URL
    ? await query<{ path: string; changed: string }>("select url as path, last_seen_at as changed from jobs where company_id is not null and live and closed_at is null and expires_at > now() order by first_seen_at desc limit 5000")
    : [];
  return [...["", "/employers", "/demo", "/demo/hire", "/privacy"].map((path) => ({ url: `${SITE}${path}` })), ...jobs.map((j) => ({ url: `${SITE}${j.path}`, lastModified: j.changed }))];
}
