"""The submission path: nothing is sent without approval, twice, while paused, or past the daily limit.

No browser: submitter.run is replaced with a stub, which scheduler calls as a module attribute.
"""
import json

import pytest
from fastapi import HTTPException

import api
import db
import scheduler
import submitter
from ats import ashby, greenhouse, lever


@pytest.fixture(autouse=True)
def clean_queue():
    def reset():
        with db.tx() as conn:
            for table in ("apply_queue", "applications", "jobs", "settings"):
                conn.execute(f"DELETE FROM {table}")
        db.init()  # restores the default settings
    reset()
    yield
    reset()


def add_jobs(*ids: str) -> None:
    with db.tx() as conn:
        for job_id in ids:
            conn.execute("INSERT OR IGNORE INTO jobs (id, title, company) VALUES (?, 'Backend Engineer', 'Acme')", (job_id,))


@pytest.fixture()
def browser(monkeypatch):
    calls = []
    monkeypatch.setattr(scheduler.submitter, "run",
                        lambda job_id, dry_run=False: calls.append(job_id) or {"status": "SUBMITTED"})
    return calls


def test_submit_one_only_sends_approved_or_ready(browser):
    add_jobs("j_gate")
    db.save_settings({"daily_apply_limit": "9999"})
    for state in (db.QUEUED, db.NEEDS_INPUT, db.NEEDS_MANUAL, db.FAILED, db.SKIPPED, db.SUBMITTING, db.SUBMITTED):
        db.queue_upsert("j_gate", state=state, unresolved=[])
        assert scheduler.submit_one("j_gate")["status"] == state
        assert db.queue_get("j_gate")["state"] == state
    assert browser == []


def test_submit_one_stops_on_open_questions_pause_and_daily_limit(browser):
    add_jobs("j_gate", "j_today")
    db.queue_upsert("j_gate", state=db.APPROVED, unresolved=[{"key": "q1", "label": "Why us?", "type": "textarea"}])
    assert scheduler.submit_one("j_gate")["status"] == db.NEEDS_INPUT
    assert db.queue_get("j_gate")["state"] == db.NEEDS_INPUT

    db.queue_upsert("j_gate", state=db.APPROVED, unresolved=[])
    db.save_settings({"paused": "1"})
    assert "paused" in scheduler.submit_one("j_gate")["message"]
    assert db.queue_get("j_gate")["state"] == db.APPROVED

    db.save_settings({"paused": "0", "daily_apply_limit": "1"})
    db.queue_upsert("j_today", state=db.SUBMITTED, submitted_at=None)
    with db.tx() as conn:
        conn.execute("UPDATE apply_queue SET submitted_at = datetime('now') WHERE job_id = 'j_today'")
    assert "daily limit" in scheduler.submit_one("j_gate")["message"]
    assert db.queue_get("j_gate")["state"] == db.APPROVED  # kept for tomorrow
    assert browser == []


def test_submit_one_marks_submitting_and_a_crash_becomes_failed(browser, monkeypatch):
    add_jobs("j_gate")
    db.queue_upsert("j_gate", state=db.APPROVED, unresolved=[])
    assert scheduler.submit_one("j_gate")["status"] == "SUBMITTED"
    row = db.queue_get("j_gate")
    assert browser == ["j_gate"] and row["state"] == db.SUBMITTING and row["attempts"] == 1

    def crash(job_id, dry_run=False):
        raise RuntimeError("browser died after the click")
    monkeypatch.setattr(scheduler.submitter, "run", crash)
    db.queue_upsert("j_gate", state=db.APPROVED, unresolved=[], attempts=0)
    assert scheduler.submit_one("j_gate")["status"] == "FAILED"
    assert db.queue_get("j_gate")["state"] == db.FAILED


def test_submit_next_review_mode_sends_only_approved(monkeypatch):
    sent = []
    monkeypatch.setattr(scheduler, "submit_one", lambda job_id, dry_run=False: sent.append(job_id) or {"status": "SUBMITTED"})
    add_jobs("j_ready", "j_appr")
    db.queue_upsert("j_ready", state=db.READY, fit_score=4.8, fit_reason="best match", unresolved=[])
    assert scheduler.submit_next() == {"skipped": "nothing to submit"} and sent == []

    db.queue_upsert("j_appr", state=db.APPROVED, unresolved=[], approved_at="2026-01-01T00:00:00")
    assert scheduler.submit_next()["status"] == "SUBMITTED" and sent == ["j_appr"]

    db.save_settings({"paused": "1"})
    assert scheduler.submit_next() == {"skipped": "paused"} and sent == ["j_appr"]


def test_submit_next_auto_mode_needs_an_ai_screen(monkeypatch):
    sent = []
    monkeypatch.setattr(scheduler, "submit_one", lambda job_id, dry_run=False: sent.append(job_id) or {"status": "SUBMITTED"})
    add_jobs("j_hand", "j_low", "j_ai")
    db.save_settings({"apply_mode": "auto"})
    db.queue_upsert("j_hand", state=db.READY, unresolved=[], fit_score=None, fit_reason=None)  # queued by hand
    db.queue_upsert("j_low", state=db.READY, unresolved=[], fit_score=2.0, fit_reason="weak match")
    assert scheduler.submit_next() == {"skipped": "nothing to submit"}
    db.queue_upsert("j_ai", state=db.READY, unresolved=[], fit_score=4.2, fit_reason="matches stack")
    assert scheduler.submit_next()["status"] == "SUBMITTED" and sent == ["j_ai"]


def test_recover_interrupted_parks_crashed_submissions_for_a_human():
    add_jobs("j_mid")
    db.queue_upsert("j_mid", state=db.SUBMITTING, attempts=2, unresolved=[])
    scheduler.recover_interrupted()
    row = db.queue_get("j_mid")
    assert row["state"] == db.NEEDS_MANUAL and row["attempts"] == 2
    assert "Interrupted while submitting" in row["last_error"]


def test_approve_refuses_submitted_and_unresolved_rows():
    add_jobs("j_rev")
    db.queue_upsert("j_rev", state=db.SUBMITTED, unresolved=[])
    with pytest.raises(HTTPException) as exc:
        api.approve("j_rev")
    assert exc.value.status_code == 400

    db.queue_upsert("j_rev", state=db.READY, unresolved=[{"key": "q1", "label": "Office days?", "type": "text"}])
    with pytest.raises(HTTPException):
        api.approve("j_rev")

    db.queue_upsert("j_rev", state=db.READY, unresolved=[], fields=[{"key": "q1", "label": "Why?", "type": "text"}])
    assert api.approve("j_rev") == {"ok": True}
    row = db.queue_get("j_rev")
    assert row["state"] == db.APPROVED and row["approved_at"] and row["last_error"] is None


def test_finish_decides_submitted_manual_and_dry_run_states():
    add_jobs("j_fin")
    db.queue_upsert("j_fin", state=db.SUBMITTING, attempts=1, last_error="stale", evidence=["old.png"])
    submitter._finish(db.queue_get("j_fin"), {"status": "SUBMITTED", "message": "confirmation page detected",
                                              "missed": [], "evidence": ["after.png"]}, [])
    row = db.queue_get("j_fin")
    assert row["state"] == db.SUBMITTED and row["submitted_at"] and row["confirmation"]
    assert row["last_error"] is None and "after.png" in row["evidence"]
    with db.ro() as conn:
        assert conn.execute("SELECT status FROM applications WHERE job_id = 'j_fin'").fetchone()[0] == "APPLIED"

    db.queue_upsert("j_fin", state=db.SUBMITTING)
    submitter._finish(db.queue_get("j_fin"), {"status": "NEEDS_MANUAL", "message": "no confirmation seen",
                                              "missed": [], "evidence": []}, [])
    assert db.queue_get("j_fin")["state"] == db.NEEDS_MANUAL

    db.queue_upsert("j_fin", state=db.READY)
    submitter._finish(db.queue_get("j_fin"), {"status": "FILLED", "message": "dry run", "missed": [], "evidence": []}, [])
    assert db.queue_get("j_fin")["state"] == db.READY  # a dry run never consumes the application


def test_apply_queue_json_round_trip_and_daily_counter():
    add_jobs("j_json")
    db.queue_upsert("j_json", state=db.READY, fields=[{"key": "q1", "label": "Why?", "type": "textarea"}],
                    answers={"q1": {"value": "because"}}, unresolved=[], evidence=["shot.png"])
    item = db.queue_get("j_json")
    assert item["fields"][0]["key"] == "q1" and item["answers"]["q1"]["value"] == "because"
    db.queue_upsert("j_json", state=db.QUEUED)  # a partial update keeps the JSON columns
    assert db.queue_get("j_json")["answers"]["q1"]["value"] == "because"

    db.queue_upsert("j_json", state=db.SUBMITTED, submitted_at="2020-01-01T00:00:00")
    assert db.submitted_today() == 0  # old submissions do not count toward today's limit
    with db.tx() as conn:
        conn.execute("UPDATE apply_queue SET submitted_at = datetime('now') WHERE job_id = 'j_json'")
    assert db.submitted_today() == 1


def test_ats_unusual_field_types_do_not_break_the_form():
    gh = {f["key"]: f for f in greenhouse.parse({"questions": [
        {"label": "Referral code", "required": True, "fields": [{"name": "ref", "type": "input_hidden"}]},
        {"label": "Skills", "required": False,
         "fields": [{"name": "skills[]", "type": "multi_value_multi_select", "values": []}]},
    ]})}
    assert "ref" not in gh  # a hidden-only question is dropped, never required
    assert gh["skills[]"]["type"] == "multiselect" and gh["skills[]"]["options"] == []

    fields, _ = ashby.parse({"data": {"jobPosting": {"title": "T", "applicationForm": {"sections": [{"fieldEntries": [
        {"isRequired": True, "field": {"path": "d", "title": "Start date", "type": "Date"}},
        {"isRequired": False, "field": {"path": "m", "title": "Stack", "type": "MultiValueSelect",
                                        "selectableValues": [{"label": "Go"}, {"label": ""}]}},
        {"isRequired": False, "field": {"path": "old", "title": "Old", "type": "String", "isDeactivated": True}},
    ]}]}}}})
    a = {f["key"]: f for f in fields}
    assert a["d"]["type"] == "date" and a["m"]["options"] == ["Go"] and "old" not in a

    tpl = json.dumps({"fields": [{"type": "multiple-select", "text": "Regions", "options": [{"text": "APAC"}, {"text": "EMEA"}]}]})
    html = ("<form><input type=\"hidden\" name=\"cards[x][baseTemplate]\" value=\"{not json\">"
            f"<input type=\"hidden\" name=\"cards[y][baseTemplate]\" value='{tpl}'></form>")
    lv = {f["key"]: f for f in lever.parse(html)}
    assert "cards[x][field0]" not in lv  # a malformed template is skipped, not raised
    assert lv["cards[y][field0]"]["type"] == "multiselect" and lv["cards[y][field0]"]["options"] == ["APAC", "EMEA"]


def test_evidence_only_serves_files_inside_the_evidence_folder():
    submitter.EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    (submitter.EVIDENCE_DIR / "ok.png").write_bytes(b"png")
    assert str(api.evidence("ok.png").path).endswith("ok.png")
    for bad in ("a\x00.png", "../test.db", "..", ".", "x/../../etc/passwd", "..\test.db", "missing.png"):
        with pytest.raises(HTTPException) as exc:
            api.evidence(bad)
        assert exc.value.status_code == 404


def test_unfiltered_queue_lists_active_rows_before_skipped():
    add_jobs("j_act", "j_skip", "j_done")
    db.queue_upsert("j_act", state=db.READY, unresolved=[])
    db.queue_upsert("j_done", state=db.SUBMITTED)
    db.queue_upsert("j_skip", state=db.SKIPPED)
    assert [r["job_id"] for r in db.queue_list()] == ["j_act", "j_done", "j_skip"]
