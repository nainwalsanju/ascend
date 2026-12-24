import json
import os
import re
import sys
from pathlib import Path
import requests
import yaml
from refinement import audit_bullet_for_ai_phrases, audit_bullet_writing_rubric

try:
    from pypdf import PdfReader
except ImportError:
    PdfReader = None

RESUMES_DIR = Path(os.getenv("RESUMES_DIR", "/app/data/resumes"))
JOBS_DIR = Path(os.getenv("JOBS_DIR", "/app/data/jobs"))
OUTPUT_DIR = Path(os.getenv("OUTPUT_DIR", "/app/data/reports"))

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "").strip() or "gemini-flash-latest"
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "").strip()
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.2").strip()
_OLLAMA_AVAILABLE = None
OPENAI_COMPAT_BASE_URL = os.getenv("OPENAI_COMPAT_BASE_URL", "").strip()
OPENAI_COMPAT_API_KEY = os.getenv("OPENAI_COMPAT_API_KEY", "").strip()
OPENAI_COMPAT_MODEL = os.getenv("OPENAI_COMPAT_MODEL", "").strip()

# The AI scores the work, not the person: links, email and phone are taken out of the text it gets.
PRIVATE = re.compile(r"\[[^\]]*\]\([^)]*\)|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?://|www\.)\S+|\b(?:linkedin|github)\.com/\S+"
                     r"|(?<![\w-])(?!\(?(?:19|20)\d\d[ )]*[-/ ])\+?\(?\d(?:[ ()-]{0,3}\d){9,12}(?!\d)")


def load_resume_text() -> tuple[str, list[str], list[dict]]:
    """Loads resume content from master_resume.yaml first, falling back to PDF only if YAML is absent."""
    bullets = []
    experiences = []
    text_content = ""

    master_target = RESUMES_DIR / "master_resume.yaml"
    example_target = RESUMES_DIR / "master_resume.example.yaml"

    chosen_yaml = None
    if master_target.exists():
        chosen_yaml = master_target
    elif example_target.exists():
        chosen_yaml = example_target
    else:
        all_yamls = list(RESUMES_DIR.glob("*.yaml")) + list(RESUMES_DIR.glob("*.yml"))
        if all_yamls:
            chosen_yaml = all_yamls[0]

    if chosen_yaml:
        print(f"[Resume-Matcher] Ingesting resume source: {chosen_yaml.name}")
        with open(chosen_yaml, "r", encoding="utf-8") as f:
            try:
                data = yaml.safe_load(f)
                sections = data.get("cv", {}).get("sections", {})
                text_content = json.dumps(sections, ensure_ascii=False)  # not the name and contact lines above them
                exp_list = sections.get("experience", [])
                if isinstance(exp_list, list):
                    experiences = exp_list
                for sec_name in ["experience", "projects"]:
                    items = sections.get(sec_name, [])
                    if isinstance(items, list):
                        for item in items:
                            if isinstance(item, dict):
                                highlights = item.get("highlights", [])
                                if isinstance(highlights, list):
                                    bullets.extend(highlights)
                                elif isinstance(highlights, str):
                                    bullets.append(highlights)
            except Exception as e:
                print(f"[Warning] Failed parsing YAML: {e}")

    if not text_content:
        pdf_files = sorted((RESUMES_DIR / "rendercv_output").glob("*.pdf")) + sorted(RESUMES_DIR.glob("*.pdf"))
        if pdf_files and PdfReader:
            try:
                reader = PdfReader(str(pdf_files[0]))
                text_content = "\n".join([p.extract_text() or "" for p in reader.pages])
            except Exception as e:
                print(f"[Warning] Failed parsing PDF: {e}")

    return text_content, bullets, experiences


def load_jobs() -> list[tuple[str, str]]:
    """Loads all target job descriptions."""
    jobs = []
    job_files = sorted(list(JOBS_DIR.glob("*.md")) + list(JOBS_DIR.glob("*.txt")))
    for jf in job_files:
        with open(jf, "r", encoding="utf-8") as f:
            jobs.append((jf.stem, f.read()))
    return jobs


def evaluate_xyz_formula(bullets: list[str]) -> dict:
    """Evaluates bullet points against the Google X-Y-Z formula."""
    if not bullets:
        return {"score": 0.0, "details": [], "passed_count": 0, "total": 0}

    strong_action_verbs = {
        "architected", "designed", "engineered", "scaled", "reduced", "spearheaded",
        "optimized", "migrated", "built", "implemented", "developed", "orchestrated",
        "automated", "streamlined", "accelerated", "deployed", "overhauled", "refactored",
        "led", "owned", "delivered", "created",
    }

    metric_pattern = re.compile(
        r"(\d+[\d,]*\s*(%|percent|qps|rps|ms|s|x|gb|tb|k|m|million|billion|\$|users|nodes|cores|repos|repositories|partners|banks|systems|hours|minutes|days|runtimes|skills|services|migrations))|"
        r"(\$\s*\d+[\d,]*)|"
        r"(sub-\d+ms)|"
        r"(99\.\d+%)|"
        r"(\b\d+\+\s+\w+)",
        re.IGNORECASE,
    )

    passed = 0
    results = []

    for bullet in bullets:
        words = re.findall(r"\b\w+\b", bullet.lower())
        first_word = words[0] if words else ""
        has_action = first_word in strong_action_verbs or any(w in strong_action_verbs for w in words[:3])
        has_metric = bool(metric_pattern.search(bullet))
        has_mechanism = any(
            term in bullet.lower()
            for term in ["by", "using", "via", "leveraging", "through", "with", "implementing", "architecting"]
        )

        is_xyz = has_action and has_metric and has_mechanism
        if is_xyz:
            passed += 1

        results.append(
            {
                "bullet": bullet,
                "has_action_verb": has_action,
                "has_metric": has_metric,
                "has_mechanism": has_mechanism,
                "is_valid_xyz": is_xyz,
            }
        )

    xyz_score = (passed / len(bullets)) * 100 if bullets else 0.0
    return {
        "score": round(xyz_score, 1),
        "passed_count": passed,
        "total": len(bullets),
        "details": results,
    }


def extract_keywords(text: str) -> set[str]:
    """Extracts key engineering, distributed systems, FinOps, and AI infrastructure terms."""
    tech_lexicon = [
        "golang", "go", "python", "java", "c++", "rust", "typescript", "javascript",
        "react", "next.js", "node.js", "spring boot", "fastapi",
        "distributed systems", "microservices", "kafka", "apache kafka", "rabbitmq",
        "redis", "postgresql", "mysql", "amazon aurora", "aurora", "cockroachdb",
        "dynamodb", "mongodb", "elasticsearch", "supabase", "apache airflow", "airflow",
        "docker", "kubernetes", "k8s", "aws", "aws sns", "aws sqs", "gcp", "azure",
        "terraform", "ci/cd", "github actions", "rest", "grpc", "graphql", "websockets",
        "qps", "rps", "latency", "throughput", "concurrency", "caching", "idempotency",
        "cqrs", "saga", "scalability", "opentelemetry", "prometheus", "grafana",
        "datadog", "finops", "observability", "sonarqube", "trivy",
        "ai agents", "agentic", "llm", "rag", "mcp", "e2b", "sandboxes", "evals",
        "evaluation", "model gateway", "code review", "triage", "iam", "rbac", "impersonation",
    ]
    found = set()
    lower_text = text.lower()
    for term in tech_lexicon:
        if re.search(r"\b" + re.escape(term) + r"\b", lower_text):
            found.add(term)
    return found


def call_gemini(prompt: str) -> str:
    """Calls Google Gemini Free API if key is available."""
    if not GEMINI_API_KEY:
        return ""
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"},
    }
    try:
        res = requests.post(url, headers={"x-goog-api-key": GEMINI_API_KEY}, json=payload, timeout=35)
        if res.status_code == 200:
            data = res.json()
            return data["candidates"][0]["content"]["parts"][0]["text"]
        print(f"[Gemini API Warning] Status {res.status_code}: {res.text[:300]}")
    except Exception as e:
        print(f"[Gemini API Error]: {e}")
    return ""


def call_openai_compat(prompt: str) -> str:
    """Calls an optional OpenAI-compatible endpoint (OpenRouter, Nvidia NIM, OpenCode Zen)."""
    if not (OPENAI_COMPAT_BASE_URL and OPENAI_COMPAT_MODEL):
        return ""
    url = OPENAI_COMPAT_BASE_URL.rstrip("/") + "/chat/completions"
    headers = {"Content-Type": "application/json"}
    if OPENAI_COMPAT_API_KEY:
        headers["Authorization"] = f"Bearer {OPENAI_COMPAT_API_KEY}"
    payload = {
        "model": OPENAI_COMPAT_MODEL,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.2,
    }
    try:
        res = requests.post(url, headers=headers, json=payload, timeout=35)
        if res.status_code == 200:
            return res.json()["choices"][0]["message"]["content"]
    except Exception as e:
        print(f"[OpenAI-Compat Warning]: {e}")
    return ""


def call_ollama(prompt: str) -> str:
    """Calls local Ollama if configured and reachable (cached probe avoids repeated timeouts)."""
    global _OLLAMA_AVAILABLE
    if not OLLAMA_BASE_URL or _OLLAMA_AVAILABLE is False:
        return ""
    url = f"{OLLAMA_BASE_URL}/api/generate"
    payload = {"model": OLLAMA_MODEL, "prompt": prompt, "stream": False, "format": "json"}
    try:
        res = requests.post(url, json=payload, timeout=3)
        if res.status_code == 200:
            _OLLAMA_AVAILABLE = True
            return res.json().get("response", "")
    except Exception:
        _OLLAMA_AVAILABLE = False
    return ""


def analyze_job_match(resume_text: str, bullets: list[str], job_name: str, jd_text: str) -> dict:
    """Computes comprehensive ATS compatibility score and gap analysis."""
    resume_keywords = extract_keywords(resume_text)
    jd_keywords = extract_keywords(jd_text)

    matched_keywords = resume_keywords.intersection(jd_keywords)
    missing_keywords = jd_keywords.difference(resume_keywords)

    keyword_score = (len(matched_keywords) / len(jd_keywords) * 100) if jd_keywords else 100.0

    xyz_res = evaluate_xyz_formula(bullets)
    xyz_score = xyz_res["score"]

    llm_feedback = None
    llm_prompt = f"""
You are an expert Silicon Valley ATS and Technical Bar Raiser.
Evaluate this SWE / AI Infra Resume against the Job Description.

Job Title / JD:
{jd_text[:3000]}

Candidate Resume Text:
{PRIVATE.sub("", resume_text)[:5000]}

Return strict JSON:
{{
  "ats_match_percentage": <integer 0-100>,
  "seniority_fit": "<Junior|Mid|Senior|Staff>",
  "strong_alignment_points": ["point 1", "point 2"],
  "critical_missing_skills": ["missing 1", "missing 2"],
  "high_impact_recommendations": ["recommendation 1", "recommendation 2"]
}}
"""
    raw_llm = call_gemini(llm_prompt) or call_openai_compat(llm_prompt) or call_ollama(llm_prompt)
    if raw_llm:
        try:
            cleaned = raw_llm.strip()
            if cleaned.startswith("```"):
                cleaned = cleaned.split("\n", 1)[1].rsplit("```", 1)[0]
            llm_feedback = json.loads(cleaned)
        except Exception:
            pass

    if llm_feedback and "ats_match_percentage" in llm_feedback:
        llm_score = float(llm_feedback["ats_match_percentage"])
        composite_score = round((keyword_score * 0.35) + (xyz_score * 0.25) + (llm_score * 0.40), 1)
    else:
        composite_score = round((keyword_score * 0.60) + (xyz_score * 0.40), 1)

    return {
        "job_name": job_name,
        "composite_score": composite_score,
        "keyword_score": round(keyword_score, 1),
        "xyz_score": xyz_score,
        "matched_keywords": sorted(list(matched_keywords)),
        "missing_keywords": sorted(list(missing_keywords)),
        "xyz_details": xyz_res,
        "llm_feedback": llm_feedback,
    }


def audit_rendered_pdf(resumes_dir: Path) -> dict:
    """Runs deterministic PDF parseability roundtrip checks inspired by Resume-Matcher v1.4.0 ats_parse."""
    pdf_files = sorted((resumes_dir / "rendercv_output").glob("*.pdf")) + sorted(resumes_dir.glob("*.pdf"))
    if not pdf_files or not PdfReader:
        return {"available": False, "reason": "Compiled PDF or pypdf not found"}

    pdf_path = pdf_files[0]
    try:
        reader = PdfReader(str(pdf_path))
        pages_text = [p.extract_text() or "" for p in reader.pages]
        full_text = "\n".join(pages_text)
    except Exception as e:
        return {"available": False, "pdf_name": pdf_path.name, "reason": str(e)}

    visible_chars = sum(1 for ch in full_text if not ch.isspace())
    garbled = re.findall(r"\(cid:\d+\)|\ufffd|[\ue000-\uf8ff]", full_text)
    garbled_ratio = len(garbled) / max(1, visible_chars)
    email_ok = bool(re.search(r"[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)+", full_text))
    phone_match = re.search(r"(?:\+?\d[\d\s().-]{6,}\d)", full_text)
    phone_ok = bool(phone_match and len(re.sub(r"\D", "", phone_match.group(0))) >= 7)
    lower_text = full_text.lower()
    required_sections = ("summary", "experience", "projects", "skills", "education")
    missing_sections = [s for s in required_sections if s not in lower_text]

    return {
        "available": True,
        "pdf_name": pdf_path.name,
        "page_count": len(pages_text),
        "text_layer_ok": visible_chars >= 50,
        "visible_chars": visible_chars,
        "garbled_ok": garbled_ratio <= 0.005,
        "garbled_count": len(garbled),
        "email_extracted": email_ok,
        "phone_extracted": phone_ok,
        "missing_sections": missing_sections,
        "passed": (
            1 <= len(pages_text) <= 2
            and visible_chars >= 50
            and garbled_ratio <= 0.005
            and email_ok
            and phone_ok
            and not missing_sections
        ),
    }


def main():
    print("==================================================================")
    print("   ASCEND-RESUME-MATCHER: ATS AUDITOR & INTERVIEW DEFENSE        ")
    print("==================================================================")

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    resume_text, bullets, experiences = load_resume_text()
    if not resume_text:
        print("[Error] No resume found in /app/data/resumes. Place master_resume.yaml or a PDF there.")
        sys.exit(1)

    jobs = load_jobs()
    if not jobs:
        print("[Error] No target job descriptions found in /app/data/jobs.")
        sys.exit(1)

    print(f"[Info] Loaded resume with {len(bullets)} bullets and {len(resume_text)} characters.")
    print(f"[Info] Found {len(jobs)} target benchmark job descriptions.")

    total_score = 0.0
    reports = []

    for job_name, jd_text in jobs:
        print(f"\n---> Analyzing against: {job_name} ...")
        res = analyze_job_match(resume_text, bullets, job_name, jd_text)
        reports.append(res)
        total_score += res["composite_score"]

        status_symbol = "[PASS >= 85%]" if res["composite_score"] >= 85.0 else "[GAP DETECTED < 85%]"
        print(f"     Score: {res['composite_score']}% {status_symbol}")
        print(f"     Keyword Match: {res['keyword_score']}% | X-Y-Z Metric Density: {res['xyz_score']}%")
        if res["missing_keywords"]:
            print(f"     Missing key terms: {', '.join(res['missing_keywords'][:6])}")

    avg_score = round(total_score / len(jobs), 1)
    print("\n==================================================================")
    print(f"     OVERALL AVERAGE ATS COMPATIBILITY: {avg_score}%")
    if avg_score >= 85.0:
        print("     STATUS: VERIFIED >= 85% BENCHMARK ACHIEVED!")
    else:
        print("     STATUS: ACTION REQUIRED - REVIEW RECOMMENDATIONS IN AUDIT REPORT")
    print("==================================================================")

    report_path = OUTPUT_DIR / "ats_audit_report.md"
    with open(report_path, "w", encoding="utf-8") as f:
        f.write("# ATS Semantic Gap Analysis & Audit Report\n\n")
        f.write(f"**Overall ATS Compatibility Score:** `{avg_score}%`  \n")
        f.write("**Target Threshold:** `85.0%`  \n")
        f.write(f"**Status:** `{'PASSED' if avg_score >= 85 else 'NEEDS ITERATION'}`\n\n")
        f.write("---\n\n")

        for r in reports:
            f.write(f"## Target Job: {r['job_name']}\n")
            f.write(f"- **Composite Match:** `{r['composite_score']}%`\n")
            f.write(f"- **Keyword Coverage:** `{r['keyword_score']}%`\n")
            f.write(f"- **Google X-Y-Z Formula Strength:** `{r['xyz_score']}%` ({r['xyz_details']['passed_count']}/{r['xyz_details']['total']} bullets compliant)\n\n")

            f.write("### Matched High-Signal Keywords\n")
            f.write(f"`{', '.join(r['matched_keywords']) if r['matched_keywords'] else 'None'}`\n\n")

            f.write("### Missing High-Signal Keywords\n")
            f.write(f"`{', '.join(r['missing_keywords']) if r['missing_keywords'] else 'None'}`\n\n")

            if r["llm_feedback"]:
                fb = r["llm_feedback"]
                f.write("### LLM Seniority & Gap Insights\n")
                f.write(f"- **Seniority Fit Assessment:** {fb.get('seniority_fit', 'N/A')}\n")
                if "strong_alignment_points" in fb:
                    f.write("- **Strong Points:**\n")
                    for p in fb["strong_alignment_points"]:
                        f.write(f"  - {p}\n")
                if "high_impact_recommendations" in fb:
                    f.write("- **Actionable YAML Improvements:**\n")
                    for rec in fb["high_impact_recommendations"]:
                        f.write(f"  - {rec}\n")

        f.write("## Upstream AI-Phrase & Writing Rubric Audit (srbhr/Resume-Matcher v1.4.0)\n")
        f.write("Scans all resume bullets against the `AI_PHRASE_BLACKLIST` and Short-Circuit writing rubric to preserve human-grade, grounded engineering phrasing:\n\n")
        total_buzzwords = 0
        rubric_flags = 0
        for b in bullets:
            flagged = audit_bullet_for_ai_phrases(b)
            rubric_issues = audit_bullet_writing_rubric(b)
            if flagged:
                total_buzzwords += len(flagged)
                f.write(f"- **Buzzword Bullet:** `{b[:85]}...`\n")
                for item in flagged:
                    f.write(f"  - Flagged: *\"{item['detected_phrase']}\"* -> Suggestion: *\"{item['suggested_replacement']}\"*\n")
            if rubric_issues:
                rubric_flags += 1
                f.write(f"- **Rubric Advisory:** `{b[:85]}...` -> `{', '.join(rubric_issues)}`\n")
        if total_buzzwords == 0 and rubric_flags == 0:
            f.write("**100% Clean!** Zero blacklisted AI buzzwords and zero writing-rubric flags detected across all experience and project bullets.\n")

        pdf_audit = audit_rendered_pdf(RESUMES_DIR)
        f.write("\n## Rendered PDF ATS Parseability Roundtrip (`ats_parse` v1.4.0)\n")
        if pdf_audit.get("available"):
            f.write(f"- **File:** `{pdf_audit['pdf_name']}` (`{pdf_audit['page_count']}` pages, `{pdf_audit['visible_chars']}` extracted chars)\n")
            f.write(f"- **Text Layer & Glyph Integrity:** `{'PASS' if pdf_audit['text_layer_ok'] and pdf_audit['garbled_ok'] else 'WARN'}` (`{pdf_audit['garbled_count']}` garbled glyphs)\n")
            f.write(f"- **Contact Extraction (Email / Phone):** `{'PASS' if pdf_audit['email_extracted'] and pdf_audit['phone_extracted'] else 'WARN'}`\n")
            f.write(f"- **Section Headings Check:** `{'PASS' if not pdf_audit['missing_sections'] else 'Missing: ' + ', '.join(pdf_audit['missing_sections'])}`\n")
        else:
            f.write(f"- *Skipped:* {pdf_audit.get('reason')}\n")
        f.write("\n---\n\n")

    print(f"\n[Success] Full ATS audit report saved to: {report_path}")

    prep_path = OUTPUT_DIR / "interview_defense_prep.md"
    with open(prep_path, "w", encoding="utf-8") as pf:
        pf.write("# Tier-1 Technical Interview Defense & Architecture Cheat-Sheet\n\n")
        pf.write("Deep-dive STAR narratives and system design defense answers tailored to candidate production wins.\n\n")
        pf.write("---\n\n")
        pf.write("## 1. Candidate Core Architectural Stories (STAR Narratives)\n\n")

        if experiences:
            for idx, exp in enumerate(experiences[:3], 1):
                c_name = exp.get("company", f"Engineering Role {idx}")
                c_pos = exp.get("position", "Senior Engineer")
                hl = exp.get("highlights", [])
                hl_summary = hl[0] if hl else "Engineered distributed systems, cloud infrastructure, and production services."
                pf.write(f"### Story {chr(64+idx)}: {c_pos} ({c_name})\n")
                pf.write(f"- **Key Accomplishment:** {hl_summary}\n")
                pf.write("- **Defense Q: What failure modes and security boundaries did you design for?**\n")
                pf.write("  - *Defense Answer:* Covered network partitions, idempotency keys, RBAC/TTL credential scoping, connection pool saturation, and automated pre-flight/CI verification.\n\n")

        pf.write("---\n\n")
        pf.write("## 2. Target Job Technical Defense Questions\n\n")
        for r in reports:
            pf.write(f"### Track: {r['job_name']}\n")
            pf.write("1. **Agentic / Infra Guardrails:** How do you isolate untrusted agent tool execution and enforce scoped, time-bound credentials and merge gates?\n")
            pf.write("2. **Scale & Consistency:** How do you handle zero-downtime schema/database migrations and multi-region failover with strict idempotency?\n")
            pf.write("3. **Observability & FinOps:** How do you instrument p99 latency, token spend, and Kubernetes/cloud compute efficiency across tenants?\n\n")

    print(f"[Success] Interview Defense guide saved to: {prep_path}")


if __name__ == "__main__":
    main()
