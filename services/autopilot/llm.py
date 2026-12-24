"""Free-first LLM client with a provider fallback chain.

Order comes from LLM_CHAIN (default "kilo,openai_compat,gemini,ollama"):
  kilo           Kilo gateway free router (kilo-auto/free). Works without a key; set KILO_API_KEY to raise limits.
  openai_compat  Any OpenAI-compatible endpoint: NVIDIA NIM (integrate.api.nvidia.com/v1), OpenRouter ":free"
                 models, OpenCode Zen, a local server. OPENAI_COMPAT_BASE_URL / _API_KEY / _MODEL.
  gemini         Google AI Studio free tier. GEMINI_API_KEY / GEMINI_MODEL.
  ollama         Local Ollama. OLLAMA_BASE_URL / OLLAMA_MODEL.
A provider that rate-limits or fails is cooled down for 10 minutes and the next one is tried.
Every caller has a deterministic fallback, so the pipeline still runs when all providers are down.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time

import requests

COOLDOWN_SECONDS = 600
_cooldown: dict[str, float] = {}
_lock = threading.Lock()
_last_used = {"provider": None, "model": None, "error": None}


def _chain() -> list[str]:
    raw = os.getenv("LLM_CHAIN", "kilo,openai_compat,gemini,ollama")
    return [p.strip() for p in raw.split(",") if p.strip()]


def _openai_style(base: str, key: str | None, model: str, system: str, user: str, max_tokens: int, temperature: float,
                  timeout: int) -> str:
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    body = {
        "model": model,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    res = requests.post(f"{base.rstrip('/')}/chat/completions", headers=headers, json=body, timeout=timeout)
    if res.status_code != 200:
        raise RuntimeError(f"HTTP {res.status_code}: {res.text[:200]}")
    data = res.json()
    if "error" in data:
        raise RuntimeError(str(data["error"])[:200])
    content = (data.get("choices") or [{}])[0].get("message", {}).get("content") or ""
    if not content.strip():
        raise RuntimeError("empty completion")
    return content


def _call(provider: str, system: str, user: str, max_tokens: int, temperature: float, timeout: int) -> tuple[str, str]:
    if provider == "kilo":
        model = os.getenv("KILO_MODEL", "kilo-auto/free")
        base = os.getenv("KILO_BASE_URL", "https://api.kilo.ai/api/openrouter")
        return _openai_style(base, os.getenv("KILO_API_KEY") or None, model, system, user, max_tokens, temperature, timeout), model
    if provider == "openai_compat":
        base, model = os.getenv("OPENAI_COMPAT_BASE_URL", ""), os.getenv("OPENAI_COMPAT_MODEL", "")
        if not base or not model:
            raise LookupError("not configured")
        return _openai_style(base, os.getenv("OPENAI_COMPAT_API_KEY") or None, model, system, user, max_tokens, temperature, timeout), model
    if provider == "gemini":
        key = os.getenv("GEMINI_API_KEY", "")
        if not key:
            raise LookupError("not configured")
        model = os.getenv("GEMINI_MODEL") or "gemini-flash-latest"  # Google's moving alias: pinned models get shut down
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {"maxOutputTokens": max_tokens, "temperature": temperature},
        }
        # key in a header, never the URL: network errors quote the URL into logs and the dashboard status
        res = requests.post(url, headers={"x-goog-api-key": key}, json=body, timeout=timeout)
        if res.status_code != 200:
            raise RuntimeError(f"HTTP {res.status_code}: {res.text[:200]}")
        parts = (res.json().get("candidates") or [{}])[0].get("content", {}).get("parts") or []
        text = "".join(p.get("text", "") for p in parts)
        if not text.strip():
            raise RuntimeError("empty completion")
        return text, model
    if provider == "ollama":
        base = os.getenv("OLLAMA_BASE_URL", "")
        if not base or os.getenv("OLLAMA_DISABLED", "1") == "1":
            raise LookupError("not configured")
        model = os.getenv("OLLAMA_MODEL", "llama3.2")
        res = requests.post(
            f"{base.rstrip('/')}/api/chat",
            json={"model": model, "stream": False, "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]},
            timeout=timeout,
        )
        res.raise_for_status()
        return res.json().get("message", {}).get("content", ""), model
    raise LookupError(f"unknown provider {provider}")


def explain(error: str) -> str:
    """The provider's error in plain words, for the Setup page."""
    if re.search(r"HTTP 40[13]\b|API.?key not valid|API_KEY_INVALID|invalid.{0,10}key", error, re.I):
        return "The key was refused: check that you copied all of it."
    if "HTTP 429" in error:
        return "Its usage limit is reached: try again later, or use another key."
    if "HTTP 404" in error:
        return "It does not know this model name or address."
    if re.search(r"Max retries|Connection|timed out|Timeout", error):
        return "It could not be reached: check the address and your internet connection."
    return error[:200]


def reset_cooldowns() -> None:
    """After you change the AI settings: try the provider again at once."""
    with _lock:
        _cooldown.clear()
        _failures.clear()


def complete(system: str, user: str, max_tokens: int = 900, temperature: float = 0.3, timeout: int = 90) -> str | None:
    """Returns the first successful completion, or None when every provider is unavailable."""
    if os.getenv("LLM_DISABLED", "0") == "1":
        return None
    for provider in _chain():
        with _lock:
            if _cooldown.get(provider, 0) > time.time():
                continue
        # Free routers often pick a reasoning model that spends the budget thinking: retry once with more room.
        for budget in (max_tokens, max(max_tokens * 3, 4000)):
            try:
                text, model = _call(provider, system, user, budget, temperature, timeout)
                _last_used.update(provider=provider, model=model, error=None)
                with _lock:
                    _failures[provider] = 0
                return _strip_reasoning(text)
            except LookupError:
                break
            except Exception as exc:
                err = re.sub(r"(?i)(key|token|authorization)=[^&\s'\"]+", r"\1=***", str(exc))
                _last_used.update(error=f"{provider}: {err}"[:240])
                print(f"[llm] {provider} failed (budget {budget}): {err}", flush=True)
                transient = "empty completion" in str(exc) or "HTTP 5" in str(exc) or "Timeout" in type(exc).__name__
                if transient and budget == max_tokens:
                    continue
                with _lock:  # rate limit or repeated failure: cool down, longer each time
                    _failures[provider] = _failures.get(provider, 0) + 1
                    _cooldown[provider] = time.time() + min(COOLDOWN_SECONDS, 60 * 2 ** _failures[provider])
                break
    return None


_failures: dict[str, int] = {}


def complete_json(system: str, user: str, max_tokens: int = 1500, temperature: float = 0.1) -> dict | None:
    text = complete(system + "\nRespond with ONE JSON object only, no prose, no code fences.", user, max_tokens, temperature)
    return extract_json(text) if text else None


def available() -> bool:
    """False when every configured provider is cooling down (callers should defer, not guess)."""
    if os.getenv("LLM_DISABLED", "0") == "1":
        return False
    with _lock:
        return any(_cooldown.get(p, 0) <= time.time() for p in _chain())


def extract_json(text: str) -> dict | None:
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.MULTILINE).strip()
    start = text.find("{")
    while start != -1:
        depth = 0
        for i in range(start, len(text)):
            if text[i] == "{":
                depth += 1
            elif text[i] == "}":
                depth -= 1
                if depth == 0:
                    try:
                        obj = json.loads(text[start : i + 1])
                        if isinstance(obj, dict):
                            return obj
                    except ValueError:
                        break
        start = text.find("{", start + 1)
    return None


def _strip_reasoning(text: str) -> str:
    return re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()


def status() -> dict:
    with _lock:
        cooling = {p: int(t - time.time()) for p, t in _cooldown.items() if t > time.time()}
    return {"chain": _chain(), "last": dict(_last_used), "cooling_down_seconds": cooling}
