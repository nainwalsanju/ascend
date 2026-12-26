// Saves each company's own site icon to public/logos/<domain>.png, so pages never load images from other sites.
// Only the company's domain is sent. Run again after adding a company: node scripts/logos.mjs
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const domains = [...new Set(JSON.parse(readFileSync("src/lib/companies.json", "utf8")).map((c) => c.domain))];
const queue = domains.filter((d) => process.argv.includes("--all") || !existsSync(`public/logos/${d}.png`));
const missing = [];
const size = (b) => b.readUInt32BE(16);
const isPng = (b) => b.subarray(0, 4).toString("hex") === "89504e47";
async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}
/** The icon the company's own site gives phones, for when the usual favicon is missing or tiny. */
async function touchIcon(d) {
  const page = await fetch(`https://${d}/`, { signal: AbortSignal.timeout(15000), headers: { "user-agent": "Mozilla/5.0" } }).catch(() => null);
  const html = page?.ok ? await page.text() : "";
  const links = [...html.matchAll(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*>/gi)].map((m) => m[0]);
  const hrefs = links.filter((l) => /apple-touch|png/i.test(l)).map((l) => l.match(/href=["']([^"']+)/i)?.[1]).filter(Boolean);
  for (const h of [...hrefs, "/apple-touch-icon.png"]) {
    const png = await get(new URL(h.replaceAll("&amp;", "&"), page?.url ?? `https://${d}/`)).catch(() => null);
    if (png && isPng(png) && size(png) >= 48 && png.length < 60000) return png;
  }
  return null;
}
await Promise.all(
  Array.from({ length: 10 }, async () => {
    while (queue.length) {
      const d = queue.shift();
      try {
        const png = await get(`https://www.google.com/s2/favicons?domain=${d}&sz=128`);
        const usual = png && isPng(png) ? png : null;
        const best = usual && size(usual) >= 48 ? usual : ((await touchIcon(d)) ?? usual);
        if (best) writeFileSync(`public/logos/${d}.png`, best);
        else missing.push(d);
      } catch {
        missing.push(d);
      }
    }
  }),
);
const width = (d) => readFileSync(`public/logos/${d}.png`).readUInt32BE(16);
const small = domains.filter((d) => existsSync(`public/logos/${d}.png`) && width(d) < 48);
console.log(`${domains.length} domains, missing: ${missing.join(" ") || "none"}`);
console.log(`smaller than 48px: ${small.map((d) => `${d}(${width(d)})`).join(" ") || "none"}`);
