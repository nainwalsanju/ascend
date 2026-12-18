from funding import get_company_funding_info


class EngineeringFitEvaluator:
    """
    1 to 5 Engineering Fit Scoring Rubric tailored for:
      - Global Remote ($100k+ USD/yr) & India Remote/Hybrid high-comp roles
      - AI Infrastructure, Agentic Systems, Platform/FinOps & Distributed Backend
    """

    TIER_1_COMPANIES = {
        "stripe", "databricks", "openai", "anthropic", "figma", "vercel",
        "ramp", "scaleai", "scale ai", "replit", "linear", "coinbase", "airbnb",
        "netflix", "apple", "google", "meta", "uber", "snowflake", "together",
        "togetherai", "nvidia", "cloudflare", "gitlab", "grafana", "grafanalabs",
        "temporal", "langchain", "modal", "e2b", "browserbase", "kenn",
        "tessera", "code metal", "polygon", "bill", "rubrik", "harness", "postman",
        "level ai", "levelai", "supabase", "zapier", "railway", "kong",
        "composio", "baseten", "fireworks", "anyscale", "perplexity", "cohere",
        "zscaler", "twilio", "purestorage", "singlestore", "yugabyte",
    }

    CORE_TECH_KEYWORDS = {
        "python", "java", "spring boot", "typescript", "node.js", "go", "golang",
        "rust", "distributed systems", "microservices", "kafka", "redis",
        "postgresql", "mysql", "aurora", "airflow", "kubernetes", "k8s",
        "docker", "aws", "gcp", "terraform", "ci/cd", "github actions",
        "grpc", "rest", "latency", "throughput", "concurrency", "idempotency",
        "finops", "observability", "opentelemetry", "prometheus", "grafana",
        "ai", "llm", "agent", "agentic", "rag", "mcp", "eval", "sandbox",
        "inference", "vllm", "gpu", "iam", "rbac",
    }

    AI_AND_INFRA_SIGNALS = {
        "ai", "agent", "agentic", "llm", "infra", "infrastructure", "platform",
        "distributed", "backend", "staff", "principal", "finops", "kubernetes",
        "sandbox", "inference", "mcp", "eval", "sdlc", "triage",
    }

    SWE_TITLE_KEYWORDS = {
        "engineer", "developer", "architect", "swe", "sre",
        "member of technical staff", "mts",
    }

    NON_SWE_EXCLUSIONS = {
        "designer", "account executive", "recruiter", "recruiting", "sales",
        "marketing", "legal", "counsel", "communications", "people partner",
        "product manager", "customer success", "business development",
        "data analyst", "financial analyst", "partner development",
        "sales manager", "presales", "intern", "internship", "accounting",
        "controller", "office manager", "executive assistant",
        "solutions engineer", "field engineer", "sales engineer",
        "support engineer", "solutions architect", "engineering manager",
        "director of",
    }

    INDIA_LOCATIONS = {
        "india", "bengaluru", "bangalore", "gurugram", "gurgaon", "noida",
        "delhi", "ncr", "hyderabad", "pune", "mumbai", "chennai", "dehradun",
    }

    def evaluate_fit(self, job: dict) -> dict:
        title = (job.get("title") or "").lower()
        company = (job.get("company") or "").lower()
        location = (job.get("location") or "").lower()
        desc = (job.get("description") or "").lower()
        salary_min = job.get("salary_min") or 0
        salary_max = job.get("salary_max") or 0
        currency = job.get("currency", "USD")

        funding_info = get_company_funding_info(company)

        is_swe = any(k in title for k in self.SWE_TITLE_KEYWORDS)
        is_excluded = any(ex in title for ex in self.NON_SWE_EXCLUSIONS)
        if not is_swe or is_excluded:
            return {
                "final_score": 1.0,
                "rating_label": "Filtered Out (Non-SWE Role)",
                "comp_score": 1,
                "tech_score": 1,
                "is_tier1": False,
                "matched_keywords": [],
                "funding": funding_info,
            }

        is_tier1 = (
            any(t in company for t in self.TIER_1_COMPANIES)
            or bool(funding_info)
            or bool(job.get("is_tier1"))
        )

        is_india = any(loc in location for loc in self.INDIA_LOCATIONS)
        is_remote = (
            "remote" in location
            or "anywhere" in location
            or "global" in location
            or bool(job.get("is_remote"))
        )
        is_us = any(
            loc in location
            for loc in ["united states", "us", "usa", "san francisco", "new york", "seattle", "austin", "boston"]
        )

        # Compensation scoring ($100k+ USD target or high India market)
        effective_salary = salary_max if salary_max else salary_min
        if currency == "INR_LPA" and effective_salary > 0:
            if effective_salary >= 60:
                comp_score = 5
            elif effective_salary >= 40:
                comp_score = 4
            elif effective_salary >= 25:
                comp_score = 3
            else:
                comp_score = 2
        elif currency == "USD" and effective_salary > 0:
            if effective_salary >= 180000:
                comp_score = 5
            elif effective_salary >= 140000:
                comp_score = 4
            elif effective_salary >= 100000:
                comp_score = 3
            else:
                comp_score = 1
        elif effective_salary > 0 and currency in {"CAD", "GBP", "EUR", "AUD", "SGD"}:
            comp_score = 4 if effective_salary >= 130000 else 3
        else:
            # Undisclosed or non-USD/INR local currencies (e.g. KRW/CZK)
            comp_score = 4 if (is_tier1 or is_india or is_remote) else 2

        # Tech & AI Infra alignment
        combined_text = f"{title} {desc}"
        matched_tech = [k for k in self.CORE_TECH_KEYWORDS if k in combined_text]
        title_signal_hits = sum(1 for k in self.AI_AND_INFRA_SIGNALS if k in title)
        has_seniority = any(s in title for s in ["senior", "staff", "principal", "lead", "founding", "mts", "member of technical staff"])

        if len(matched_tech) >= 8 or (title_signal_hits >= 2 and len(matched_tech) >= 4):
            tech_score = 5
        elif len(matched_tech) >= 5 or title_signal_hits >= 1:
            tech_score = 4
        elif len(matched_tech) >= 3:
            tech_score = 3
        else:
            tech_score = 2

        if not has_seniority and any(j in title for j in ["junior", "entry", "new grad", "associate"]):
            tech_score = max(1, tech_score - 2)

        # Location eligibility: India (Remote/Hybrid) and Global/Anywhere Remote rank highest; region-restricted remote ranks lower
        us_or_region_restricted = any(
            u in location
            for u in [
                "united states", "us -", "us,", "u.s.", "remote - us", "remote in the u.s",
                "san francisco", "new york", "seattle", "austin", "boston", "foster city",
                "dallas", "los angeles", "washington, dc", "canada", "toronto", "remote - eu",
                "united kingdom", "london", "poland", "singapore", "ireland", "germany",
                "berlin", "paris", "france", "korea", "seoul", "japan", "tokyo", "australia",
                "spain", "netherlands", "brazil", "mexico",
            ]
        ) and not is_india and "global" not in location and "anywhere" not in location
        if is_india or (is_remote and not us_or_region_restricted and "us only" not in combined_text and "united states only" not in combined_text):
            loc_score = 5
        elif is_remote:
            loc_score = 3
        elif is_us:
            loc_score = 2
        else:
            loc_score = 2

        weighted_score = (
            (comp_score * 0.30)
            + (tech_score * 0.40)
            + ((5 if is_tier1 else 3) * 0.15)
            + (loc_score * 0.15)
        )
        final_rating = round(weighted_score, 1)

        if final_rating >= 4.5:
            label = "Tier-1 AI / Infra Match (Score 5)"
        elif final_rating >= 3.8:
            label = "High-Growth Target Role (Score 4)"
        elif final_rating >= 3.0:
            label = "Solid Market Role (Score 3)"
        elif final_rating >= 2.0:
            label = "Low Signal / Marginal Fit (Score 2)"
        else:
            label = "Filtered Out (Score 1)"

        return {
            "final_score": final_rating,
            "rating_label": label,
            "comp_score": comp_score,
            "tech_score": tech_score,
            "is_tier1": is_tier1,
            "matched_keywords": sorted(matched_tech),
            "funding": funding_info,
        }
