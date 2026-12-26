# Ascend autopilot: dashboard + scheduler + headed Chromium (patchright) under Xvfb.
# Build context is the repository root.
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    TZ=Asia/Kolkata \
    DISPLAY=:99

RUN apt-get update && apt-get install -y --no-install-recommends \
        curl xvfb xauth fonts-liberation fonts-noto-color-emoji tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY services/autopilot/requirements.txt /app/autopilot/requirements.txt
RUN pip install -r /app/autopilot/requirements.txt \
    && python -m patchright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/*

COPY services/career-ops /app/career-ops
COPY services/outreach-engine /app/outreach-engine
COPY services/autopilot /app/autopilot
RUN sed -i 's/\r$//' /app/autopilot/entrypoint.sh && chmod +x /app/autopilot/entrypoint.sh

# Not root. The number matches the data-owner service in the compose files.
RUN useradd --uid 1000 --create-home app
# Only root may create the folder the virtual display (Xvfb) puts its socket in.
RUN mkdir -m 1777 /tmp/.X11-unix
USER app

EXPOSE 8085
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD curl -sf http://127.0.0.1:8085/health || exit 1
WORKDIR /app/autopilot
CMD ["/app/autopilot/entrypoint.sh"]
