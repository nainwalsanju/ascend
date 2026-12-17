"""
Application Form Auto-Answers Generator.
Generates high-converting, truthful answers to common application portal questions (Greenhouse, Lever, Ashby)
strictly adhering to the candidate's verified architectural wins.
"""

import os
from pathlib import Path
import requests

DEFAULT_QUESTIONS = [
    {
        "id": "why_company",
        "question": "Why are you interested in joining {company} and this specific role?",
        "instruction": "Explain how candidate's background in cloud/FinOps infrastructure, production AI SDLC agents, and high-scale distributed payments aligns with the company's engineering mission.",
    },
    {
        "id": "complex_system_challenge",
        "question": "Describe the most complex distributed systems or infrastructure challenge you have solved.",
        "instruction": "Detail zero-downtime 10B-record RDS-to-Aurora database migration, 50M+ txn/day Kafka/CQRS/Saga payments, or multi-tenant Spot Ocean/Console IAM & cross-account infra.",
    },
    {
        "id": "fullstack_ai_experience",
        "question": "Describe your experience building production AI agents, sandboxes, and AI infrastructure.",
        "instruction": "Detail Flexera production triage-to-PR/SDLC AI agents, AI PR review toolkits, PocketOps E2B multi-agent cloud workspace, and the local multi-agent software factory.",
    },
    {
        "id": "production_incident_defense",
        "question": "Describe a situation where you diagnosed and resolved a critical reliability or latency bottleneck.",
        "instruction": "Explain Confluent Kafka migration tuning (3x to 2M+ events/s), AWS multi-region DR cutting RTO from 8h to 15m, or Redis-locked UPI failover across 15+ banks.",
    },
    {
        "id": "compensation_availability",
        "question": "What are your compensation expectations, location flexibility, and earliest start date?",
        "instruction": "Target: $100k+ USD/yr for global remote roles or competitive senior/staff compensation for India remote/hybrid. Available per standard notice period; based in Dehradun, India, open to remote globally or India hybrid.",
    },
]


def _load_candidate_profile() -> dict:
    """Loads candidate profile dynamically from local master_resume.yaml, example yaml, or env vars."""
    candidate_paths = [
        Path("/app/resume/master_resume.yaml"),
        Path("resume/master_resume.yaml"),
        Path("/app/resume/master_resume.example.yaml"),
        Path("resume/master_resume.example.yaml"),
    ]
    chosen_path = next((p for p in candidate_paths if p.exists()), None)

    candidate_name = os.getenv("CANDIDATE_NAME", "Sanjay Nainwal")
    facts = []

    if chosen_path:
        try:
            import yaml

            with open(chosen_path, "r", encoding="utf-8") as f:
                data = yaml.safe_load(f)
                cv = data.get("cv", {})
                candidate_name = cv.get("name", candidate_name)
                for exp in cv.get("sections", {}).get("experience", []):
                    comp = exp.get("company", "")
                    pos = exp.get("position", "")
                    highlights = exp.get("highlights", [])
                    facts.append(f"- {comp} ({pos}): " + "; ".join(highlights[:2]))
                for proj in cv.get("sections", {}).get("projects", []):
                    pname = proj.get("name", "")
                    highlights = proj.get("highlights", [])
                    facts.append(f"- Project {pname}: " + "; ".join(highlights[:1]))
        except Exception:
            pass

    if not facts:
        facts = [
            "- Flexera (Spot Ocean & Console): Production Java/Spring/Node APIs, IAM group policies, TTL admin impersonation, and production SDLC/triage-to-PR AI agents.",
            "- BharatPe (SDE-2): 50M+ txn/day Kafka/CQRS/Saga payments, 10B-record RDS-to-Aurora zero-downtime migration, AWS multi-region DR (8h to 15m RTO).",
            "- AI Infra Projects: PocketOps (Spring Boot + Expo + E2B multi-agent sandboxes), Local Software Factory + OpenObserve, Ascend.",
        ]

    return {"name": candidate_name, "facts": "\n".join(facts)}


def generate_application_answers_bundle(
    company: str,
    role: str,
    api_key: str = None,
    model: str = None,
) -> dict:
    """Generates customized truthful answers for a given company and role."""
    api_key = api_key or os.getenv("GEMINI_API_KEY", "").strip()
    model = model or os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
    profile = _load_candidate_profile()
    answers = {}

    for q in DEFAULT_QUESTIONS:
        prompt = f"""You are drafting authentic, metric-grounded job application answers for {profile['name']}.

Candidate Verified Facts (DO NOT FABRICATE):
{profile['facts']}

Target Company: {company}
Target Role: {role}
Question: {q['question'].format(company=company)}
Guidance: {q['instruction']}

Write a concise, grounded answer (1-2 short paragraphs, no corporate fluff or invented metrics)."""

        if api_key:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
            payload = {
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"temperature": 0.2},
            }
            try:
                res = requests.post(url, json=payload, timeout=20)
                if res.status_code == 200:
                    text = res.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
                    answers[q["id"]] = {
                        "question": q["question"].format(company=company),
                        "answer": text,
                    }
                    continue
            except Exception as e:
                print(f"[Warning] Gemini API call failed for {q['id']}: {e}")

        if q["id"] == "complex_system_challenge":
            ans = (
                "At BharatPe, I led a zero-downtime migration of a 10-billion-record dataset from AWS RDS to Amazon Aurora "
                "using sharding and read replicas (improving query performance 60% and cutting latency 45%) alongside owning a 50M+ txn/day "
                "Kafka/Saga/CQRS payment platform. Currently at Flexera (Spot Ocean/Console), I build control-plane APIs, IAM group policies, "
                "time-bound admin impersonation, and multi-tenant infrastructure services."
            )
        elif q["id"] == "fullstack_ai_experience":
            ans = (
                "At Flexera, I shipped production SDLC AI agents (triage-to-PR automation, hosted workflow agents, reusable AI PR review toolkits, "
                "and agent-ready repository context). Outside work, I built PocketOps (Spring Boot 3.5 + Expo + E2B cloud sandboxes streaming "
                "multiple coding agents with a secret firewall and test-integrity merge gate) and a local multi-agent Software Factory with OpenObserve telemetry."
            )
        elif q["id"] == "production_incident_defense":
            ans = (
                "I migrated a high-volume streaming cluster to Confluent Kafka within one week and tuned partitions/consumers to triple throughput "
                "to 2M+ events/second, designed AWS multi-region disaster recovery cutting RTO from 8 hours to 15 minutes, and implemented Redis-locked "
                "dynamic QR failover improving UPI continuity 35% across 15+ partner banks."
            )
        elif q["id"] == "compensation_availability":
            ans = (
                "For global remote roles I am targeting $100,000+ USD base/total compensation depending on scope and equity; for India remote/hybrid roles, "
                "market-competitive Senior/Staff compensation (50+ LPA target). Based in Dehradun, India, fully equipped for asynchronous global remote collaboration "
                "or India hybrid, and available per standard notice period."
            )
        else:
            ans = (
                f"{company}'s focus on {role} directly matches my work building production AI SDLC agents, cloud/FinOps control planes at Flexera (Spot Ocean), "
                "multi-agent E2B sandbox workspaces (PocketOps), and 50M+ txn/day distributed backend services at BharatPe."
            )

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
