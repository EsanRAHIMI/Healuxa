"""End-to-end password reset smoke against a local stack (identity + notification, EMAIL_DRIVER=log).

register → ask for a reset (and for an unknown address: same answer) → notification-service's log
driver "sends" the email into LOG_DRIVER_CAPTURE_DIR → read the link there (never from logs) →
the inbox stays empty → set a new password → the link cannot be reused → the old password and the
old refresh token fail, the new password works. Finally checks that neither service log contains the
token or the address. Passwords and addresses are random per run.

Usage: python scripts/smoke/password_reset_e2e.py
  env: IDENTITY, NOTIFICATION (base URLs), MAIL_DIR (the notification-service LOG_DRIVER_CAPTURE_DIR),
       LOGS (optional, comma-separated service log files to scan).
Dev stacks only: LOG_DRIVER_CAPTURE_DIR is refused when APP_ENV is production or staging.
"""

from __future__ import annotations

import base64
import json
import os
import re
import secrets
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

IDENTITY = os.environ.get("IDENTITY", "http://127.0.0.1:8951")
NOTIFICATION = os.environ.get("NOTIFICATION", "http://127.0.0.1:8952")
MAIL_DIR = Path(os.environ["MAIL_DIR"])
LOGS = [Path(p) for p in os.environ.get("LOGS", "").split(",") if p]
LINK = re.compile(r"/(en|ar|fa)/reset-password\?token=([A-Za-z0-9_-]{20,128})")


def call(method: str, url: str, body: dict | None = None, token: str | None = None) -> tuple[int, dict | None]:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=10) as res:
            raw = res.read()
            return res.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as err:
        raw = err.read()
        return err.code, json.loads(raw) if raw else None


def check(label: str, ok: bool) -> None:
    print(("PASS " if ok else "FAIL ") + label)
    if not ok:
        sys.exit(1)


def subject(access_token: str) -> str:
    payload = access_token.split(".")[1]
    return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))["sub"]


def wait_for_mail(user_id: str, timeout: float = 20.0) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        for path in MAIL_DIR.glob("*.json"):
            record = json.loads(path.read_text())
            if record["user_id"] == user_id:
                return record
        time.sleep(0.5)
    raise SystemExit("FAIL no reset email captured")


def main() -> None:
    email = f"reset-smoke-{secrets.token_hex(6)}@example.com"
    old_password, new_password = secrets.token_urlsafe(14), secrets.token_urlsafe(14)

    status, tokens = call("POST", f"{IDENTITY}/v1/auth/register", {"identifier": email, "password": old_password, "locale": "fa"})
    check("register", status == 201)
    user_id = subject(tokens["access_token"])

    status_known, body_known = call("POST", f"{IDENTITY}/v1/auth/password-reset", {"identifier": email, "locale": "fa"})
    status_unknown, body_unknown = call(
        "POST", f"{IDENTITY}/v1/auth/password-reset", {"identifier": f"nobody-{secrets.token_hex(6)}@example.com"}
    )
    check("reset request answers 202 with no body, known or unknown", (status_known, body_known) == (status_unknown, body_unknown) == (202, None))

    mail = wait_for_mail(user_id)
    match = LINK.search(mail["body"])
    check("email captured by the log driver with a localised link", mail["channel"] == "email" and match is not None and match.group(1) == "fa")
    reset_token = match.group(2)
    print(f"     subject: {mail['title']!r}  link: …/{match.group(1)}/reset-password?token=<{len(reset_token)} chars>")

    status, inbox = call("GET", f"{NOTIFICATION}/v1/notifications", token=tokens["access_token"])
    check("inbox does not show the reset email", status == 200 and inbox["data"] == [])

    status, _ = call("POST", f"{IDENTITY}/v1/auth/password-reset/confirm", {"token": reset_token, "password": "short"})
    check("new password follows the registration policy (422)", status == 422)
    status, _ = call("POST", f"{IDENTITY}/v1/auth/password-reset/confirm", {"token": reset_token, "password": new_password})
    check("confirm with the token (204)", status == 204)
    status, body = call("POST", f"{IDENTITY}/v1/auth/password-reset/confirm", {"token": reset_token, "password": secrets.token_urlsafe(14)})
    check("token is single use (422 unprocessable)", status == 422 and body["code"] == "unprocessable")

    status, _ = call("POST", f"{IDENTITY}/v1/auth/login", {"identifier": email, "password": old_password})
    check("old password fails (401)", status == 401)
    status, _ = call("POST", f"{IDENTITY}/v1/auth/refresh", {"refresh_token": tokens["refresh_token"]})
    check("session from before the reset is revoked (refresh 401)", status == 401)
    status, _ = call("POST", f"{IDENTITY}/v1/auth/login", {"identifier": email, "password": new_password})
    check("new password signs in (200)", status == 200)

    for log in LOGS:
        text = log.read_text(errors="replace")
        check(f"{log.name} never contains the token, the address or a password",
              reset_token not in text and email not in text and old_password not in text and new_password not in text)
    print("password reset e2e: all checks passed")


if __name__ == "__main__":
    main()
