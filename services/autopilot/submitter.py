"""Fills and submits an application in a real Chromium (headed under Xvfb inside Docker).

Safety rules:
  * files are uploaded first (Ashby re-parses the resume and may overwrite fields)
  * the submit button is clicked at most once per attempt; an unclear outcome becomes NEEDS_MANUAL,
    never an automatic retry, so you cannot double-apply
  * captchas are not solved: the job moves to NEEDS_MANUAL with screenshots and the filled answers
  * Greenhouse's emailed security code is read from your inbox (IMAP) and typed in
"""

from __future__ import annotations

import os
import random
import re
import time
from datetime import datetime, timezone
from pathlib import Path

try:  # patchright: drop-in Playwright build with fewer automation fingerprints
    from patchright.sync_api import Error as PWError, TimeoutError as PWTimeout, sync_playwright
except ImportError:  # pragma: no cover
    from playwright.sync_api import Error as PWError, TimeoutError as PWTimeout, sync_playwright

import answerer
import db
import inbox
import candidate as profile

DATA_DIR = Path(os.getenv("DATA_DIR", "/app/data"))
EVIDENCE_DIR = DATA_DIR / "evidence"
BROWSER_PROFILE = DATA_DIR / "browser-profile"

SUCCESS_RE = re.compile(
    r"thank(s| you) for (applying|your application|submitting|your interest)|application (has been |was )?(successfully )?"
    r"(submitted|received)|we.ve received your application|your application is (in|complete)|successfully applied",
    re.I,
)
CODE_PROMPT_RE = re.compile(r"(security|verification) code|we (just )?sent (a|an|you a) (code|email)|enter the (\d+.character )?code", re.I)
ERROR_RE = re.compile(r"(this field is required|is required|please (fill|complete|enter|select)|invalid (email|phone)|"
                      r"flagged as spam|something went wrong|try again)", re.I)
CAPTCHA_SEL = ('iframe[src*="hcaptcha.com"][title*="challenge" i], iframe[src*="recaptcha/api2/bframe"], '
               'iframe[src*="recaptcha/enterprise/bframe"], iframe[src*="challenges.cloudflare.com"]')
SUBMIT_PATTERNS = [re.compile(r"^\s*submit( your)?( application)?\s*$", re.I),
                   re.compile(r"^\s*send( my)? application\s*$", re.I),
                   re.compile(r"^\s*apply( now)?\s*$", re.I)]


def _pause(lo: float = 0.15, hi: float = 0.55) -> None:
    time.sleep(random.uniform(lo, hi))


def _css_attr(value: str) -> str:
    return value.replace("\\", "\\\\").replace('"', '\\"')


class Filler:
    def __init__(self, page, ats: str):
        self.page = page
        self.ats = ats
        self.missed: list[str] = []

    # ------------------------------------------------------------ locating
    def locate(self, key: str, label: str):
        page = self.page
        if key:
            bare = key[:-2] if key.endswith("[]") else key
            for sel in (f'[name="{_css_attr(key)}"]', f'[id="{_css_attr(key)}"]', f'[id="{_css_attr(bare)}"]',
                        f'[name="{_css_attr(bare)}[]"]'):
                loc = page.locator(sel)
                if loc.count():
                    return loc
        if key in ("location",) or (self.ats == "greenhouse" and "location" in label.lower()):
            loc = page.locator("#candidate-location")
            if loc.count():
                return loc
        if label:
            snippet = label.strip(" *")[:80]
            try:
                loc = page.get_by_label(snippet, exact=False)
                if loc.count():
                    return loc
            except PWError:
                pass
        return None

    def container(self, label: str):
        """The smallest block that holds the question text plus its controls."""
        snippet = re.sub(r"\s+", " ", label.strip(" *"))[:70]
        if not snippet:
            return None
        text = self.page.get_by_text(snippet, exact=False)
        if not text.count():
            return None
        node = text.first
        for _ in range(5):
            node = node.locator("xpath=..")
            if node.locator("input, button, select, textarea, [role=option], [role=radio]").count():
                return node
        return None

    # ------------------------------------------------------------ field types
    def fill_text(self, loc, value: str) -> None:
        target = loc.first
        target.scroll_into_view_if_needed(timeout=5000)
        target.click(timeout=5000)
        target.fill("")
        try:
            multiline = (target.evaluate("e => e.tagName") or "").upper() == "TEXTAREA"
        except PWError:
            multiline = False
        if not multiline:
            value = " ".join(value.split())  # a typed newline is an Enter press, and Enter submits a form
        if len(value) <= 120 and "\n" not in value and "\r" not in value:
            target.press_sequentially(value, delay=random.randint(18, 45))
        else:
            target.fill(value)

    def pick_combobox(self, loc, value: str) -> bool:
        value = " ".join(str(value).split())  # never type a newline (Enter) into a combobox
        target = loc.first
        target.scroll_into_view_if_needed(timeout=5000)
        target.click(timeout=5000)
        _pause()
        try:
            target.fill("")
            target.press_sequentially(value[:40], delay=random.randint(20, 50))
        except PWError:
            pass
        self.page.wait_for_timeout(900)
        options = self.page.locator('[role="option"], [class*="option" i][id*="option" i]')
        exact = options.filter(has_text=re.compile(rf"^\s*{re.escape(value)}\s*$", re.I))
        choice = exact if exact.count() else options.filter(has_text=value[:30])
        if choice.count():
            choice.first.click(timeout=5000)
            return True
        # No matching suggestion. Never press Enter (it can submit the form) and never pick an unrelated
        # suggestion: leave the field, and count it filled only if the typed text stuck (plain text inputs).
        target.press("Tab")
        try:
            typed = target.input_value(timeout=2000)
        except (PWError, PWTimeout):
            typed = ""
        return bool(typed) and value[:20].lower() in typed.lower()

    def fill_select(self, loc, value: str, label: str) -> bool:
        target = loc.first
        tag = target.evaluate("el => el.tagName.toLowerCase()")
        if tag == "select":
            target.select_option(label=value)
            return True
        if tag == "input" and (target.get_attribute("role") == "combobox" or target.get_attribute("aria-autocomplete")):
            return self.pick_combobox(loc, value)
        box = self.container(label) or target
        for role in ("radio", "option", "button", "checkbox"):
            opt = box.get_by_role(role, name=re.compile(rf"^\s*{re.escape(value)}\s*$", re.I))
            if opt.count():
                opt.first.click(timeout=5000)
                return True
        lab = box.locator("label").filter(has_text=re.compile(rf"^\s*{re.escape(value)}\s*$", re.I))
        if lab.count():
            lab.first.click(timeout=5000)
            return True
        if tag == "input":
            return self.pick_combobox(loc, value)
        return False

    def fill_choice_group(self, key: str, label: str, value: str) -> bool:
        """Radios / checkboxes addressed by name (Lever cards, Greenhouse checkboxes)."""
        group = self.page.locator(f'input[name="{_css_attr(key)}"], input[name="{_css_attr(key)}[]"]')
        for i in range(group.count()):
            el = group.nth(i)
            if (el.get_attribute("value") or "").strip().lower() == value.strip().lower():
                el.check(timeout=5000, force=True)
                return True
        box = self.container(label)
        if box is not None:
            # exact label text only: "No" must never click "Not applicable" or "I do not know"
            lab = box.locator("label").filter(has_text=re.compile(rf"^\s*{re.escape(value.strip())}\s*$", re.I))
            if not lab.count() and len(value.strip()) > 20:  # long option text is distinctive enough for a prefix
                lab = box.locator("label").filter(has_text=value.strip()[:60])
            if lab.count():
                lab.first.click(timeout=5000)
                return True
        return False

    def fill_boolean(self, key: str, label: str, value: str) -> bool:
        # Only ever search inside this question's own block: a page-wide search would answer a different question.
        box = self.container(label)
        if box is not None:
            btn = box.get_by_role("button", name=re.compile(rf"^\s*{re.escape(value)}\s*$", re.I))
            if btn.count():
                btn.first.click(timeout=5000)
                return True
        if self.fill_choice_group(key, label, value):
            return True
        loc = self.locate(key, label)
        return self.fill_select(loc, value, label) if loc is not None else False

    def fill_checkbox(self, loc) -> None:
        target = loc.first
        if target.get_attribute("type") == "checkbox":
            target.check(timeout=5000, force=True)
        else:
            target.click(timeout=5000)

    # ------------------------------------------------------------ main
    def fill(self, key: str, answer: dict, resume_path: Path | None, upload_dir: Path) -> bool:
        value = answer.get("value")
        label = answer.get("label") or key
        ftype = answer.get("type")
        try:
            if ftype == "file":
                if value == answerer.RESUME_TOKEN:
                    if not resume_path:
                        return False
                    path = resume_path
                else:  # required cover letter given as text
                    alt = self.locate(f"{key}_text", "")
                    if alt is not None:
                        self.fill_text(alt, str(value))
                        return True
                    manual = self.page.get_by_role("button", name=re.compile("enter manually", re.I))
                    if manual.count():
                        manual.first.click()
                        _pause(0.4, 0.8)
                        alt = self.locate(f"{key}_text", "")
                        if alt is not None:
                            self.fill_text(alt, str(value))
                            return True
                    path = upload_dir / "cover_letter.txt"
                    path.write_text(str(value), encoding="utf-8")
                loc = self.page.locator(f'input[type="file"][id="{_css_attr(key)}"], input[type="file"][name="{_css_attr(key)}"]')
                if not loc.count():
                    loc = self.page.locator('input[type="file"]')
                if not loc.count():
                    return False
                loc.first.set_input_files(str(path), timeout=15000)
                self.page.wait_for_timeout(2500)
                return True

            loc = self.locate(key, label)
            if ftype in ("text", "textarea", "number", "date"):
                if loc is None:
                    return False
                self.fill_text(loc, str(value))
            elif ftype == "location":
                if loc is None:
                    return False
                city = str(value).split(",")[0].strip()
                return self.pick_combobox(loc, city)
            elif ftype == "boolean":
                return self.fill_boolean(key, label, str(value))
            elif ftype == "checkbox":
                if loc is None:
                    return False
                self.fill_checkbox(loc)
            elif ftype == "select":
                if loc is not None and self.fill_select(loc, str(value), label):
                    return True
                return self.fill_choice_group(key, label, str(value))
            elif ftype == "multiselect":
                ok = True
                for v in value if isinstance(value, list) else [value]:
                    done = self.fill_choice_group(key, label, str(v))
                    if not done and loc is not None:
                        done = self.fill_select(loc, str(v), label)
                    ok = ok and done
                return ok
            else:
                if loc is None:
                    return False
                self.fill_text(loc, str(value))
            return True
        except (PWError, PWTimeout) as exc:
            print(f"[submitter] could not fill {key!r}: {str(exc)[:160]}", flush=True)
            return False


def _shot(page, job_id: str, tag: str) -> str:
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    name = f"{re.sub(r'[^A-Za-z0-9_-]', '_', job_id)[:60]}_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{tag}.png"
    try:
        page.screenshot(path=str(EVIDENCE_DIR / name), full_page=True, timeout=20000)
    except (PWError, PWTimeout):
        return ""
    return name


def _body(page) -> str:
    try:
        return page.inner_text("body", timeout=5000)
    except (PWError, PWTimeout):
        return ""


def _captcha_visible(page) -> bool:
    try:
        frames = page.locator(CAPTCHA_SEL)
        return any(frames.nth(i).is_visible() for i in range(frames.count()))
    except PWError:
        return False


def _enter_code(page, code: str) -> bool:
    boxes = page.locator('input[id^="security-input"], input[aria-label*="security code" i], input[autocomplete="one-time-code"]')
    if boxes.count() > 1:
        for i, ch in enumerate(code[: boxes.count()]):
            boxes.nth(i).fill(ch)
            _pause(0.05, 0.15)
        return True
    single = page.locator('input[name*="code" i], input[id*="code" i]')
    target = boxes if boxes.count() else single
    if not target.count():
        return False
    target.first.fill(code)
    return True


def _find_submit(page):
    btn = None
    for pattern in SUBMIT_PATTERNS:  # most specific first: never click a top-of-page "Apply" when "Submit" exists
        cand = page.get_by_role("button", name=pattern)
        if cand.count():
            btn = cand
            break
    if btn is None:
        btn = page.locator('#btn-submit, button[type="submit"], input[type="submit"]')
    return btn.last if btn.count() else None


def _press(target) -> None:
    target.scroll_into_view_if_needed(timeout=5000)
    _pause(0.6, 1.4)
    target.click(timeout=10000)


def _click_submit(page) -> bool:
    target = _find_submit(page)
    if target is None:
        return False
    _press(target)
    return True


CONFIRM_URL_RE = re.compile(r"/confirmation|/thanks|thank-you|application_confirmation")


def _new_hits(pattern: re.Pattern, body: str, before: str) -> bool:
    """True only for matches the click produced: job descriptions often already say 'thank you for your interest'."""
    return len(pattern.findall(body)) > len(pattern.findall(before))


def _invalid_count(page) -> int:
    try:
        return page.locator('[aria-invalid="true"]').count()
    except PWError:
        return 0


def _wait_outcome(page, before: str = "", timeout_s: int = 45, invalid_before: int = 0) -> str:
    """Only what the click changed counts: a form that already says "no person is required to respond" (the
    disability-form notice) or already had a flagged field is not a rejection."""
    deadline = time.time() + timeout_s
    start_url = page.url.lower()
    while time.time() < deadline:
        page.wait_for_timeout(1500)
        url = page.url.lower()
        body = _body(page)
        if _new_hits(SUCCESS_RE, body, before) or (url != start_url and CONFIRM_URL_RE.search(url)):
            return "success"
        if _new_hits(CODE_PROMPT_RE, body, before):
            return "code"
        if _captcha_visible(page):
            return "captcha"
        if _invalid_count(page) > invalid_before or _new_hits(ERROR_RE, body, before):
            if time.time() > deadline - timeout_s + 6:  # give async validation a moment
                return "invalid"
    return "unknown"


def run(job_id: str, dry_run: bool = False) -> dict:
    item = db.queue_get(job_id)
    if not item:
        raise KeyError(job_id)
    answers: dict = item.get("answers") or {}
    resume_path = profile.resume_pdf()
    evidence: list[str] = list(item.get("evidence") or [])
    upload_dir = DATA_DIR / "uploads" / re.sub(r"[^A-Za-z0-9_-]", "_", job_id)[:60]
    upload_dir.mkdir(parents=True, exist_ok=True)
    BROWSER_PROFILE.mkdir(parents=True, exist_ok=True)
    headless = os.getenv("BROWSER_HEADLESS", "0") == "1" or not os.getenv("DISPLAY")
    result = {"status": "FAILED", "message": "", "missed": [], "evidence": []}

    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(
            str(BROWSER_PROFILE),
            headless=headless,
            viewport={"width": 1366, "height": 900},
            locale="en-US",
            timezone_id=os.getenv("TZ", "Asia/Kolkata"),
            args=["--disable-dev-shm-usage"],
        )
        try:
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.goto(item["apply_url"], wait_until="domcontentloaded", timeout=60000)
            page.wait_for_timeout(3500)
            if item["ats"] == "ashby":  # make sure the Application tab is open
                tab = page.get_by_role("tab", name=re.compile("application", re.I))
                if tab.count():
                    tab.first.click()
                    page.wait_for_timeout(1500)
            filler = Filler(page, item["ats"])

            missed_keys: set[str] = set()
            ordered = sorted(answers.items(), key=lambda kv: 0 if kv[1].get("type") == "file" else 1)
            for key, ans in ordered:
                if ans.get("value") in (None, "", []):
                    continue
                ok = filler.fill(key, ans, resume_path, upload_dir)
                if not ok:
                    result["missed"].append(ans.get("label") or key)
                    missed_keys.add(key)
                _pause()
            required_missed = [a.get("label") or k for k, a in answers.items() if a.get("required") and k in missed_keys]
            shot = _shot(page, job_id, "filled")
            if shot:
                result["evidence"].append(shot)

            if dry_run:
                result["status"] = "FILLED"
                result["message"] = (f"Dry run: filled {len(answers) - len(result['missed'])}/{len(answers)} fields, not submitted."
                                     + (f" Could not fill: {', '.join(result['missed'][:8])}" if result["missed"] else ""))
                return _finish(item, result, evidence)
            answered = {k for k, a in answers.items() if a.get("value") not in (None, "", [])}
            required_blank = [f.get("label") or f["key"] for f in item.get("fields") or []
                              if f.get("required") and f["key"] not in answered]
            if not item.get("fields"):
                required_blank = ["(form was never fetched)"]
            if required_missed or required_blank:
                result["status"] = "NEEDS_MANUAL"
                result["message"] = "Could not fill required fields: " + ", ".join((required_missed + required_blank)[:8])
                return _finish(item, result, evidence)
            if _captcha_visible(page):
                result["status"] = "NEEDS_MANUAL"
                result["message"] = "Captcha shown before submit; finish this one by hand."
                return _finish(item, result, evidence)

            target = _find_submit(page)
            if target is None:
                result["status"] = "NEEDS_MANUAL"
                result["message"] = "Submit button not found."
                return _finish(item, result, evidence)
            before, invalid_before = _body(page), _invalid_count(page)
            clicked_at = datetime.now(timezone.utc)
            # recorded before the click: it counts toward the daily limit and blocks blind retries whatever happens next
            db.queue_upsert(job_id, submit_clicked_at=datetime.utcnow().isoformat(timespec="seconds"))
            try:
                _press(target)
                outcome = _after_submit(page, item, clicked_at, result, before, invalid_before)
            except Exception as exc:  # the click may have landed: never let any error turn into a retry
                outcome = "unknown"
                result["message"] = f"Error after pressing submit: {type(exc).__name__}: {str(exc)[:120]}"
            shot = _shot(page, job_id, "after")
            if shot:
                result["evidence"].append(shot)
            if outcome == "success":
                result["status"] = "SUBMITTED"
                result["message"] = "Submitted; confirmation page detected."
            elif outcome == "captcha":
                result["status"] = "NEEDS_MANUAL"
                result["message"] = "Captcha challenge after submit. Open the form, solve it and submit (answers are on this card)."
            elif outcome == "invalid":
                errs = sorted({m.group(0) for m in ERROR_RE.finditer(_body(page))})[:5]
                result["status"] = "NEEDS_MANUAL"
                result["message"] = ("Form rejected some answers: " + "; ".join(errs) +
                                     ". It may still have gone through: check your inbox before sending it again.")
            elif outcome == "code-missing":
                result["status"] = "NEEDS_MANUAL"
                result["message"] = "Security code email not found in time. Enter the code from your inbox and submit."
            else:
                result["status"] = "NEEDS_MANUAL"
                result["message"] = (result["message"] + " " if result["message"] else "") + \
                    "Submit clicked but no confirmation seen. Check your inbox before retrying; do not resubmit blindly."
            return _finish(item, result, evidence)
        finally:
            try:
                ctx.close()
            except Exception as exc:  # a failing close must not replace the recorded result
                print(f"[submitter] browser close failed: {exc}", flush=True)


def _after_submit(page, item: dict, clicked_at: datetime, result: dict, before: str = "", invalid_before: int = 0) -> str:
    outcome = _wait_outcome(page, before, invalid_before=invalid_before)
    if outcome != "code":
        return outcome
    shot = _shot(page, item["job_id"], "code")
    if shot:
        result["evidence"].append(shot)
    code = inbox.wait_for_code(clicked_at, item["ats"])
    if not code or not _enter_code(page, code):
        return "code-missing"
    before_code, invalid_code = _body(page), _invalid_count(page)
    _click_submit(page)  # confirms the code; the application itself was already sent once
    return _wait_outcome(page, before_code, invalid_before=invalid_code)


def _finish(item: dict, result: dict, evidence: list[str]) -> dict:
    job_id = item["job_id"]
    evidence = (evidence + result["evidence"])[-12:]
    fields = {"evidence": evidence, "last_error": None if result["status"] in ("SUBMITTED", "FILLED") else result["message"]}
    if result["status"] == "SUBMITTED":
        fields.update(state=db.SUBMITTED, submitted_at=datetime.utcnow().isoformat(timespec="seconds"), confirmation=result["message"])
        db.set_crm_status(job_id, "APPLIED", "auto-applied by Ascend autopilot")
    elif result["status"] == "NEEDS_MANUAL":
        fields.update(state=db.NEEDS_MANUAL)
    db.queue_upsert(job_id, **fields)
    db.log_event("submit", f"{result['status']}: {result['message']}", job_id)
    return result
