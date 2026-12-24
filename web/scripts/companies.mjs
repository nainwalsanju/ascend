// One-off helper: turns a probe result into src/lib/companies.json. Usage: node scripts/companies.mjs <boards.json>
import { readFileSync, writeFileSync } from "node:fs";
const rows = JSON.parse(readFileSync(process.argv[2], "utf8"))
  .filter((c) => c.n > 0)
  .map(({ ats, board, name, domain }) => ({ ats, board, name, domain }))
  .sort((a, b) => a.name.localeCompare(b.name));
writeFileSync("src/lib/companies.json", "[\n" + rows.map((r) => "  " + JSON.stringify(r)).join(",\n") + "\n]\n");
console.log(rows.length, "companies");
