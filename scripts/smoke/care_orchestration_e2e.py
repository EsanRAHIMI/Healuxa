"""End-to-end care-orchestration smoke: one journey coordinating three independent practices, across
real identity, provider, assessment, transformation, appointment, profile and notification services
with events over NATS JetStream (NATS_ENABLED=true everywhere).

consult with a doctor → the doctor refers to a lab, and to imaging that waits for the lab → the lab
accepts, the customer accepts → books and completes the lab visit → imaging unlocks from the
appointment.completed event → the customer shares one record with the imaging centre (explicit
grant with expiry) → the centre reads it → the customer revokes → the centre loses access.
Also checks: strangers and removed clinic staff get 404, notifications reach each party.

Appointments cannot be completed before they start, so after a practice confirms a booking the
script moves that booking's times into the past in the local appointment database (dev stack only),
then completes it through the API so the real event drives the journey.

Usage: python scripts/smoke/care_orchestration_e2e.py
  env: IDENTITY, PROVIDER, ASSESSMENT, TRANSFORMATION, APPOINTMENT, PROFILE, NOTIFICATION base URLs;
       IDENTITY_DB / APPOINTMENT_DB (libpq URLs of the local databases); PSQL.
"""

from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
import time
import uuid
from datetime import UTC, date, datetime, timedelta

import httpx

PB = os.environ.get("PORT_BASE", "88")
ID = os.environ.get("IDENTITY", f"http://127.0.0.1:{PB}01")
PF = os.environ.get("PROFILE", f"http://127.0.0.1:{PB}02")
AS = os.environ.get("ASSESSMENT", f"http://127.0.0.1:{PB}03")
PR = os.environ.get("PROVIDER", f"http://127.0.0.1:{PB}05")
AP = os.environ.get("APPOINTMENT", f"http://127.0.0.1:{PB}07")
TE = os.environ.get("TRANSFORMATION", f"http://127.0.0.1:{PB}00")
NO = os.environ.get("NOTIFICATION", f"http://127.0.0.1:{PB}22")
DBP = os.environ.get("DB_PREFIX", "orch_e2e")
IDENTITY_DB = os.environ.get("IDENTITY_DB", f"postgresql://healuxa:dev@127.0.0.1:5432/{DBP}_identity")
APPOINTMENT_DB = os.environ.get("APPOINTMENT_DB", f"postgresql://healuxa:dev@127.0.0.1:5432/{DBP}_appointment")
NOTIFICATION_DB = os.environ.get("NOTIFICATION_DB", f"postgresql://healuxa:dev@127.0.0.1:5432/{DBP}_notification")
PSQL = os.environ.get("PSQL", "/opt/homebrew/opt/postgresql@16/bin/psql")
ADMIN_ROLE = "01JROLE00000000000000002"
# Throwaway accounts on a local stack: a fresh random credential per run (gitleaks scans CI).
PASSWORD = os.environ.get("SMOKE_PASSWORD") or f"Smk-{uuid.uuid4().hex}-Aa1"
PDF = b"%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n" + b"sample lab report " * 40 + b"\n%%EOF\n"


def check(response: httpx.Response, status: int = 200):
    if response.status_code != status:
        sys.exit(f"FAIL {response.request.method} {response.request.url} → {response.status_code} (expected {status}): {response.text}")
    if not response.content:
        return {}
    try:
        return response.json()
    except ValueError:
        return response


def psql(db: str, sql: str) -> str:
    return subprocess.run([PSQL, db, "-qtAc", sql], check=True, capture_output=True, text=True).stdout.strip()


def register(c: httpx.Client, label: str) -> tuple[dict, str, str]:
    email = f"{label}-{uuid.uuid4().hex[:8]}@example.com"
    tokens = check(c.post(f"{ID}/v1/auth/register", json={"identifier": email, "password": PASSWORD, "locale": "en"}), 201)
    payload = tokens["access_token"].split(".")[1]
    sub = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))["sub"]
    return {"Authorization": f"Bearer {tokens['access_token']}"}, sub, email


def key() -> dict:
    return {"Idempotency-Key": uuid.uuid4().hex}


def admin(c: httpx.Client) -> dict:
    _, _, email = register(c, "reviewer")
    psql(IDENTITY_DB, f"INSERT INTO user_roles (user_id, role_id) SELECT id, '{ADMIN_ROLE}' FROM users WHERE identifier = '{email}'")
    tokens = check(c.post(f"{ID}/v1/auth/login", json={"identifier": email, "password": PASSWORD}))
    return {"Authorization": f"Bearer {tokens['access_token']}"}


def practice(c: httpx.Client, staff: dict, *, name: str, label: str, facility_type: str, category: str) -> dict:
    """A verified practitioner, a verified facility with one branch, an approved affiliation and one offering."""
    owner, owner_id, _ = register(c, "practitioner")
    fac_admin, fac_admin_id, _ = register(c, "facilityadmin")
    provider = check(c.post(f"{PR}/v1/providers", json={"accept_content_license": True, "type": "doctor", "display_name": f"Dr. {name}", "specialties": [category], "languages": ["en"]}, headers=owner), 201)
    cred = check(c.post(f"{PR}/v1/providers/{provider['id']}/credentials", json={"kind": "professional_license", "issuing_authority": "DHA", "number": f"DHA-{uuid.uuid4().hex[:6]}", "valid_until": str(date.today() + timedelta(days=365))}, headers=owner), 201)
    check(c.post(f"{PR}/v1/providers/{provider['id']}/credentials/{cred['id']}/review", json={"decision": "verify"}, headers=staff))
    check(c.post(f"{PR}/v1/providers/{provider['id']}/status", json={"status": "active", "reason": "verified licence"}, headers=staff))
    facility = check(c.post(f"{PR}/v1/facilities", json={"accept_content_license": True, "type": facility_type, "name": f"{name} {label}", "license_authority": "DHA", "license_number": f"F-{uuid.uuid4().hex[:6]}"}, headers=fac_admin), 201)
    check(c.post(f"{PR}/v1/facilities/{facility['id']}/review", json={"decision": "verify"}, headers=staff))
    branch = check(c.post(f"{PR}/v1/facilities/{facility['id']}/branches", json={"name": "Main", "address_line": "1 Marina Walk", "city": "Dubai", "country": "AE", "timezone": "Asia/Dubai"}, headers=fac_admin), 201)
    check(c.put(f"{PR}/v1/branches/{branch['id']}/operating-hours", json={"windows": [{"weekday": d, "start": "06:00", "end": "23:00"} for d in range(7)]}, headers=fac_admin))
    aff = check(c.post(f"{PR}/v1/affiliations", json={"provider_id": provider["id"], "branch_id": branch["id"]}, headers=owner), 201)
    check(c.post(f"{PR}/v1/affiliations/{aff['id']}/decision", json={"decision": "approve"}, headers=fac_admin))
    offering = check(c.post(f"{PR}/v1/providers/{provider['id']}/services", json={"branch_id": branch["id"], "category": category, "name": f"{name} visit", "duration_minutes": 30, "buffer_minutes": 0, "price_type": "fixed", "professional_fee_minor": 30000, "facility_fee_minor": 10000}, headers=owner), 201)
    for weekday in range(7):
        check(c.post(f"{PR}/v1/providers/{provider['id']}/availability-rules", json={"branch_id": branch["id"], "weekday": weekday, "start": "07:00", "end": "22:00", "effective_from": str(date.today())}, headers=owner), 201)
    return {"owner": owner, "owner_id": owner_id, "admin": fac_admin, "admin_id": fac_admin_id, "provider": provider, "facility": facility, "offering": offering}


def wait(what: str, probe, seconds: float = 25):
    deadline = time.monotonic() + seconds
    while True:
        value = probe()
        if value:
            return value
        if time.monotonic() > deadline:
            sys.exit(f"FAIL {what} within {seconds}s (events not flowing?)")
        time.sleep(0.5)


def roadmap_steps(c: httpx.Client, journey_id: str, headers: dict) -> list[dict]:
    phases = check(c.get(f"{TE}/v1/journeys/{journey_id}/roadmap", headers=headers))["phases"]
    return [m for p in phases for m in p["milestones"]]


def step_by_id(c: httpx.Client, journey_id: str, headers: dict, milestone_id: str) -> dict:
    return next(m for m in roadmap_steps(c, journey_id, headers) if m["id"] == milestone_id)


def book_and_complete(c: httpx.Client, customer: dict, practice_: dict, milestone_id: str, hours_ago: int) -> str:
    """Customer books the practice's offering for the step; the practitioner confirms; the visit happens."""
    start = datetime.now(UTC) + timedelta(days=2)
    slots = check(c.get(f"{AP}/v1/services/{practice_['offering']['id']}/slots", params={"from": start.date().isoformat(), "to": (start + timedelta(days=2)).date().isoformat()}))["slots"]
    hold = check(c.post(f"{AP}/v1/appointments", json={"service_id": practice_["offering"]["id"], "scheduled_at": slots[0]["scheduled_at"], "milestone_id": milestone_id}, headers={**customer, **key()}), 201)
    check(c.post(f"{AP}/v1/appointments/{hold['id']}/status", json={"transition": "submit"}, headers=customer))
    check(c.post(f"{AP}/v1/appointments/{hold['id']}/status", json={"transition": "accept"}, headers=practice_["owner"]))
    # Dev stack only: the visit "took place" a few hours ago.
    psql(
        APPOINTMENT_DB,
        f"UPDATE appointments SET ends_at = now() - interval '{hours_ago} hours' + (ends_at - starts_at), "
        f"blocked_until = now() - interval '{hours_ago} hours' + (blocked_until - starts_at), "
        f"starts_at = now() - interval '{hours_ago} hours' WHERE id = '{hold['id']}'",
    )
    check(c.post(f"{AP}/v1/appointments/{hold['id']}/status", json={"transition": "complete"}, headers=practice_["owner"]))
    return hold["id"]


def inbox(c: httpx.Client, headers: dict) -> list[str]:
    return [n["template"] for n in check(c.get(f"{NO}/v1/notifications", params={"limit": 50}, headers=headers))["data"]]


def main() -> None:
    c = httpx.Client(timeout=20)
    staff = admin(c)
    customer, customer_id, email = register(c, "customer")
    print(f"customer {email}")

    journey = check(c.post(f"{TE}/v1/journeys", json={"user_id": customer_id, "primary_goals": ["preventive_checkup"]}, headers={**customer, **key()}), 201)
    assessment = check(c.post(f"{AS}/v1/assessments", json={"user_id": customer_id, "kind": "intake"}, headers={**customer, **key()}), 201)
    check(c.post(f"{AS}/v1/assessments/{assessment['id']}/submit", json={"responses": [{"question": "timeframe", "answer": "asap"}, {"question": "city", "answer": "dubai"}]}, headers={**customer, **key()}))
    consult = wait("consult stage opens", lambda: next((m for m in roadmap_steps(c, journey["id"], customer) if m["code"] == "consultation" and check(c.get(f"{TE}/v1/journeys/{customer_id}", headers=customer))["status"] == "active"), None))
    category = consult["service_category"]

    doctor = practice(c, staff, name="Consult", label="Clinic", facility_type="clinic", category=category)
    lab = practice(c, staff, name="Gulf", label="Lab", facility_type="diagnostic_center", category="laboratory")
    imaging = practice(c, staff, name="Bay", label="Imaging", facility_type="diagnostic_center", category="imaging")
    print(f"three verified practices: clinic, lab, imaging centre (consult category {category!r})")

    consult_appt = book_and_complete(c, customer, doctor, consult["id"], hours_ago=6)
    consult = wait("consultation completes from appointment.completed", lambda: (s := step_by_id(c, journey["id"], customer, consult["id"]))["status"] == "completed" and s)
    assert consult["provider_id"] == doctor["provider"]["id"] and consult["facility_id"] == doctor["facility"]["id"], consult
    print(f"consult {consult_appt[:8]}… completed; step records provider + facility")

    # The doctor refers to the lab, and to imaging that waits for the lab.
    lab_ref = check(c.post(f"{TE}/v1/referrals", json={"source_milestone_id": consult["id"], "recipient_type": "facility", "recipient_id": lab["facility"]["id"], "service_category": "lab", "note": "Bring your Emirates ID"}, headers={**doctor["owner"], "Idempotency-Key": "lab-" + journey["id"]}), 201)
    replay = check(c.post(f"{TE}/v1/referrals", json={"source_milestone_id": consult["id"], "recipient_type": "facility", "recipient_id": lab["facility"]["id"], "service_category": "lab", "note": "Bring your Emirates ID"}, headers={**doctor["owner"], "Idempotency-Key": "lab-" + journey["id"]}), 201)
    assert replay["id"] == lab_ref["id"], "idempotent create"
    img_ref = check(c.post(f"{TE}/v1/referrals", json={"source_milestone_id": consult["id"], "recipient_type": "facility", "recipient_id": imaging["facility"]["id"], "service_category": "imaging", "depends_on_milestone_id": lab_ref["step"]["milestone_id"]}, headers={**doctor["owner"], **key()}), 201)
    assert img_ref["step"]["care_state"] == "locked", img_ref
    print(f"referred: lab {lab_ref['status']}, imaging {img_ref['step']['care_state']} (waits for lab)")

    # Only the parties see a referral; a removed clinic member loses access at once.
    stranger, _, _ = register(c, "stranger")
    check(c.get(f"{TE}/v1/referrals/{lab_ref['id']}", headers=stranger), 404)
    nurse, nurse_id, _ = register(c, "labnurse")
    check(c.post(f"{PR}/v1/facilities/{lab['facility']['id']}/staff", json={"user_id": nurse_id, "role": "scheduler"}, headers=lab["admin"]), 201)
    assert [r["id"] for r in check(c.get(f"{TE}/v1/referrals", params={"view": "incoming"}, headers=nurse))["data"]] == [lab_ref["id"]]
    check(c.delete(f"{PR}/v1/facilities/{lab['facility']['id']}/staff/{nurse_id}", headers=lab["admin"]), 204)
    check(c.get(f"{TE}/v1/referrals/{lab_ref['id']}", headers=nurse), 404)
    # Notification recipients follow catalog.facility_staff_changed asynchronously; wait until the
    # removal is applied before the next referral changes (access above is refused immediately).
    wait("notification-service drops the removed member", lambda: psql(NOTIFICATION_DB, f"SELECT count(*) FROM recipient_links WHERE user_id = '{nurse_id}'") == "0")
    print("stranger 404; lab scheduler sees it, then loses access when removed from the lab")

    summary = check(c.get(f"{TE}/v1/referrals/summary", params={"facility_id": lab["facility"]["id"]}, headers=lab["admin"]))
    assert summary["incoming_needs_action"] == 1, summary
    check(c.post(f"{TE}/v1/referrals/{lab_ref['id']}/recipient-decision", json={"decision": "accept"}, headers=lab["admin"]))
    actions = check(c.get(f"{TE}/v1/journeys/{journey['id']}/next-actions", headers=customer))
    assert actions[0]["action_type"] == "review_referral", actions
    for ref in (lab_ref, img_ref):
        accepted = check(c.post(f"{TE}/v1/referrals/{ref['id']}/customer-decision", json={"decision": "accept"}, headers={**customer, **key()}))
        assert accepted["status"] == "accepted"
    print("lab accepted the referral; customer accepted both (one tap each)")

    lab_appt = book_and_complete(c, customer, lab, lab_ref["step"]["milestone_id"], hours_ago=3)
    wait("lab referral completes", lambda: check(c.get(f"{TE}/v1/referrals/{lab_ref['id']}", headers=customer))["status"] == "completed")
    unlocked = wait("imaging unlocks", lambda: (s := step_by_id(c, journey["id"], customer, img_ref["step"]["milestone_id"]))["status"] == "pending" and s)
    assert unlocked["care_state"] == "referred" and unlocked["unlocked_at"], unlocked
    history = [h["action"] for h in check(c.get(f"{TE}/v1/referrals/{lab_ref['id']}", headers=doctor["owner"]))["history"]]
    assert history == ["created", "recipient_accepted", "customer_accepted", "booked", "completed"], history
    print(f"lab visit {lab_appt[:8]}… booked → completed; imaging step unlocked by the event; audit: {' → '.join(history)}")

    # Consent-linked sharing: the customer explicitly shares one record with the imaging centre.
    record = check(c.post(f"{PF}/v1/records", headers={**customer, **key()}, data={"title": "Lab report", "type": "lab_result", "document_date": str(date.today())}, files={"file": ("lab.pdf", PDF, "application/pdf")}), 201)
    check(c.get(f"{PF}/v1/records/{record['id']}/content", headers=imaging["admin"]), 404)
    # A grant made for another practice cannot be linked to this referral.
    other = check(c.post(f"{PF}/v1/record-grants", json={"grantee_type": "facility", "grantee_id": lab["facility"]["id"], "record_ids": [record["id"]], "purpose": "consultation", "expires_in_days": 1}, headers={**customer, **key()}), 201)
    assert check(c.post(f"{TE}/v1/referrals/{img_ref['id']}/shares", json={"grant_id": other["id"]}, headers={**customer, **key()}), 422)["errors"][0]["code"] == "grant_mismatch"
    check(c.post(f"{PF}/v1/record-grants/{other['id']}/revoke", json={}, headers=customer))
    grant = check(c.post(f"{PF}/v1/record-grants", json={"grantee_type": "facility", "grantee_id": imaging["facility"]["id"], "record_ids": [record["id"]], "purpose": "consultation", "expires_in_days": 7}, headers={**customer, **key()}), 201)
    linked = check(c.post(f"{TE}/v1/referrals/{img_ref['id']}/shares", json={"grant_id": grant["id"]}, headers={**customer, **key()}))
    assert linked["shared_grant_ids"] == [grant["id"]]
    assert check(c.get(f"{TE}/v1/referrals/{img_ref['id']}", headers=imaging["admin"]))["shared_grant_ids"] == [grant["id"]]
    assert check(c.get(f"{PF}/v1/records/{record['id']}/content", headers=imaging["admin"])).content == PDF
    print("a grant for another practice is refused (422 grant_mismatch)")
    print(f"customer shared 1 record with the imaging centre until {grant['expires_at'][:10]}; the centre can read it")
    check(c.post(f"{PF}/v1/record-grants/{grant['id']}/revoke", json={}, headers=customer))
    check(c.get(f"{PF}/v1/records/{record['id']}/content", headers=imaging["admin"]), 403)
    print("customer revoked the grant → the centre is refused")

    # Notifications reached the right parties.
    def has(headers: dict, template: str) -> bool:
        return template in inbox(c, headers)

    wait("customer notified of the referral", lambda: has(customer, "journey.referral_new"))
    wait("customer told imaging is ready", lambda: has(customer, "journey.step_unlocked"))
    wait("lab told of the incoming referral", lambda: has(lab["admin"], "journey.referral_received"))
    wait("doctor told the customer accepted", lambda: has(doctor["owner"], "journey.referral_updated"))
    wait("imaging told records were shared", lambda: has(imaging["admin"], "journey.referral_records_shared"))
    assert not has(nurse, "journey.referral_updated"), "removed member still notified"
    print("notifications: customer, referring doctor, lab and imaging centre each got theirs; removed member none")

    doctor_summary = check(c.get(f"{TE}/v1/referrals/summary", params={"provider_id": doctor["provider"]["id"]}, headers=doctor["owner"]))
    print(f"doctor dashboard: {doctor_summary}")
    assert doctor_summary["outgoing_open"] == 1 and doctor_summary["follow_ups_due"] >= 1
    print("PASS care orchestration end to end")


if __name__ == "__main__":
    main()
