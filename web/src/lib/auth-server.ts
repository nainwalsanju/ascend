import { createNeonAuth } from "@neon/auth/next/server";

let instance: ReturnType<typeof createNeonAuth> | undefined;

/** Neon's managed sign-in. Created on first use, so a build without the sign-in settings still succeeds. */
export function getAuth() {
  instance ??= createNeonAuth({
    baseUrl: process.env.NEON_AUTH_BASE_URL!,
    // other devices notice a password reset or a closed account within a minute
    cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET!, sessionDataTtl: 60 },
  });
  return instance;
}
