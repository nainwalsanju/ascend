FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    DEBIAN_FRONTEND=noninteractive

# Install fontconfig and common free typography packages for ATS LaTeX/Typst rendering
RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    curl \
    fontconfig \
    libfontconfig1 \
    fonts-lmodern \
    fonts-liberation \
    fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install rendercv[full] >= 2.8 (bundles rendercv-typst for offline rendering) plus click
RUN pip install --no-cache-dir "rendercv[full]>=2.8,<3" click

COPY entrypoint.sh /app/entrypoint.sh
RUN sed -i 's/\r$//' /app/entrypoint.sh && chmod +x /app/entrypoint.sh

# Not root. The number matches the data-owner service in the compose files.
RUN useradd --uid 1000 --create-home app
USER app

WORKDIR /work

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["render", "master_resume.yaml"]
