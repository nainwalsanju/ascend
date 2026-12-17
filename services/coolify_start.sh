#!/bin/sh
set -e

mkdir -p /app/data/reports /app/resume/reports /app/resume/rendercv_output /app/jobs

# Seed persistent mounts on first boot if empty
if [ ! -f "/app/resume/master_resume.yaml" ] && [ -f "/app/seed_resume/master_resume.yaml" ]; then
    cp -r /app/seed_resume/* /app/resume/ 2>/dev/null || true
fi
if [ -z "$(ls -A /app/jobs 2>/dev/null)" ]; then
    cp -r /app/seed_jobs/* /app/jobs/ 2>/dev/null || true
fi

run_cycle() {
    echo "[Ascend Worker] Running career-ops -> resume-matcher -> outreach-engine..."
    (cd /app/career-ops && DATA_DIR=/app/data python pipeline.py) || echo "[Warn] career-ops step failed"
    (cd /app/resume-matcher && RESUMES_DIR=/app/resume JOBS_DIR=/app/jobs OUTPUT_DIR=/app/resume/reports python matcher.py) || echo "[Warn] resume-matcher step failed"
    (cd /app/outreach-engine && DB_PATH=/app/data/career_tracker.db REPORTS_DIR=/app/data/reports RESUMES_DIR=/app/resume python pipeline.py) || echo "[Warn] outreach-engine step failed"
}

# Run initial cycle synchronously if DB does not exist yet
if [ ! -f "/app/data/career_tracker.db" ]; then
    run_cycle
fi

# Background 12h scheduler loop
(
    while true; do
        sleep 43200
        run_cycle
    done
) &

cd /app/outreach-engine
export DB_PATH=/app/data/career_tracker.db
export REPORTS_DIR=/app/data/reports
export RESUMES_DIR=/app/resume
exec uvicorn tracker_server:app --host 0.0.0.0 --port 8085 --workers 1
