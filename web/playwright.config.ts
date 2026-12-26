import { defineConfig, devices } from "@playwright/test";

// Runs against a built app with a scanned database: npm run build && npm run start -- -p 3010, then npm run test:e2e
export default defineConfig({
  testDir: "e2e",
  timeout: 45_000,
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:3010", channel: process.env.CI ? undefined : "chrome", trace: "retain-on-failure", timezoneId: "Asia/Kolkata" /* not the server's, so a date written differently by each is caught */ },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 860 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
});
