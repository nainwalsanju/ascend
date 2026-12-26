import { extractText, getDocumentProxy } from "unpdf";
import { COUNTRIES } from "./classify";
import type { Facts } from "./types";

export const MAX_RESUME_BYTES = 4 * 1024 * 1024; // Vercel accepts at most 4.5 MB per request

/** Text of a resume PDF. Throws a message made for the person who uploaded it. */
export async function readResume(bytes: Uint8Array): Promise<string> {
  if (bytes.length > MAX_RESUME_BYTES) throw new Error("That PDF is larger than 4 MB. Export a smaller one and try again.");
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "%PDF") throw new Error("Choose a PDF file.");
  let text: string;
  try {
    const pdf = await getDocumentProxy(bytes);
    if (pdf.numPages > 12) throw new RangeError();
    text = (await extractText(pdf, { mergePages: false })).text.join("\n");
  } catch (err) {
    throw new Error(err instanceof RangeError ? "That PDF has more than 12 pages. Upload just your resume." : "This PDF could not be opened. Export it again without a password.");
  }
  text = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < 200) throw new Error("No text was found in this PDF, so it may be a scan. Export it from the app you wrote it in.");
  return text;
}

/** Contact details printed on the resume, shown for the person to check before they are used. */
export function findContact(text: string): Facts {
  const facts: Facts = {};
  const first = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  const name = first.match(/^([\p{Lu}][\p{L}.'’-]*(?: [\p{Lu}][\p{L}.'’-]*){1,3})(?=$| [^\p{L}]| \|)/u)?.[1];
  if (name && !/resume|curriculum/i.test(name)) {
    const words = name.split(" ").map((w) => (w.length > 2 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w));
    facts.first_name = words[0];
    facts.last_name = words.slice(1).join(" ");
  }
  facts.email = text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0];
  // 10 to 13 digits, but not a pair of years such as "2019-06 - 2021-05"
  facts.phone = text.match(/(?<![\w-])(?!\(?(?:19|20)\d\d[ )]*[-/ ])\+?\(?\d(?:[ ()-]{0,3}\d){9,12}(?!\d)/)?.[0];
  const linkedin = text.match(/linkedin\.com\/in\/([\w%-]+)/i)?.[1];
  const github = text.match(/github\.com\/([\w-]+)/i)?.[1];
  if (linkedin) facts.linkedin = `https://www.linkedin.com/in/${linkedin}`;
  if (github) facts.github = `https://github.com/${github}`;
  const top = text.slice(0, 400);
  facts.country = Object.entries(COUNTRIES).find(([code, c]) => code !== "US" && c.re.test(top))?.[0] ?? (COUNTRIES.US.re.test(top.replace(/\bus\b/g, "")) ? "US" : undefined);
  return Object.fromEntries(Object.entries(facts).filter(([, v]) => v));
}
