import os
import re
import sys
import yaml
from pathlib import Path
from scrapers import JobScraperAggregator
from evaluator import EngineeringFitEvaluator
from tracker import CareerTracker

DATA_DIR = Path(os.getenv("DATA_DIR", "/app/data"))
CONFIG_FILE = Path(__file__).parent / "config.yaml"

BOARD_LINK = {
    "greenhouse": re.compile(r"greenhouse\.io/(?:embed/job_board\?for=)?([\w-]+)", re.I),
    "ashby": re.compile(r"ashbyhq\.com/([\w.-]+)", re.I),
    "lever": re.compile(r"lever\.co/([\w.-]+)", re.I),
}


def add_boards(config: dict, links: str) -> int:
    """Adds the careers pages you listed in Settings (e.g. https://jobs.lever.co/acme) to the boards to scan."""
    added = 0
    boards = config.setdefault("high_signal_boards", {})
    for link in re.split(r"[\s,]+", links or ""):
        for ats, pattern in BOARD_LINK.items():
            m = pattern.search(link)
            if m and m.group(1) not in boards.setdefault(ats, []):
                boards[ats].append(m.group(1))
                added += 1
    return added


def main():
    print("==================================================================")
    print("        ASCEND-OPS: HIGH-COMPENSATION OPPORTUNITY RADAR          ")
    print("==================================================================")
    
    with open(CONFIG_FILE, "r", encoding="utf-8") as f:
        config = yaml.safe_load(f)
    add_boards(config, os.getenv("EXTRA_BOARDS", ""))

    db_path = DATA_DIR / "career_tracker.db"
    tracker = CareerTracker(db_path)
    evaluator = EngineeringFitEvaluator()
    aggregator = JobScraperAggregator(config)
    
    print("[Pipeline] Ingesting jobs from Greenhouse, Ashby, and high-comp feeds...")
    jobs = aggregator.collect_all_jobs()
    
    evaluated_items = []
    top_tier_count = 0
    
    for j in jobs:
        evaluation = evaluator.evaluate_fit(j)
        score = evaluation["final_score"]
        
        # We store all opportunities scoring >= 2.5 in persistent DB
        if score >= 2.5:
            evaluated_items.append((j, evaluation))
            if score >= 4.0:
                top_tier_count += 1

    # Liveness gate (santifer/career-ops v1.41.0 --liveness-gate): verify top 25 prioritized links are still open
    from concurrent.futures import ThreadPoolExecutor

    evaluated_items.sort(key=lambda pair: (pair[1]["final_score"], pair[0].get("salary_max") or 0), reverse=True)
    liveness_targets = [
        pair for pair in evaluated_items
        if (pair[1]["final_score"] >= 4.5 or pair[0].get("source") == "Agent-Reach / Exa")
    ][:25]
    dead_urls = set()
    if liveness_targets:
        with ThreadPoolExecutor(max_workers=8) as pool:
            futs = {pool.submit(aggregator.check_url_liveness, p[0].get("url", "")): p[0].get("url", "") for p in liveness_targets}
            for fut, url in futs.items():
                try:
                    if not fut.result():
                        dead_urls.add(url)
                except Exception:
                    pass
    if dead_urls:
        print(f"[Liveness Gate] Filtered {len(dead_urls)} closed/expired top postings.")
        evaluated_items = [p for p in evaluated_items if p[0].get("url", "") not in dead_urls]
        top_tier_count = sum(1 for _, ev in evaluated_items if ev["final_score"] >= 4.0)

    tracker.save_all_evaluated(evaluated_items)
    saved_count = len(evaluated_items)
                
    report_file = DATA_DIR / "reports" / "top_opportunities.md"
    tracker.export_report(report_file)
    
    print("\n==================================================================")
    print(f"     SCAN COMPLETE!")
    print(f"     - Evaluated & Saved: {saved_count} vetted engineering jobs")
    print(f"     - High-Alignment Top Tier (Score >= 4.0): {top_tier_count} roles")
    print(f"     - Persistent SQLite Database: {db_path}")
    print(f"     - Formatted Opportunities Report: {report_file}")
    print("==================================================================")
    
    # Print Top 5 to standard output
    top_5 = tracker.get_top_jobs(min_score=4.0, limit=5)
    if top_5:
        print("\nTOP PRIORITY ENGINEERING ROLES ($170k - $370k+):")
        for idx, role in enumerate(top_5, 1):
            sal = role['salary_raw'] or f"${int(role['salary_min']):,} - ${int(role['salary_max']):,}"
            print(f" [{idx}] {role['company']} - {role['title']}")
            print(f"     Score: {role['final_score']} | Comp: {sal} | Loc: {role['location']}")
            print(f"     Apply: {role['url']}\n")

if __name__ == "__main__":
    main()
