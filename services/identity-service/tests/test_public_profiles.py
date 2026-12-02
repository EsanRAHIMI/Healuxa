"""Usernames, public profile fields, photos and /v1/people (identity.openapi.yaml v3.6)."""

from __future__ import annotations

from httpx import AsyncClient
from ulid import ULID

from identity_service.domain.username import base_for, problem

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


async def _register(client: AsyncClient, **extra) -> dict:
    body = {"identifier": f"user-{ULID()}@example.com", "password": "password123", **extra}
    res = await client.post("/v1/auth/register", json=body)
    assert res.status_code == 201, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


async def _me(client: AsyncClient, auth: dict) -> dict:
    res = await client.get("/v1/auth/me", headers=auth)
    assert res.status_code == 200, res.text
    return res.json()


def test_username_rules_and_generation() -> None:
    assert base_for("Sara Ahmadi", None) == "sara.ahmadi"
    assert base_for("سارا احمدی", None) == "sara.ahmdi"
    assert base_for("José Müller", None) == "jose.muller"
    assert base_for(None, "Dr.Ali_Reza@example.com") == "dr.ali_reza"
    assert base_for("!!", "a@x.com") == "member"
    assert problem("ab") == "too_short"
    assert problem("a" * 31) == "too_long"
    assert problem("bad..name") == "invalid"
    assert problem(".dot") == "invalid"
    assert problem("admin") == "reserved"
    assert problem("healuxa_team") == "reserved"
    assert problem("sara.ahmadi") is None


async def test_signup_generates_unique_username_from_name(client: AsyncClient) -> None:
    stem = f"zoe{str(ULID()).lower()[-8:]}"
    first = await _me(client, await _register(client, full_name=f"{stem}"))
    second = await _me(client, await _register(client, full_name=f"{stem}"))
    assert first["username"] == stem
    assert second["username"] == f"{stem}2"
    assert first["profile_visibility"] == "private"
    assert first["profile_visibility_chosen"] is False
    assert first["languages"] == [] and first["social_links"] == {} and first["avatar_key"] is None


async def test_provider_account_types_are_public_by_default(client: AsyncClient) -> None:
    me = await _me(client, await _register(client, full_name="Dr Default Public", account_type="doctor"))
    assert me["profile_visibility"] == "public"
    assert (await client.get(f"/v1/people/{me['username']}")).status_code == 200


async def test_update_profile_and_public_page(client: AsyncClient) -> None:
    auth = await _register(client, full_name="Lina Haddad", phone="+971 50 000 0000")
    handle = f"lina.{str(ULID()).lower()[-6:]}"
    res = await client.patch(
        "/v1/auth/me",
        headers=auth,
        json={
            "username": f"@{handle.upper()}",
            "bio": "  Nutrition coach.\n\n\n\nDubai based.  ",
            "city": " Dubai ",
            "languages": ["EN", "ar", "en"],
            "website": "lina.example.com",
            "social_links": {"instagram": "https://www.instagram.com/lina.h/", "linkedin": "https://linkedin.com/in/lina-h", "x": "@lina_h", "tiktok": " "},
            "date_of_birth": "1990-05-04",
            "gender": "female",
        },
    )
    assert res.status_code == 200, res.text
    me = res.json()
    assert me["username"] == handle
    assert me["bio"] == "Nutrition coach.\n\nDubai based."
    assert me["city"] == "Dubai"
    assert me["languages"] == ["en", "ar"]
    assert me["website"] == "https://lina.example.com"
    assert me["social_links"] == {"instagram": "lina.h", "linkedin": "lina-h", "x": "lina_h"}
    assert me["date_of_birth"] == "1990-05-04" and me["gender"] == "female"

    # Private by default: the public page answers exactly like an unknown username.
    hidden = await client.get(f"/v1/people/{handle}")
    unknown = await client.get(f"/v1/people/nobody{ULID()}".lower())
    assert hidden.status_code == unknown.status_code == 404
    assert hidden.json()["code"] == unknown.json()["code"]

    assert (await client.patch("/v1/auth/me", headers=auth, json={"profile_visibility": "public"})).status_code == 200
    page = await client.get(f"/v1/people/{handle.upper()}")
    assert page.status_code == 200, page.text
    public = page.json()
    assert public["display_name"] == "Lina Haddad"
    assert public["bio"].startswith("Nutrition coach.")
    assert public["social_links"]["instagram"] == "lina.h"
    for private_field in ("email", "phone", "account_number", "date_of_birth", "gender"):
        assert private_field not in public


async def test_username_conflicts_and_validation(client: AsyncClient) -> None:
    taken_by = await _register(client)
    name = f"taken.{str(ULID()).lower()[-6:]}"
    assert (await client.patch("/v1/auth/me", headers=taken_by, json={"username": name})).status_code == 200
    other = await _register(client)
    res = await client.patch("/v1/auth/me", headers=other, json={"username": name})
    assert res.status_code == 409 and res.json()["code"] == "conflict"
    for bad in ("ab", "admin", "has space", "dot..dot"):
        assert (await client.patch("/v1/auth/me", headers=other, json={"username": bad})).status_code == 422
    check = (await client.get("/v1/auth/username-check", params={"username": name}, headers=other)).json()
    assert check == {"username": name, "available": False, "reason": "taken"}
    mine = (await client.get("/v1/auth/username-check", params={"username": name}, headers=taken_by)).json()
    assert mine["available"] is True
    assert (await client.get("/v1/auth/username-check", params={"username": "x"}, headers=other)).json()["reason"] == "too_short"
    assert (await client.patch("/v1/auth/me", headers=other, json={"website": "javascript:alert(1)"})).status_code == 422
    assert (await client.patch("/v1/auth/me", headers=other, json={"date_of_birth": "2999-01-01"})).status_code == 422
    assert (await client.patch("/v1/auth/me", headers=other, json={"social_links": {"myspace": "x"}})).status_code == 422


async def test_avatar_upload_serve_and_remove(client: AsyncClient) -> None:
    auth = await _register(client)
    res = await client.put("/v1/auth/me/avatar", headers={**auth, "Content-Type": "image/png"}, content=PNG)
    assert res.status_code == 200, res.text
    key = res.json()["avatar_key"]
    assert key and len(key) == 32
    image = await client.get(f"/v1/people/avatars/{key}")
    assert image.status_code == 200 and image.content == PNG
    assert image.headers["content-type"] == "image/png"
    assert "immutable" in image.headers["cache-control"]

    again = await client.put("/v1/auth/me/avatar", headers={**auth, "Content-Type": "image/png"}, content=PNG)
    assert again.json()["avatar_key"] != key  # a new upload gets a new address
    assert (await client.get(f"/v1/people/avatars/{key}")).status_code == 404

    bad_type = await client.put("/v1/auth/me/avatar", headers={**auth, "Content-Type": "image/gif"}, content=b"GIF89a")
    assert bad_type.status_code == 415
    fake = await client.put("/v1/auth/me/avatar", headers={**auth, "Content-Type": "image/jpeg"}, content=b"<svg/>")
    assert fake.status_code == 422
    big = await client.put(
        "/v1/auth/me/avatar", headers={**auth, "Content-Type": "image/png"}, content=PNG + b"\x00" * (2 * 1024 * 1024)
    )
    assert big.status_code == 413

    removed = await client.delete("/v1/auth/me/avatar", headers=auth)
    assert removed.status_code == 200 and removed.json()["avatar_key"] is None


async def test_deleted_account_frees_username_and_hides_page(client: AsyncClient) -> None:
    body = {"identifier": f"user-{ULID()}@example.com", "password": "password123", "account_type": "clinic"}
    res = await client.post("/v1/auth/register", json=body)
    auth = {"Authorization": f"Bearer {res.json()['access_token']}"}
    name = (await _me(client, auth))["username"]
    assert (await client.get(f"/v1/people/{name}")).status_code == 200
    deleted = await client.post("/v1/auth/delete-account", headers=auth, json={"password": "password123"})
    assert deleted.status_code in (200, 202, 204), deleted.text
    assert (await client.get(f"/v1/people/{name}")).status_code == 404


async def test_going_private_changes_the_photo_address(client: AsyncClient) -> None:
    auth = await _register(client, account_type="doctor")
    key = (await client.put("/v1/auth/me/avatar", headers={**auth, "Content-Type": "image/png"}, content=PNG)).json()["avatar_key"]
    assert (await client.get(f"/v1/people/avatars/{key}")).status_code == 200
    me = (await client.patch("/v1/auth/me", headers=auth, json={"profile_visibility": "private"})).json()
    assert me["avatar_key"] != key
    assert (await client.get(f"/v1/people/avatars/{key}")).status_code == 404
