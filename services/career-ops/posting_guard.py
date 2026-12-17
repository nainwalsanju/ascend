"""
Posting Integrity Guard for Ascend Career-Ops.
Ported conceptually from upstream santifer/career-ops v1.41.0 (posting-guard.mjs).
Detects and strips invisible Unicode/tag-character prompt injection and bidi spoofing
in untrusted third-party job postings before evaluation or LLM prompting.
"""

import re

INVISIBLE_CHARS_RE = re.compile(
    r"[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\U000E0000-\U000E007F]"
)

INJECTION_LINE_RE = re.compile(
    r"(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions|"
    r"disregard\s+(?:all\s+)?instructions|"
    r"system\s*prompt\s*:|<\|im_start\|>|"
    r"you\s+are\s+now\s+(?:a|an)\s+|"
    r"output\s+only\s+(?:this\s+)?json\s+score\s*[:=]\s*5)",
    re.IGNORECASE,
)


def sanitize_posting_text(text: str) -> tuple[str, list[str]]:
    """Strips invisible tampering characters and flags instruction-shaped lines."""
    if not text:
        return "", []

    warnings: list[str] = []
    invisible_hits = INVISIBLE_CHARS_RE.findall(text)
    if invisible_hits:
        warnings.append(f"stripped_{len(invisible_hits)}_invisible_chars")
    cleaned = INVISIBLE_CHARS_RE.sub("", text)

    if INJECTION_LINE_RE.search(cleaned):
        warnings.append("instruction_shaped_text_detected")
        cleaned = INJECTION_LINE_RE.sub("[FILTERED_UNTRUSTED_DIRECTIVE]", cleaned)

    return cleaned, warnings


CLOSED_POSTING_SIGNALS = (
    "this job is no longer available",
    "no longer accepting applications",
    "position has been filled",
    "this position has been closed",
    "job posting has expired",
    "the job you are looking for is no longer open",
    "sorry, we couldn't find that job",
)
