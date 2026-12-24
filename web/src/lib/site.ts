export const SITE = "https://ascendjobs.vercel.app";
export const REPO = "https://github.com/nainwalsanju/ascend";

/** Where to go after signing in. Only this site's own workspaces are allowed, so a link can never send someone elsewhere. */
export const safeNext = (v: unknown): string => (typeof v === "string" && /^\/(app|hire)(\?[\w=&%:.-]*)?$/.test(v) ? v : "/app");
