export const kinds = {
  assessment: "Assessment",
  interview: "Interview",
  receipt: "Application receipt",
  reply: "Employer reply",
};
export type Imported = { job: string; kind: keyof typeof kinds; body: string; link: string; due: string | null };
export type Update = Imported & { id: string; done: boolean; created_at: string; company: string; title: string };
export type RequestTask = { title: string; link: string; due: string };
export type Assessment = RequestTask & { revision: string; status: "pending" | "done" | "declined" };

export function safeLink(value: unknown) {
  if (typeof value !== "string" || value.length > 2048 || !/^(https:\/\/)[^\s\\]+$/i.test(value)) return "";
  try {
    const u = new URL(value);
    if (
      u.username ||
      u.password ||
      u.port ||
      !u.hostname.includes(".") ||
      /\.(local|localhost|internal|\d+)\.?$/i.test(u.hostname) ||
      u.hostname.includes(":")
    )
      return "";
    return u.href;
  } catch {
    return "";
  }
}
// Only offer unambiguous fields. A person confirms them before storage.
export function analyzeUpdate(text: string) {
  const kind: Imported["kind"] = /\b(assessment|challenge|take[- ]home|coding test|assignment)\b/i.test(text)
    ? "assessment"
    : /\b(interview|phone screen|screening call)\b/i.test(text)
      ? "interview"
      : /\b(application (?:was )?(?:received|submitted)|received your application|thank you for applying)\b/i.test(text)
        ? "receipt"
        : "reply";
  const url = text.match(/https:\/\/[^\s<>"']+/i)?.[0]?.replace(/[.,;)]+$/, "");
  const day = text.match(/\b20\d\d-\d\d-\d\d\b/)?.[0] ?? "";
  return { kind, link: safeLink(url), day };
}
export function localField(date: Date) {
  return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
