import asyncio
import json
import os

import httpx
import pytest

import upload_post as up


def test_drive_url_langsung():
    assert up.drive_url_langsung("https://drive.google.com/file/d/ABC_12-x/view?usp=sharing") == \
        "https://drive.google.com/uc?export=download&id=ABC_12-x"
    assert up.drive_url_langsung("https://drive.google.com/open?id=XYZ") == \
        "https://drive.google.com/uc?export=download&id=XYZ"
    assert up.drive_url_langsung("https://cdn.example.com/v.mp4") == "https://cdn.example.com/v.mp4"
    assert up.drive_url_langsung("") == ""


def test_waktu_jadwal():
    assert up.waktu_jadwal("2026-12-20", "19:00") == "2026-12-20T19:00:00"
    assert up.waktu_jadwal("2026-12-20", "") == "2026-12-20T09:00:00"
    with pytest.raises(ValueError):
        up.waktu_jadwal("20-12-2026", "19:00")


def test_platform_map():
    assert up.PLATFORM_UP["IG"] == "instagram"
    assert up.PLATFORM_UP["TIKTOK"] == "tiktok"
    assert up.PLATFORM_UP["SHORT"] == up.PLATFORM_UP["YT"] == "youtube"
    assert up.PLATFORM_UP["THREADS"] == "threads"
    assert "tiktok" in up.VIDEO_PLATFORMS


def test_konfigurasi_dari_env(monkeypatch):
    monkeypatch.delenv("UPLOADPOST_API_KEY", raising=False)
    monkeypatch.delenv("UPLOADPOST_PROFILE", raising=False)
    assert up.siap() is False
    monkeypatch.setenv("UPLOADPOST_API_KEY", "k")
    monkeypatch.setenv("UPLOADPOST_PROFILE", "ruangsanad")
    assert up.siap() is True
    assert up.konfigurasi()["tz"] == "Asia/Jakarta"


def _klien(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def test_kirim_video_sekarang_dan_terjadwal(monkeypatch):
    monkeypatch.setenv("UPLOADPOST_API_KEY", "SECRET")
    catatan = []

    def handler(req: httpx.Request):
        catatan.append((req.method, req.url.path, req.headers.get("authorization"), json.loads(req.content)))
        return httpx.Response(200, json={"success": True, "request_id": "r1", "job_id": None})

    async def main():
        async with _klien(handler) as c:
            await up.kirim_video(c, profil="ruangsanad", platform="instagram", judul="Hukum Idgham",
                                 video_url="https://drive.google.com/uc?export=download&id=A")
            await up.kirim_video(c, profil="ruangsanad", platform="tiktok", judul="x",
                                 video_url="https://cdn/v.mp4", jadwal="2026-12-20T19:00:00", zona="Asia/Jakarta")
    asyncio.run(main())
    (m1, p1, a1, b1), (m2, p2, a2, b2) = catatan
    assert m1 == m2 == "POST" and p1 == p2 == "/api/upload"
    assert a1 == a2 == "Apikey SECRET"
    assert b1["platform"] == ["instagram"] and "scheduled_date" not in b1
    assert b2["scheduled_date"] == "2026-12-20T19:00:00" and b2["timezone"] == "Asia/Jakarta"


def test_error_dibungkus(monkeypatch):
    monkeypatch.setenv("UPLOADPOST_API_KEY", "SECRET")

    def handler(req):
        return httpx.Response(403, json={"message": "unaudited client can only post to private accounts"})

    async def main():
        async with _klien(handler) as c:
            with pytest.raises(up.UploadPostError) as e:
                await up.kirim_video(c, profil="p", platform="tiktok", judul="x", video_url="https://a/b.mp4")
            assert e.value.status == 403 and "private" in e.value.detail
    asyncio.run(main())


def test_status_dan_ringkasan(monkeypatch):
    monkeypatch.setenv("UPLOADPOST_API_KEY", "SECRET")

    def handler(req):
        assert req.url.params["request_id"] == "r1"
        return httpx.Response(200, json={"request_id": "r1", "status": "completed", "completed": 1, "total": 1,
                                         "results": [{"platform": "instagram", "success": True,
                                                      "post_url": "https://instagram.com/p/1", "message": "ok"}]})

    async def main():
        async with _klien(handler) as c:
            r = await up.status(c, request_id="r1")
            return up.ringkas_hasil(r)
    s = asyncio.run(main())
    assert s["status"] == "completed" and s["results"][0]["post_url"] == "https://instagram.com/p/1"


def test_jadwal_sudah_lewat():
    assert up.jadwal_sudah_lewat("2000-01-01", "09:00") is True
    assert up.jadwal_sudah_lewat("2099-01-01", "09:00") is False
