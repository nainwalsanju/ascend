import "server-only";
import { getVercelOidcToken } from "@vercel/functions/oidc";
import { cleanSkills } from "./skills";
import type { Question } from "./types";

// Build from a closed vocabulary. No raw profile, job text, options, saved answers or contact fields go to a model.
type Input = { skills: string[]; years?: string; jobs: { skills: string[]; questions: Question[] }[] };
const intents = [
  [
    /^(?:why (?:us|this (?:job|role|position|company)|do you want to (?:join us|work (?:here|with us|for us)))|what (?:interests|excites) you about this (?:job|role|position))$/,
    "Why this role?",
  ],
  [
    /^(?:why (?:are you|would you be) (?:a |the )?(?:good|great|best|right) (?:fit|candidate)(?: for this (?:role|job|position))?|why should we hire you|cover letter|tell us about yourself)$/,
    "Explain the fit for this role.",
  ],
  [
    /^(?:what are your (?:top |technical |relevant )?skills|(?:which|what) (?:of these )?(?:skills|technologies|programming languages|tools)(?: do you (?:know|use|have experience (?:with|in)))?|(?:primary |technical )?skills|(?:describe|summarize|outline|tell us about) your (?:technical |relevant |professional )?(?:experience|skills|technical background)|what (?:programming languages|tools|technologies) are you familiar with)$/,
    "Which skills are relevant?",
  ],
] as const;

export function suggestionInput(input: Input) {
  const skills = cleanSkills(input.skills);
  const years = /^\d{1,2}(?:\.\d)?$/.test(input.years ?? "") ? Number(input.years) : undefined;
  const tasks = input.jobs
    .flatMap((job, j) =>
      job.questions.flatMap((q, i) => {
        if (q.answer || q.from !== "none" || q.kind === "personal" || q.kind === "file") return [];
        const label = q.label
          .toLowerCase()
          .replace(/[?*:!.]+$/g, "")
          .trim();
        const intent = intents.find(([rule]) => rule.test(label))?.[1];
        if (!intent) return [];
        const options = cleanSkills(q.options);
        if (
          options.length !== q.options.length ||
          options.some((x, n) => x.toLowerCase() !== q.options[n].toLowerCase()) ||
          (!options.length && q.kind === "choice")
        )
          return [];
        return [{ id: j + "-" + i, question: intent, roleSkills: cleanSkills(job.skills), options }];
      }),
    )
    .slice(0, 40);
  return { skills, years, tasks };
}

export async function suggest(input: Input) {
  // Answer only affirmative, unqualified questions backed by an exact profile skill.
  const skills = cleanSkills(input.skills);
  for (const job of input.jobs)
    for (const q of job.questions) {
      if (q.kind !== "choice" || q.from !== "none" || q.answer || q.options.length !== 2) continue;
      const match = /^(?:do you have experience (?:with|in)|have you used) (.{1,50}?)\??$/i.exec(q.label.trim());
      const yes = q.options.find((o) => /^yes$/i.test(o));
      if (
        match &&
        yes &&
        q.options.some((o) => /^no$/i.test(o)) &&
        skills.some((s) => s.toLowerCase() === match[1].toLowerCase())
      ) {
        q.answer = yes;
        q.from = "you";
      }
    }
  const safe = suggestionInput(input);
  if (!safe.tasks.length || !safe.skills.length) return "No matching skill or motivation questions needed AI.";
  try {
    const token = process.env.AI_GATEWAY_API_KEY || (await getVercelOidcToken());
    const response = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.ASCEND_DRAFT_MODEL || "openai/gpt-4o-mini",
        max_tokens: 3000,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "Return one JSON object mapping each task id to a short first-person draft in plain English. Only use candidate skills and total years. Role skills describe the job, not the person. Never invent background, employers, metrics or preferences. For options choose one exact option present in candidate skills. Omit unsupported tasks.",
          },
          { role: "user", content: JSON.stringify(safe) },
        ],
      }),
    });
    if (!response.ok) throw new Error();
    const answers = JSON.parse((await response.json()).choices[0].message.content);
    let filled = 0;
    for (const task of safe.tasks) {
      const value = answers?.[task.id];
      if (typeof value !== "string" || !value.trim() || value.length > 1500 || /@|https?:|www\.|\d{7}/i.test(value)) continue;
      if (task.options.length && (!task.options.includes(value) || !safe.skills.includes(value))) continue;
      const [j, i] = task.id.split("-").map(Number);
      const q = input.jobs[j].questions[i];
      const choice = q.options.find((o) => o.toLowerCase() === value.toLowerCase());
      Object.assign(q, { answer: choice ?? value.trim(), from: "ai" });
      filled++;
    }
    return filled ? "Review the AI drafts before using them." : "AI left these questions for you.";
  } catch {
    return "AI was unavailable. Your saved answers and profile still filled the forms.";
  }
}
