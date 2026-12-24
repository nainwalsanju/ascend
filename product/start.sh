#!/bin/sh
# Builds (first time only) and starts Ascend, then opens the dashboard.
cd "$(dirname "$0")" || exit 1
if ! docker info >/dev/null 2>&1; then
    echo "Docker is not running. Install or start Docker Desktop (https://www.docker.com/products/docker-desktop/), then run this again."
    exit 1
fi
echo "Starting Ascend. The first start downloads about 2 GB and can take 10 minutes or more."
docker compose up -d --build || exit 1
i=0
until curl -sf http://127.0.0.1:8085/health >/dev/null; do
    i=$((i + 1))
    if [ "$i" -gt 60 ]; then echo "Ascend did not start. Run: docker compose logs"; exit 1; fi
    sleep 2
done
echo "Ascend is running: http://127.0.0.1:8085"
(open http://127.0.0.1:8085 || xdg-open http://127.0.0.1:8085) >/dev/null 2>&1 || true
