FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Not root. The number matches the data-owner service in the compose files.
RUN useradd --uid 1000 --create-home app
USER app

ENTRYPOINT ["python", "pipeline.py"]
