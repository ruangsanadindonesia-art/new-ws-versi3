"""OAuth 2.1 untuk konektor MCP (Claude web & Claude Desktop).

Claude tidak bisa mengirim header `Authorization: Bearer <kunci>` dari form konektornya. Yang didukung adalah
alur OAuth standar MCP (spesifikasi MCP 2025-06-18):
  1. POST /api/mcp tanpa token  -> 401 + WWW-Authenticate berisi resource_metadata
  2. GET  /.well-known/oauth-protected-resource/api/mcp      (RFC 9728)
  3. GET  /.well-known/oauth-authorization-server            (RFC 8414)
  4. POST /api/mcp/oauth/register                            (RFC 7591, registrasi klien dinamis)
  5. GET  /api/mcp/oauth/authorize  -> pengguna login & menyetujui (PKCE S256)
  6. POST /api/mcp/oauth/token      -> access token (+ refresh token)
Access token dipakai sebagai `Authorization: Bearer ...` ke /api/mcp (lihat agent_mcp._auth).

Token disimpan dalam bentuk hash SHA-256. Akses yang diberikan mengikuti pilihan pengguna di layar persetujuan:
"read" (baca saja) atau "write" (baca + tulis). Aturan RBAC/RACI tetap berlaku karena memakai user yang sama.
"""
import base64
import hashlib
import html
import secrets
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional
from urllib.parse import quote, urlencode, urlparse

from fastapi import APIRouter, Form, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse

PUBLIC_BASE = "https://workspace.ruangsanad.com"
RESOURCE_PATH = "/api/mcp"
ACCESS_DAYS = 30
REFRESH_DAYS = 90
CODE_MINUTES = 5
SCOPES = ("read", "write")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def sha256_hex(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


# ------------------------------------------------------------------ logika murni (mudah diuji)
def pkce_cocok(code_verifier: str, code_challenge: str) -> bool:
    """PKCE S256: BASE64URL(SHA256(verifier)) == challenge, tanpa padding."""
    if not code_verifier or not code_challenge or not (43 <= len(code_verifier) <= 128):
        return False
    digest = hashlib.sha256(code_verifier.encode()).digest()
    calc = base64.urlsafe_b64encode(digest).decode().rstrip("=")
    return secrets.compare_digest(calc, code_challenge)


def redirect_uri_valid(uri: str) -> bool:
    """Terima https apa pun, serta http hanya untuk loopback (klien desktop lokal)."""
    try:
        u = urlparse(uri)
    except ValueError:
        return False
    if u.fragment:
        return False
    if u.scheme == "https" and u.netloc:
        return True
    if u.scheme == "http" and u.hostname in ("localhost", "127.0.0.1", "::1"):
        return True
    return False


def metadata_resource(base: str = PUBLIC_BASE) -> dict:
    return {
        "resource": f"{base}{RESOURCE_PATH}",
        "authorization_servers": [base],
        "bearer_methods_supported": ["header"],
        "scopes_supported": list(SCOPES),
        "resource_name": "Workspace Ruang Sanad",
    }


def metadata_authorization_server(base: str = PUBLIC_BASE) -> dict:
    return {
        "issuer": base,
        "authorization_endpoint": f"{base}/api/mcp/oauth/authorize",
        "token_endpoint": f"{base}/api/mcp/oauth/token",
        "registration_endpoint": f"{base}/api/mcp/oauth/register",
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": list(SCOPES),
    }


def www_authenticate(base: str = PUBLIC_BASE) -> str:
    return f'Bearer resource_metadata="{base}/.well-known/oauth-protected-resource{RESOURCE_PATH}"'


def _pilih_scope(raw: Optional[str]) -> str:
    """Scope dari klien diabaikan bila tidak dikenal; default paling aman (read)."""
    parts = (raw or "").split()
    return "write" if "write" in parts else "read"


def _halaman(judul: str, isi: str) -> HTMLResponse:
    return HTMLResponse(f"""<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{html.escape(judul)}</title>
<style>
body{{margin:0;font-family:Inter,system-ui,sans-serif;background:#f8faf9;color:#0f172a;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px}}
.card{{background:#fff;border-radius:16px;box-shadow:0 1px 3px rgba(0,0,0,.08);padding:24px;max-width:440px;width:100%}}
h1{{font-size:20px;margin:0 0 8px}} p{{font-size:14px;line-height:1.6;color:#334155}}
.btn{{display:block;width:100%;text-align:center;border:0;border-radius:10px;padding:12px;font-size:15px;font-weight:600;cursor:pointer;text-decoration:none;box-sizing:border-box}}
.primer{{background:#059669;color:#fff}} .sekunder{{background:#f1f5f9;color:#334155}}
label.opsi{{display:flex;gap:10px;align-items:flex-start;border:1px solid #e2e8f0;border-radius:12px;padding:12px;margin:8px 0;cursor:pointer}}
.kecil{{font-size:12px;color:#64748b}}
</style></head><body><div class="card">{isi}</div></body></html>""")


def build_mcp_oauth_router(srv) -> APIRouter:
    db = srv.db
    get_current_user_optional = srv.get_current_user_optional
    router = APIRouter()

    async def _user_sesi(request: Request) -> Optional[dict]:
        u = await get_current_user_optional(request, db)
        if not u or u.get("status") != "approved":
            return None
        return u

    async def _klien_valid(client_id: str, redirect_uri: str) -> Optional[dict]:
        c = await db.oauth_clients.find_one({"client_id": client_id}, {"_id": 0})
        if not c or redirect_uri not in c.get("redirect_uris", []):
            return None
        return c

    # ------------------------------------------------------------ metadata (well-known)
    @router.get("/.well-known/oauth-protected-resource")
    @router.get("/.well-known/oauth-protected-resource/api/mcp")
    async def protected_resource():
        return JSONResponse(metadata_resource(), headers={"Cache-Control": "no-store"})

    @router.get("/.well-known/oauth-authorization-server")
    async def authorization_server():
        return JSONResponse(metadata_authorization_server(), headers={"Cache-Control": "no-store"})

    # ------------------------------------------------------------ registrasi klien (RFC 7591)
    @router.post("/api/mcp/oauth/register")
    async def register(request: Request):
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "invalid_client_metadata", "error_description": "JSON tidak valid"}, status_code=400)
        uris = body.get("redirect_uris") or []
        if not isinstance(uris, list) or not uris or not all(isinstance(u, str) and redirect_uri_valid(u) for u in uris):
            return JSONResponse({"error": "invalid_redirect_uri", "error_description": "redirect_uris harus https (atau http loopback)."}, status_code=400)
        client_id = secrets.token_urlsafe(24)
        doc = {"client_id": client_id, "client_name": str(body.get("client_name") or "MCP client")[:120],
               "redirect_uris": uris, "created_at": _now()}
        await db.oauth_clients.insert_one(dict(doc))
        return JSONResponse({
            "client_id": client_id,
            "client_id_issued_at": int(doc["created_at"].timestamp()),
            "client_name": doc["client_name"],
            "redirect_uris": uris,
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
        }, status_code=201)

    # ------------------------------------------------------------ authorize (login + persetujuan)
    def _params_dari(q) -> dict:
        return {k: q.get(k, "") for k in ("client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "response_type")}

    async def _validasi(p: dict):
        if p["response_type"] != "code":
            return None, "unsupported_response_type"
        if p["code_challenge_method"] != "S256" or not p["code_challenge"]:
            return None, "invalid_request"
        klien = await _klien_valid(p["client_id"], p["redirect_uri"])
        if not klien:
            return None, "unauthorized_client"
        return klien, None

    @router.get("/api/mcp/oauth/authorize")
    async def authorize_get(request: Request):
        p = _params_dari(request.query_params)
        klien, err = await _validasi(p)
        if err:
            return _halaman("Permintaan tidak valid", f"<h1>Permintaan tidak valid</h1><p>Kode: {html.escape(err)}. Coba hubungkan ulang dari aplikasi Claude.</p>")
        user = await _user_sesi(request)
        if not user:
            nxt = f"{PUBLIC_BASE}/api/mcp/oauth/authorize?{urlencode(p)}"
            return _halaman("Masuk dulu", f"""<h1>Masuk ke Workspace</h1>
<p><b>{html.escape(klien['client_name'])}</b> meminta akses ke Workspace Ruang Sanad atas nama akun Anda.</p>
<a class="btn primer" href="/login?next={quote(nxt, safe='')}">Masuk</a>
<p class="kecil" style="margin-top:12px">Setelah masuk, Anda akan kembali ke halaman persetujuan ini.</p>""")
        scope_req = _pilih_scope(p["scope"])
        hidden = "".join(f'<input type="hidden" name="{k}" value="{html.escape(v)}">' for k, v in p.items())
        return _halaman("Izinkan akses", f"""<h1>Izinkan akses ke Workspace?</h1>
<p><b>{html.escape(klien['client_name'])}</b> akan bertindak atas nama <b>{html.escape(user.get('name') or user.get('email') or '')}</b>.
Akses mengikuti peran dan RACI Anda: agent tidak bisa menghapus, mengarsipkan, atau menyetujui hasil.</p>
<form method="post" action="/api/mcp/oauth/authorize">{hidden}
<label class="opsi"><input type="radio" name="akses" value="read" {'checked' if scope_req == 'read' else ''}>
<span><b>Baca saja</b><br><span class="kecil">Melihat tugas, perlu review, dan ringkasan.</span></span></label>
<label class="opsi"><input type="radio" name="akses" value="write" {'checked' if scope_req == 'write' else ''}>
<span><b>Baca + tulis</b><br><span class="kecil">Membuat tugas, mengubah status, mengisi hasil, dan berkomentar.</span></span></label>
<button class="btn primer" name="keputusan" value="izinkan" style="margin-top:12px">Izinkan</button>
<button class="btn sekunder" name="keputusan" value="tolak" style="margin-top:8px">Tolak</button>
</form>""")

    @router.post("/api/mcp/oauth/authorize")
    async def authorize_post(request: Request):
        form = await request.form()
        # CSRF: formulir hanya boleh dikirim dari halaman workspace sendiri.
        if request.headers.get("origin") != PUBLIC_BASE:
            return _halaman("Permintaan ditolak", "<h1>Permintaan ditolak</h1><p>Sumber permintaan tidak dikenali.</p>")
        p = {k: str(form.get(k, "")) for k in ("client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "response_type")}
        klien, err = await _validasi(p)
        if err:
            return _halaman("Permintaan tidak valid", f"<h1>Permintaan tidak valid</h1><p>Kode: {html.escape(err)}.</p>")
        user = await _user_sesi(request)
        if not user:
            return _halaman("Masuk dulu", "<h1>Sesi berakhir</h1><p>Masuk lagi lalu ulangi dari aplikasi Claude.</p>")
        if form.get("keputusan") != "izinkan":
            return RedirectResponse(_redirect_dengan(p["redirect_uri"], {"error": "access_denied", "state": p["state"]}), status_code=302)
        code = secrets.token_urlsafe(32)
        await db.oauth_codes.insert_one({
            "code_hash": sha256_hex(code), "client_id": p["client_id"], "redirect_uri": p["redirect_uri"],
            "code_challenge": p["code_challenge"], "user_id": user["user_id"],
            "scope": "write" if form.get("akses") == "write" else "read",
            "expires_at": _now() + timedelta(minutes=CODE_MINUTES), "used": False,
        })
        return RedirectResponse(_redirect_dengan(p["redirect_uri"], {"code": code, "state": p["state"]}), status_code=302)

    def _redirect_dengan(uri: str, extra: dict) -> str:
        sep = "&" if "?" in uri else "?"
        return uri + sep + urlencode({k: v for k, v in extra.items() if v})

    # ------------------------------------------------------------ token
    async def _terbitkan(client_id: str, user_id: str, scope: str) -> dict:
        access = secrets.token_urlsafe(32)
        refresh = secrets.token_urlsafe(32)
        await db.oauth_tokens.insert_one({
            "id": secrets.token_hex(8), "access_hash": sha256_hex(access), "refresh_hash": sha256_hex(refresh),
            "client_id": client_id, "user_id": user_id, "scope": scope,
            "access_expires_at": _now() + timedelta(days=ACCESS_DAYS),
            "refresh_expires_at": _now() + timedelta(days=REFRESH_DAYS),
            "revoked": False, "created_at": _now(),
        })
        return {"access_token": access, "token_type": "Bearer", "expires_in": ACCESS_DAYS * 86400,
                "refresh_token": refresh, "scope": scope}

    def _gagal(code: str, desk: str = "") -> JSONResponse:
        return JSONResponse({"error": code, "error_description": desk}, status_code=400, headers={"Cache-Control": "no-store"})

    @router.post("/api/mcp/oauth/token")
    async def token(request: Request, grant_type: str = Form(...), code: str = Form(""), redirect_uri: str = Form(""),
                    client_id: str = Form(""), code_verifier: str = Form(""), refresh_token: str = Form("")):
        if grant_type == "authorization_code":
            doc = await db.oauth_codes.find_one({"code_hash": sha256_hex(code)}, {"_id": 0})
            if not doc or doc.get("used"):
                return _gagal("invalid_grant", "Kode tidak valid atau sudah dipakai.")
            if doc["expires_at"].replace(tzinfo=timezone.utc) < _now():
                return _gagal("invalid_grant", "Kode sudah kedaluwarsa.")
            if doc["client_id"] != client_id or doc["redirect_uri"] != redirect_uri:
                return _gagal("invalid_grant", "client_id atau redirect_uri tidak cocok.")
            if not pkce_cocok(code_verifier, doc["code_challenge"]):
                return _gagal("invalid_grant", "PKCE tidak cocok.")
            res = await db.oauth_codes.update_one({"code_hash": doc["code_hash"], "used": False}, {"$set": {"used": True}})
            if res.modified_count != 1:
                return _gagal("invalid_grant", "Kode sudah dipakai.")
            tok = await _terbitkan(client_id, doc["user_id"], doc["scope"])
            return JSONResponse(tok, headers={"Cache-Control": "no-store"})

        if grant_type == "refresh_token":
            doc = await db.oauth_tokens.find_one({"refresh_hash": sha256_hex(refresh_token), "revoked": False}, {"_id": 0})
            if not doc or doc["refresh_expires_at"].replace(tzinfo=timezone.utc) < _now():
                return _gagal("invalid_grant", "Refresh token tidak valid.")
            if doc["client_id"] != client_id:
                return _gagal("invalid_grant", "client_id tidak cocok.")
            # Rotasi: refresh token lama langsung dicabut.
            await db.oauth_tokens.update_one({"id": doc["id"]}, {"$set": {"revoked": True}})
            tok = await _terbitkan(client_id, doc["user_id"], doc["scope"])
            return JSONResponse(tok, headers={"Cache-Control": "no-store"})

        return _gagal("unsupported_grant_type")

    return router


async def cari_token_akses(db, token: str) -> Optional[dict]:
    """Dipakai agent_mcp._auth: kembalikan dokumen token bila access token masih berlaku."""
    doc = await db.oauth_tokens.find_one({"access_hash": sha256_hex(token), "revoked": False}, {"_id": 0})
    if not doc:
        return None
    exp = doc["access_expires_at"]
    if exp.replace(tzinfo=timezone.utc) < _now():
        return None
    return doc
