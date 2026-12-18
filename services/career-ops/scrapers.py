import json
import os
import re
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import requests
from bs4 import BeautifulSoup
from posting_guard import CLOSED_POSTING_SIGNALS, sanitize_posting_text

ENGINEERING_PREFILTER_KEYWORDS = (
    "engineer",
    "architect",
    "developer",
    "sre",
    "mts",
    "member of technical staff",
    "platform",
    "infrastructure",
    "agent",
    "ai ",
    " ai",
    "ml ",
    "backend",
    "distributed",
    "systems",
    "finops",
    "devops",
    "cloud",
    "full stack",
    "full-stack",
)

NON_ENG_TITLE_EXCLUDES = (
    "recruiter",
    "recruiting",
    "account executive",
    "sales",
    "marketing",
    "legal",
    "counsel",
    "people partner",
    "hr ",
    "human resources",
    "finance",
    "accounting",
    "intern",
    "internship",
    "designer",
    "customer success",
    "business development",
    "presales",
    "solutions engineer",
    "field engineer",
    "sales engineer",
    "support engineer",
    "solutions architect",
    "engineering manager",
    "director of",
)


def extract_salary_range(text: str) -> tuple[float, float, str, str]:
    """Extracts min/max compensation in USD or INR LPA from text.

    Returns: (min_val, max_val, raw_str, currency) where INR LPA is stored in LPA units when currency=='INR_LPA'.
    """
    if not text:
        return 0.0, 0.0, "", "USD"

    usd_pattern = re.compile(
        r"\$\s*(\d+[\d,]*)\s*(k|K)?\s*(?:-|–|—|to)\s*\$?\s*(\d+[\d,]*)\s*(k|K)?",
        re.IGNORECASE,
    )
    m = usd_pattern.search(text)
    if m:
        has_k = bool(m.group(2) or m.group(4))
        v1 = float(m.group(1).replace(",", ""))
        v2 = float(m.group(3).replace(",", ""))
        if has_k or (v1 < 1000 and v2 < 1000):
            if v1 < 1000:
                v1 *= 1000
            if v2 < 1000:
                v2 *= 1000
        lo, hi = min(v1, v2), max(v1, v2)
        if lo >= 50000:
            return lo, hi, m.group(0).strip(), "USD"

    inr_pattern = re.compile(
        r"(?:₹|INR|Rs\.?)\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:-|–|—|to)\s*(?:₹|INR|Rs\.?)?\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*(LPA|lakhs?)?",
        re.IGNORECASE,
    )
    im = inr_pattern.search(text)
    if im:
        v1 = float(im.group(1).replace(",", ""))
        v2 = float(im.group(2).replace(",", ""))
        unit = (im.group(3) or "").lower()
        if unit:
            return min(v1, v2), max(v1, v2), im.group(0).strip(), "INR_LPA"
        if min(v1, v2) >= 1000000:
            return round(min(v1, v2) / 100000, 1), round(max(v1, v2) / 100000, 1), im.group(0).strip(), "INR_LPA"

    inr_single = re.search(r"₹\s*(\d[\d,]{5,})", text)
    if inr_single:
        val = float(inr_single.group(1).replace(",", ""))
        if val >= 1000000:
            lpa = round(val / 100000, 1)
            return lpa, lpa, inr_single.group(0).strip(), "INR_LPA"

    return 0.0, 0.0, "", "USD"


def _is_relevant_eng_title(title: str) -> bool:
    t = (title or "").lower()
    if any(ex in t for ex in NON_ENG_TITLE_EXCLUDES):
        return False
    return any(kw in t for kw in ENGINEERING_PREFILTER_KEYWORDS)


class JobScraperAggregator:
    def __init__(self, config: dict):
        self.config = config
        self.headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        }

    def fetch_greenhouse_jobs(self, company_token: str) -> list[dict]:
        url = f"https://boards-api.greenhouse.io/v1/boards/{company_token}/jobs?content=true"
        jobs = []
        try:
            res = requests.get(url, headers=self.headers, timeout=10)
            if res.status_code != 200:
                return jobs
            data = res.json()
            for item in data.get("jobs", []):
                title = item.get("title", "")
                if not _is_relevant_eng_title(title):
                    continue
                content = item.get("content", "")
                soup = BeautifulSoup(content, "html.parser")
                text_content, _ = sanitize_posting_text(soup.get_text(" ", strip=True))
                s_min, s_max, s_raw, currency = extract_salary_range(text_content)
                loc = (item.get("location") or {}).get("name", "Remote")
                jobs.append(
                    {
                        "company": company_token.capitalize(),
                        "title": title,
                        "location": loc,
                        "url": item.get("absolute_url", ""),
                        "description": text_content[:2500],
                        "salary_min": s_min,
                        "salary_max": s_max,
                        "salary_raw": s_raw,
                        "currency": currency,
                        "source": "Greenhouse",
                        "is_tier1": True,
                        "ats_board": company_token,
                        "ats_job_id": str(item.get("id", "")),
                    }
                )
        except Exception as e:
            print(f"[Scraper] Greenhouse warning ({company_token}): {e}")
        return jobs

    def fetch_ashby_jobs(self, company_token: str) -> list[dict]:
        url = f"https://api.ashbyhq.com/posting-api/job-board/{company_token}?includeCompensation=true"
        jobs = []
        try:
            res = requests.get(url, headers=self.headers, timeout=10)
            if res.status_code != 200:
                return jobs
            data = res.json()
            for item in data.get("jobs", []):
                title = item.get("title", "")
                if not _is_relevant_eng_title(title):
                    continue
                desc_plain = item.get("descriptionPlain") or ""
                if not desc_plain and item.get("descriptionHtml"):
                    desc_plain = BeautifulSoup(
                        item.get("descriptionHtml", ""), "html.parser"
                    ).get_text(" ", strip=True)
                desc_plain, _ = sanitize_posting_text(desc_plain)

                s_min = 0.0
                s_max = 0.0
                s_raw = ""
                currency = "USD"
                comp = item.get("compensation")
                if isinstance(comp, dict):
                    for sc in comp.get("summaryComponents") or []:
                        if isinstance(sc, dict) and sc.get("compensationType") == "Salary":
                            if sc.get("minValue") or sc.get("maxValue"):
                                s_min = float(sc.get("minValue") or 0)
                                s_max = float(sc.get("maxValue") or s_min)
                                cur = (sc.get("currencyCode") or "USD").upper()
                                if cur == "INR":
                                    if s_max >= 100000:
                                        s_min = round(s_min / 100000, 1)
                                        s_max = round(s_max / 100000, 1)
                                    currency = "INR_LPA"
                                    s_raw = f"₹{s_min:.1f}L - ₹{s_max:.1f}L"
                                elif cur == "USD":
                                    currency = "USD"
                                    s_raw = f"${int(s_min):,} - ${int(s_max):,}"
                                else:
                                    currency = cur
                                    s_raw = f"{cur} {int(s_min):,} - {int(s_max):,}"
                                break
                    if not s_raw:
                        summary_str = comp.get("scrapeableCompensationSalarySummary") or comp.get("compensationTierSummary")
                        if isinstance(summary_str, str) and summary_str.strip():
                            ex_min, ex_max, ex_raw, ex_cur = extract_salary_range(summary_str)
                            if ex_min or ex_max:
                                s_min, s_max, s_raw, currency = ex_min, ex_max, ex_raw, ex_cur
                            else:
                                s_raw = summary_str.strip()[:80]
                if not s_raw:
                    s_min, s_max, s_raw, currency = extract_salary_range(desc_plain)

                loc = item.get("location") or "Remote"
                if item.get("isRemote") and "remote" not in loc.lower():
                    loc = f"{loc} (Remote)"

                jobs.append(
                    {
                        "company": company_token.replace("-", " ").title(),
                        "title": title,
                        "location": loc,
                        "url": item.get("jobUrl", ""),
                        "description": desc_plain[:2500],
                        "salary_min": s_min,
                        "salary_max": s_max,
                        "salary_raw": s_raw,
                        "currency": currency,
                        "source": "Ashby",
                        "is_remote": bool(item.get("isRemote")),
                        "is_tier1": True,
                        "ats_board": company_token,
                        "ats_job_id": str(item.get("id", "")),
                    }
                )
        except Exception as e:
            print(f"[Scraper] Ashby warning ({company_token}): {e}")
        return jobs

    def fetch_lever_jobs(self, company_slug: str) -> list[dict]:
        """Fetches jobs from public Lever API: api.lever.co/v0/postings/<company>?mode=json"""
        url = f"https://api.lever.co/v0/postings/{company_slug}?mode=json"
        jobs = []
        try:
            res = requests.get(url, headers=self.headers, timeout=10)
            if res.status_code != 200:
                return jobs
            data = res.json()
            if not isinstance(data, list):
                return jobs
            for item in data:
                title = item.get("text", "")
                if not _is_relevant_eng_title(title):
                    continue
                desc, _ = sanitize_posting_text(item.get("descriptionPlain", ""))
                s_min, s_max, s_raw, currency = extract_salary_range(desc)
                loc = (item.get("categories") or {}).get("location", "Remote")
                workplace = (item.get("workplaceType") or "").lower()
                if workplace == "remote" and "remote" not in loc.lower():
                    loc = f"{loc} (Remote)"
                jobs.append(
                    {
                        "company": company_slug.capitalize(),
                        "title": title,
                        "location": loc,
                        "url": item.get("hostedUrl", ""),
                        "description": desc[:2500],
                        "salary_min": s_min,
                        "salary_max": s_max,
                        "salary_raw": s_raw,
                        "currency": currency,
                        "source": "Lever",
                        "is_remote": workplace == "remote",
                        "is_tier1": True,
                        "ats_board": company_slug,
                        "ats_job_id": str(item.get("id", "")),
                    }
                )
        except Exception as e:
            print(f"[Scraper] Lever warning ({company_slug}): {e}")
        return jobs

    def load_external_discovered_jobs(self) -> list[dict]:
        """Loads optional verified live jobs discovered by external tools (e.g. agent-reach Exa)."""
        data_dir = Path(os.getenv("DATA_DIR", "/app/data"))
        candidates = [
            data_dir / "discovered_jobs.json",
            Path(__file__).parent / "discovered_jobs.json",
        ]
        loaded = []
        for p in candidates:
            if p.exists():
                try:
                    raw = json.loads(p.read_text(encoding="utf-8"))
                    if isinstance(raw, list):
                        loaded.extend(raw)
                        print(f"[Scraper] Loaded {len(raw)} verified jobs from {p.name}")
                except Exception as e:
                    print(f"[Scraper] Failed loading {p}: {e}")
        return loaded

    def collect_all_jobs(self) -> list[dict]:
        all_jobs = []
        boards = self.config.get("high_signal_boards", {})
        tasks = []

        with ThreadPoolExecutor(max_workers=8) as pool:
            for board in boards.get("greenhouse", []):
                tasks.append(pool.submit(self.fetch_greenhouse_jobs, board))
            for board in boards.get("ashby", []):
                tasks.append(pool.submit(self.fetch_ashby_jobs, board))
            for board in boards.get("lever", []):
                tasks.append(pool.submit(self.fetch_lever_jobs, board))

            for fut in as_completed(tasks):
                try:
                    all_jobs.extend(fut.result())
                except Exception as e:
                    print(f"[Scraper] Worker error: {e}")

        all_jobs.extend(self.load_external_discovered_jobs())

        # Deduplicate by normalized URL and collapse identical role titles at the same company
        deduped = []
        seen_urls = set()
        by_role: dict[tuple[str, str], dict] = {}
        for j in all_jobs:
            url_key = (j.get("url") or "").strip().lower()
            if url_key and url_key in seen_urls:
                continue
            if url_key:
                seen_urls.add(url_key)

            comp_norm = (j.get("company") or "").strip().lower()
            title_norm = re.sub(r"\s+", " ", (j.get("title") or "").strip().lower())
            role_key = (comp_norm, title_norm)
            if role_key in by_role:
                prev = by_role[role_key]
                prev["_dup_count"] = prev.get("_dup_count", 1) + 1
                loc_new = (j.get("location") or "").strip()
                loc_prev = (prev.get("location") or "").strip()
                if loc_new and loc_new.lower() not in loc_prev.lower() and len(loc_prev) < 60:
                    prev["location"] = f"{loc_prev} / {loc_new}"
                if (j.get("salary_max") or 0) > (prev.get("salary_max") or 0):
                    prev["salary_min"] = j.get("salary_min") or 0
                    prev["salary_max"] = j.get("salary_max") or 0
                    prev["salary_raw"] = j.get("salary_raw") or ""
                    prev["currency"] = j.get("currency", prev.get("currency", "USD"))
                continue
            j["_dup_count"] = 1
            by_role[role_key] = j
            deduped.append(j)

        print(f"[Pipeline] Total ingested unique engineering jobs: {len(deduped)}")
        return deduped

    def check_url_liveness(self, url: str) -> bool:
        """Fast lightweight liveness gate (santifer/career-ops v1.41.0 concept).

        Returns False only when clearly 404/410 or containing explicit closed-job text.
        """
        if not url or not url.startswith(("http://", "https://")):
            return False
        try:
            res = requests.get(url, headers=self.headers, timeout=6, allow_redirects=True)
            if res.status_code in (404, 410):
                return False
            if res.status_code == 200:
                snippet = res.text[:8000].lower()
                if any(sig in snippet for sig in CLOSED_POSTING_SIGNALS):
                    return False
        except Exception:
            return True
        return True


def generate_hiring_team_search_urls(company: str, role_title: str) -> dict:
    """Generates targeted search URLs to locate engineering managers and technical recruiters."""
    clean_company = company.strip()
    em_query = f'site:linkedin.com/in/ "{clean_company}" ("Engineering Manager" OR "Director of Engineering" OR "Head of Engineering")'
    recruiter_query = f'site:linkedin.com/in/ "{clean_company}" ("Technical Recruiter" OR "Engineering Recruiter" OR "Talent Partner")'
    founder_query = f'site:linkedin.com/in/ "{clean_company}" ("Founder" OR "CTO" OR "VP Engineering")'

    return {
        "linkedin_engineering_manager_search": f"https://www.google.com/search?q={urllib.parse.quote(em_query)}",
        "linkedin_recruiter_search": f"https://www.google.com/search?q={urllib.parse.quote(recruiter_query)}",
        "linkedin_founder_search": f"https://www.google.com/search?q={urllib.parse.quote(founder_query)}",
    }
