"""Klien Upload-Post (API pihak ketiga untuk posting ke TikTok, Instagram, YouTube, Threads, dll.).

Dokumentasi: https://docs.upload-post.com  (base: https://api.upload-post.com/api)
Autentikasi : header `Authorization: Apikey <KEY>`.
Konfigurasi (env, diisi di .env server — JANGAN ditulis di kode/chat):
  UPLOADPOST_API_KEY   kunci API
  UPLOADPOST_PROFILE   username profil Upload-Post (satu profil = satu brand, berisi akun tiap platform)
  UPLOADPOST_TZ        zona waktu jadwal (default Asia/Jakarta)

Modul ini tidak menyentuh database; semua fungsi murni / HTTP sehingga bisa diuji tanpa server.
"""
import os
import re
from datetime import datetime
from typing import Dict, List, Optional
from urllib.parse import parse_qs, urlparse

import httpx

BASE_URL = os.environ.get("UPLOADPOST_BASE_URL", "https://api.upload-post.com/api")
TIMEOUT = 60.0

# Platform internal (konten.py) -> platform Upload-Post.
PLATFORM_UP = {"IG": "instagram", "TIKTOK": "tiktok", "SHORT": "youtube", "YT": "youtube", "THREADS": "threads"}
# Dukungan per jenis media (sesuai spesifikasi Upload-Post).
VIDEO_PLATFORMS = {"tiktok", "instagram", "youtube", "threads", "facebook", "linkedin", "x", "bluesky", "pinterest"}
TEXT_PLATFORMS = {"threads", "x", "linkedin", "facebook", "bluesky"}


class UploadPostError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(f"Upload-Post {status}: {detail}")
        self.status = status
        self.detail = detail


def konfigurasi() -> Dict[str, Optional[str]]:
    return {"api_key": os.environ.get("UPLOADPOST_API_KEY") or None,
            "profile": os.environ.get("UPLOADPOST_PROFILE") or None,
            "tz": os.environ.get("UPLOADPOST_TZ") or "Asia/Jakarta"}


def siap() -> bool:
    k = konfigurasi()
    return bool(k["api_key"] and k["profile"])


def drive_url_langsung(url: str) -> str:
    """Ubah link Google Drive berbagi menjadi link unduh langsung (syarat Upload-Post: URL publik).
    Berlaku untuk file yang dibagikan 'Anyone with the link'. Link lain dikembalikan apa adanya."""
    if not url:
        return url
    m = re.search(r"drive\.google\.com/file/d/([A-Za-z0-9_-]+)", url)
    if m:
        return f"https://drive.google.com/uc?export=download&id={m.group(1)}"
    m = re.search(r"drive\.google\.com/open", url)
    if m:
        q = parse_qs(urlparse(url).query)
        if q.get("id"):
            return f"https://drive.google.com/uc?export=download&id={q['id'][0]}"
    return url


def waktu_jadwal(tanggal: str, jam: str) -> str:
    """Format `scheduled_date` tanpa offset (zona dikirim terpisah lewat field timezone)."""
    datetime.strptime(tanggal, "%Y-%m-%d")
    return f"{tanggal}T{(jam or '09:00')}:00"


def jadwal_sudah_lewat(tanggal: str, jam: str, zona: str = "Asia/Jakarta") -> bool:
    """True bila jam posting (dalam zona `zona`) sudah lewat. Upload-Post hanya menerima jadwal di masa depan."""
    from zoneinfo import ZoneInfo
    waktu = datetime.strptime(f"{tanggal} {jam or '09:00'}", "%Y-%m-%d %H:%M").replace(tzinfo=ZoneInfo(zona))
    return waktu <= datetime.now(ZoneInfo(zona))


def _headers(api_key: str) -> Dict[str, str]:
    return {"Authorization": f"Apikey {api_key}"}


async def _kirim(client: httpx.AsyncClient, metode: str, path: str, api_key: str, **kw) -> dict:
    r = await client.request(metode, f"{BASE_URL}{path}", headers=_headers(api_key), **kw)
    if r.status_code >= 400:
        try:
            detail = r.json().get("message") or r.text
        except ValueError:
            detail = r.text
        raise UploadPostError(r.status_code, str(detail)[:500])
    return r.json() if r.content else {}


async def kirim_video(client: httpx.AsyncClient, *, profil: str, platform: str, judul: str, video_url: str,
                      jadwal: Optional[str] = None, zona: str = "Asia/Jakarta", deskripsi: str = "") -> dict:
    """Posting video ke satu platform. jadwal = 'YYYY-MM-DDTHH:MM:SS' (zona: `zona`) atau None = sekarang."""
    api_key = konfigurasi()["api_key"]
    body = {"user": profil, "platform": [platform], "title": judul[:2200], "video": video_url}
    if deskripsi:
        body["description"] = deskripsi[:2200]
    if jadwal:
        body["scheduled_date"] = jadwal
        body["timezone"] = zona
    return await _kirim(client, "POST", "/upload", api_key, json=body)


async def kirim_teks(client: httpx.AsyncClient, *, profil: str, platform: str, teks: str,
                     jadwal: Optional[str] = None, zona: str = "Asia/Jakarta") -> dict:
    api_key = konfigurasi()["api_key"]
    body = {"user": profil, "platform": [platform], "title": teks[:500]}
    if jadwal:
        body["scheduled_date"] = jadwal
        body["timezone"] = zona
    return await _kirim(client, "POST", "/upload_text", api_key, json=body)


async def status(client: httpx.AsyncClient, *, request_id: Optional[str] = None, job_id: Optional[str] = None) -> dict:
    api_key = konfigurasi()["api_key"]
    params = {k: v for k, v in (("request_id", request_id), ("job_id", job_id)) if v}
    return await _kirim(client, "GET", "/uploadposts/status", api_key, params=params)


async def batal_jadwal(client: httpx.AsyncClient, job_id: str) -> dict:
    api_key = konfigurasi()["api_key"]
    return await _kirim(client, "DELETE", f"/uploadposts/schedule/{job_id}", api_key)


def ringkas_hasil(resp: dict) -> dict:
    """Ambil informasi yang dibutuhkan dari respons upload/status."""
    hasil = []
    for r in resp.get("results") or []:
        hasil.append({"platform": r.get("platform"), "success": bool(r.get("success")),
                      "post_url": r.get("post_url"), "pesan": r.get("message") or ""})
    return {"request_id": resp.get("request_id"), "job_id": resp.get("job_id"),
            "status": resp.get("status"), "completed": resp.get("completed"), "total": resp.get("total"),
            "results": hasil}
