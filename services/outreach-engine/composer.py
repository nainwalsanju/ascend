import os
import json
import requests

import candidate_info

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "").strip() or "gemini-flash-latest"

def call_gemini_json(prompt: str) -> dict:
    """Calls Gemini API with JSON output mode."""
    if not GEMINI_API_KEY:
        return {}
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.3, "responseMimeType": "application/json"}
    }
    try:
        res = requests.post(url, headers={"x-goog-api-key": GEMINI_API_KEY}, json=payload, timeout=35)
        if res.status_code == 200:
            raw = res.json()["candidates"][0]["content"]["parts"][0]["text"]
            return json.loads(raw)
        else:
            print(f"[Composer Warning] Status {res.status_code}: {res.text}")
    except Exception as e:
        print(f"[Composer Error]: {e}")
    return {}

class OutreachComposer:
    def __init__(self, candidate_profile: dict = None):
        if candidate_profile:
            self.candidate = candidate_profile
        else:
            self.candidate = self._load_profile_from_resume_or_env()

    def _load_profile_from_resume_or_env(self) -> dict:
        me = candidate_info.load()
        return {**me, "portfolio": me["website"], "top_achievements": [win for _, win in me["wins"][:4]]}

    def compose_outreach_bundle(self, job: dict, contact: dict) -> dict:
        """
        Generates a 3-paragraph executive cold email and a 300-char LinkedIn connection note.
        """
        prompt = f"""
You are an elite Silicon Valley executive talent agent and copywriter drafting outreach for the software engineer below. Use only the facts given; never invent employers, numbers or results.

Candidate:
- Name: {self.candidate['name']} ({self.candidate['title']})
- Portfolio: {self.candidate['portfolio']}
- GitHub: {self.candidate['github']}
- Top Wins: {json.dumps(self.candidate['top_achievements'])}

Target Company & Role:
- Company: {job.get('company')}
- Role: {job.get('title')}
- Tech Stack / Keywords: {job.get('matched_keywords', '')}
- Job Snippet: {job.get('description', '')[:500]}

Contact:
- Name: {contact.get('name', 'Hiring Team')}
- Title: {contact.get('title', 'Engineering Leadership')}

Instructions:
1. "cold_email_subject": Catchy, non-spammy, highly specific subject line (e.g., "[Role] @ [Company]: [Candidate Name]").
2. "cold_email_body": Exactly 3 punchy paragraphs:
   - Paragraph 1: Direct hook acknowledging the company's engineering domain or scale.
   - Paragraph 2: Exactly 2 highly relevant bullet points showing quantifiable technical overlap from the candidate's background.
   - Paragraph 3: Friction-free call to action (brief 10-minute sync or link to portfolio).
3. "linkedin_connection_note": Maximum 280 characters. Polite, technical, high-signal connection request note.
4. "followup_email_body": A polite 2-sentence follow-up for 3 days later.

Output strictly valid JSON with keys:
"cold_email_subject", "cold_email_body", "linkedin_connection_note", "followup_email_body"
"""
        result = call_gemini_json(prompt)
        if not result or not result.get("cold_email_subject"):
            company = job.get("company", "your team")
            title = job.get("title", "Senior Engineer")
            raw_name = (contact.get("name") or "").strip()
            if not raw_name or raw_name.lower().startswith(("head of", "hiring", "vp ")):
                greeting = f"Hi {company} Engineering Team"
                note_target = f"{company} Engineering Team"
            else:
                first = raw_name.split()[0]
                greeting = f"Hi {first}"
                note_target = first

            highlights = "\n".join(f"• {a}" for a in self.candidate["top_achievements"][:2])
            links = " and ".join(x for x in (self.candidate["portfolio"], self.candidate["github"]) if x)
            contact_line = " | ".join(x for x in (self.candidate["email"], self.candidate["linkedin"]) if x)
            result = {
                "cold_email_subject": f"{title} @ {company}: {self.candidate['name']}",
                "cold_email_body": (
                    f"{greeting},\n\n"
                    f"I saw {company} is hiring for {title} and wanted to share my profile directly.\n\n"
                    + (f"Relevant highlights from my recent work:\n{highlights}\n\n" if highlights else "")
                    + (f"You can see my work at {links}.\n\n" if links else "")
                    + "Would you be open to a brief 15-minute conversation this week?\n\n"
                    f"Best regards,\n{self.candidate['name']}\n{contact_line}"
                ),
                "linkedin_connection_note": candidate_info.connection_note(note_target, company, title),
                "followup_email_body": (
                    f"{greeting}, following up on my note regarding the {title} role at {company}. Happy to share details of relevant work if helpful."
                ),
            }
        return result
