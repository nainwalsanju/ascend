"""
AI Phrase Blacklist, Short-Circuit Writing Rubric & Refinement Engine.
Adapted from upstream srbhr/Resume-Matcher v1.4.0 (apps/backend/app/prompts/refinement.py & writing.py).
Identifies overused AI buzzwords and weak resume phrasing without fabricating metrics.
"""

import re

AI_PHRASE_BLACKLIST: set[str] = {
    # Action verbs overused by LLMs
    "spearheaded", "orchestrated", "championed", "synergized", "leveraged",
    "revolutionized", "pioneered", "catalyzed", "operationalized", "architected",
    "envisioned", "effectuated", "endeavored", "facilitated", "utilized",
    # Corporate buzzwords
    "synergy", "synergies", "paradigm", "paradigm shift", "best-in-class",
    "world-class", "cutting-edge", "bleeding-edge", "game-changer", "game-changing",
    "disruptive", "disruptor", "holistic", "robust", "scalable", "actionable",
    "impactful", "proactive", "proactively", "stakeholder", "deliverables",
    "bandwidth", "circle back", "deep dive", "move the needle",
    "low-hanging fruit", "touch base", "value-add",
    # Filler phrases
    "in order to", "for the purpose of", "with a view to",
    "at the end of the day", "moving forward", "going forward",
    "on a daily basis", "on a regular basis", "in a timely manner",
    "at this point in time", "due to the fact that", "in the event that",
    "in light of the fact that",
    # Punctuation clichés
    "\u2014", "---", "--",
}

AI_PHRASE_REPLACEMENTS: dict[str, str] = {
    "spearheaded": "led",
    "orchestrated": "coordinated",
    "championed": "advocated for",
    "synergized": "collaborated",
    "leveraged": "used",
    "revolutionized": "transformed",
    "pioneered": "introduced",
    "catalyzed": "initiated",
    "operationalized": "implemented",
    "architected": "designed",
    "envisioned": "planned",
    "effectuated": "completed",
    "endeavored": "worked",
    "facilitated": "helped",
    "utilized": "used",
    "synergy": "collaboration",
    "synergies": "collaborations",
    "paradigm": "approach",
    "paradigm shift": "change",
    "best-in-class": "high-performance",
    "world-class": "production-grade",
    "cutting-edge": "modern",
    "bleeding-edge": "modern",
    "game-changer": "innovation",
    "game-changing": "innovative",
    "disruptive": "innovative",
    "holistic": "comprehensive",
    "robust": "fault-tolerant",
    "scalable": "high-throughput",
    "actionable": "practical",
    "impactful": "effective",
    "proactive": "active",
    "proactively": "actively",
    "stakeholder": "partner / team",
    "deliverables": "outputs",
    "bandwidth": "capacity",
    "circle back": "follow up",
    "deep dive": "analysis",
    "move the needle": "advance metrics",
    "low-hanging fruit": "quick wins",
    "touch base": "connect",
    "value-add": "benefit",
    "in order to": "to",
    "for the purpose of": "to",
    "with a view to": "to",
    "at the end of the day": "",
    "moving forward": "",
    "going forward": "",
    "on a daily basis": "daily",
    "on a regular basis": "regularly",
    "in a timely manner": "promptly",
    "at this point in time": "now",
    "due to the fact that": "because",
    "in the event that": "if",
    "in light of the fact that": "since",
    "\u2014": ", ",
    "---": ", ",
    "--": ", ",
}

WEAK_OPENERS = (
    "responsible for",
    "helped with",
    "assisted in",
    "involved in",
    "participated in",
    "worked on",
    "tasked with",
)


def audit_bullet_for_ai_phrases(bullet: str) -> list[dict]:
    """Scans a resume bullet against the upstream Short-Circuit AI phrase blacklist."""
    findings = []
    bullet_lower = bullet.lower()
    for phrase in sorted(AI_PHRASE_BLACKLIST, key=len, reverse=True):
        matched = (
            bool(re.search(r"\b" + re.escape(phrase) + r"\b", bullet_lower))
            if phrase[0].isalpha()
            else phrase in bullet_lower
        )
        if matched:
            replacement = AI_PHRASE_REPLACEMENTS.get(phrase, "rephrase to specific technical action")
            findings.append({
                "detected_phrase": phrase,
                "suggested_replacement": replacement,
            })
    return findings


def audit_bullet_writing_rubric(bullet: str) -> list[str]:
    """Deterministic checks from Resume-Matcher v1.4.0 writing rubric."""
    issues = []
    lower = bullet.strip().lower()
    for opener in WEAK_OPENERS:
        if lower.startswith(opener):
            issues.append(f"weak_opener ('{opener}')")
            break
    if re.search(r"\b(i|my|me)\b", lower):
        issues.append("first_person_pronoun")
    word_count = len(re.findall(r"\S+", bullet))
    if word_count > 42:
        issues.append(f"long_bullet ({word_count} words; target <= 35-42)")
    return issues
