"""
Application Form Auto-Answers Generator.
Drafts answers to common application portal questions (Greenhouse, Lever, Ashby) from the candidate's own resume.
"""

import os
from pathlib import Path
import requests

import candidate_info

# "words" pick the resume bullets that fit a question when no AI is configured.
DEFAULT_QUESTIONS = [
    {
        "id": "why_company",
        "question": "Why are you interested in joining {company} and this specific role?",
        "instruction": "Connect one or two of the candidate's facts to what this company and role need.",
        "words": ("built", "platform", "product", "led"),
    },
    {
        "id": "complex_system_challenge",
        "question": "Describe the most complex distributed systems or infrastructure challenge you have solved.",
        "instruction": "Use the single hardest systems, data or migration fact: the problem, what was done, the result.",
        "words": ("migrat", "distributed", "scale", "zero-downtime", "throughput", "latency"),
    },
    {
        "id": "fullstack_ai_experience",
        "question": "Describe your experience building production AI agents, sandboxes, and AI infrastructure.",
        "instruction": "Use only facts about AI, agents or automation. If there are none, say so plainly.",
        "words": ("agent", "llm", "rag", "machine learning", "automation"),
    },
    {
        "id": "production_incident_defense",
        "question": "Describe a situation where you diagnosed and resolved a critical reliability or latency bottleneck.",
        "instruction": "Use a fact about reliability, latency, cost or recovery: the cause, the fix, the measured effect.",
        "words": ("reliab", "latency", "incident", "failover", "recovery", "uptime", "reduc"),
    },
    {
        "id": "compensation_availability",
        "question": "What are your compensation expectations, location flexibility, and earliest start date?",
        "instruction": "State the location from the facts. Leave salary and start date as [YOUR ANSWER].",
        "words": (),
    },
]


def _facts(me: dict) -> str:
    lines = [f"- {where}: {win}" for where, win in me["wins"][:12]]
    if me["location"]:
        lines.append(f"- Location: {me['location']}")
    return "\n".join(lines)


def _fallback(q: dict, me: dict) -> str:
    """No AI: the resume bullets that fit the question, never invented text."""
    picks = [w for w in me["wins"] if any(k in w[1].lower() for k in q["words"])][:2]
    if not picks:
        return "[Write this one yourself: your resume has no matching facts]"
    return " ".join(f"At {where}: {win.rstrip('.')}." if where else f"{win.rstrip('.')}." for where, win in picks)


def generate_application_answers_bundle(
    company: str,
    role: str,
    api_key: str = None,
    model: str = None,
) -> dict:
    """Generates customized truthful answers for a given company and role."""
    api_key = api_key or os.getenv("GEMINI_API_KEY", "").strip()
    model = model or os.getenv("GEMINI_MODEL", "").strip() or "gemini-flash-latest"
    profile = candidate_info.load()
    answers = {}

    for q in DEFAULT_QUESTIONS:
        prompt = f"""You are drafting authentic, metric-grounded job application answers for {profile['name']}.

Candidate Verified Facts (DO NOT FABRICATE):
{_facts(profile)}

Target Company: {company}
Target Role: {role}
Question: {q['question'].format(company=company)}
Guidance: {q['instruction']}

Write a concise, grounded answer (1-2 short paragraphs, no corporate fluff or invented metrics)."""

        if api_key:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            payload = {
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"temperature": 0.2},
            }
            try:
                res = requests.post(url, headers={"x-goog-api-key": api_key}, json=payload, timeout=20)
                if res.status_code == 200:
                    text = res.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
                    answers[q["id"]] = {
                        "question": q["question"].format(company=company),
                        "answer": text,
                    }
                    continue
            except Exception as e:
                print(f"[Warning] Gemini API call failed for {q['id']}: {e}")

        ans = _fallback(q, profile)

        answers[q["id"]] = {
            "question": q["question"].format(company=company),
            "answer": ans,
        }

    return answers


def export_application_answers_report(companies: list[dict], output_path: Path):
    """Generates the Markdown cheat-sheet for fast copy-pasting during job applications."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        f.write("# Job Application Form Auto-Answers (Greenhouse / Ashby / Lever)\n\n")
        f.write("Pre-drafted, truthful answers grounded in verified resume experience and workspace projects.\n\n")
        f.write("---\n\n")

        for c in companies:
            f.write(f"## {c['company']} — {c['role']}\n\n")
            bundle = generate_application_answers_bundle(c["company"], c["role"])
            for item in bundle.values():
                f.write(f"### Q: {item['question']}\n")
                f.write(f"{item['answer']}\n\n")
            f.write("---\n\n")
