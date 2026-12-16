"""Alur OAuth lengkap (register -> authorize -> token -> refresh) memakai DB in-memory."""
import asyncio
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import pytest

pytest.importorskip("mongomock_motor")
from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

from mcp_oauth import PUBLIC_BASE, build_mcp_oauth_router, cari_token_akses  # noqa: E402

VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"  # contoh RFC 7636 Appendix B
CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"

REDIRECT = "https://claude.ai/api/mcp/auth_callback"


def _bangun():
    db = AsyncMongoMockClient()["test_oauth"]
    uid = "user-1"
    asyncio.run(db.users.insert_one({"user_id": uid, "status": "approved", "name": "Tester", "email": "t@x.id"}))

    async def get_user(request, _db):
        sid = request.cookies.get("session_token")
        if not sid:
            return None
        return await _db.users.find_one({"user_id": sid}, {"_id": 0})

    srv = SimpleNamespace(db=db, get_current_user_optional=get_user)
    app = FastAPI()
    app.include_router(build_mcp_oauth_router(srv))
    return app, db, uid


def _register(c):
    r = c.post("/api/mcp/oauth/register", json={"client_name": "Claude", "redirect_uris": [REDIRECT]})
    assert r.status_code == 201
    return r.json()["client_id"]


def _authorize(c, client_id, akses="read", challenge=CHALLENGE):
    q = {"response_type": "code", "client_id": client_id, "redirect_uri": REDIRECT,
         "code_challenge": challenge, "code_challenge_method": "S256", "state": "st1", "scope": "read write"}
    r = c.post("/api/mcp/oauth/authorize", data={**q, "akses": akses, "keputusan": "izinkan"},
                headers={"Origin": PUBLIC_BASE}, follow_redirects=False)
    assert r.status_code == 302, r.text
    back = parse_qs(urlparse(r.headers["location"]).query)
    assert back["state"] == ["st1"]
    return back["code"][0]


def _token(c, client_id, code, verifier=VERIFIER):
    return c.post("/api/mcp/oauth/token", data={"grant_type": "authorization_code", "code": code,
                  "redirect_uri": REDIRECT, "client_id": client_id, "code_verifier": verifier})


def test_alur_penuh_dan_token_dipakai_untuk_auth():
    app, db, uid = _bangun()
    c = TestClient(app, base_url=PUBLIC_BASE)
    c.cookies.set("session_token", uid)
    cid = _register(c)
    code = _authorize(c, cid, akses="write")
    r = _token(c, cid, code)
    assert r.status_code == 200, r.text
    tok = r.json()
    assert tok["token_type"] == "Bearer" and tok["scope"] == "write"
    doc = asyncio.run(cari_token_akses(db, tok["access_token"]))
    assert doc and doc["user_id"] == uid and doc["scope"] == "write"
    # token mentah tidak disimpan, hanya hash
    raw = str(asyncio.run(db.oauth_tokens.find_one({}, {"_id": 0})))
    assert tok["access_token"] not in raw and tok["refresh_token"] not in raw


def test_kode_sekali_pakai_dan_pkce_salah_ditolak():
    app, db, uid = _bangun()
    c = TestClient(app, base_url=PUBLIC_BASE)
    c.cookies.set("session_token", uid)
    cid = _register(c)
    code = _authorize(c, cid)
    assert _token(c, cid, code, verifier=VERIFIER + "x").status_code == 400
    # kode yang gagal PKCE belum hangus; yang berhasil lalu dipakai ulang harus ditolak
    assert _token(c, cid, code).status_code == 200
    assert _token(c, cid, code).status_code == 400


def test_refresh_token_dirotasi():
    app, db, uid = _bangun()
    c = TestClient(app, base_url=PUBLIC_BASE)
    c.cookies.set("session_token", uid)
    cid = _register(c)
    tok = _token(c, cid, _authorize(c, cid)).json()
    r = c.post("/api/mcp/oauth/token", data={"grant_type": "refresh_token", "refresh_token": tok["refresh_token"], "client_id": cid})
    assert r.status_code == 200 and r.json()["refresh_token"] != tok["refresh_token"]
    again = c.post("/api/mcp/oauth/token", data={"grant_type": "refresh_token", "refresh_token": tok["refresh_token"], "client_id": cid})
    assert again.status_code == 400


def test_authorize_tanpa_login_mengarah_ke_halaman_login():
    app, db, uid = _bangun()
    c = TestClient(app, base_url=PUBLIC_BASE)
    cid = _register(c)
    r = c.get("/api/mcp/oauth/authorize", params={"response_type": "code", "client_id": cid, "redirect_uri": REDIRECT,
                                                 "code_challenge": CHALLENGE, "code_challenge_method": "S256"})
    assert r.status_code == 200 and "/login?next=" in r.text


def test_tolak_mengembalikan_access_denied():
    app, db, uid = _bangun()
    c = TestClient(app, base_url=PUBLIC_BASE)
    c.cookies.set("session_token", uid)
    cid = _register(c)
    q = {"response_type": "code", "client_id": cid, "redirect_uri": REDIRECT, "code_challenge": CHALLENGE,
         "code_challenge_method": "S256", "state": "s2"}
    r = c.post("/api/mcp/oauth/authorize", data={**q, "keputusan": "tolak"}, headers={"Origin": PUBLIC_BASE}, follow_redirects=False)
    assert "error=access_denied" in r.headers["location"]
