"""Monitoring amaliyah: haid/izin tidak dihitung sebagai 'diam', tren, tindak lanjut, pengingat, detail bulanan."""
import asyncio
from datetime import datetime, timedelta, timezone

import pytest

pytest.importorskip("mongomock_motor")
from fastapi import Depends, FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

from monitoring import build_monitoring_router  # noqa: E402

WIB = timezone(timedelta(hours=7))


async def _isi(db):
    await db.divisi.insert_one({"id": "d1", "nama": "Tim A", "urutan": 1})
    await db.anggota.insert_many([{"id": "a1", "nama": "Ana", "divisi_id": "d1"}, {"id": "a2", "nama": "Budi", "divisi_id": "d1"}])
    await db.users.insert_many([{"user_id": "u1", "anggota_id": "a1", "status": "approved"},
                                {"user_id": "u2", "anggota_id": "a2", "status": "approved"}])
    await db.amaliyah_items.insert_one({"id": "i1", "nama": "Tilawah", "target_metrik": "harian", "urutan": 1, "aktif": True})
    today = datetime.now(WIB).date()
    for n in range(7):
        await db.amaliyah_entries.insert_one({"user_id": "u1", "item_id": "i1", "tanggal": (today - timedelta(days=n)).isoformat(), "checked": True})


def _app(db):
    async def sekarang():
        return {"user_id": "spv", "role": "spv", "name": "SPV"}

    async def user_scope(user):
        return {"is_spv": True, "head_divisi_id": None, "anggota_id": None}

    app = FastAPI()
    app.include_router(build_monitoring_router(db, sekarang, user_scope))
    return app


def _hari(n):
    return (datetime.now(WIB).date() - timedelta(days=n)).isoformat()


def _cici(db, checked_days, haid_days=()):
    asyncio.run(db.anggota.insert_one({"id": "a3", "nama": "Cici", "divisi_id": "d1"}))
    asyncio.run(db.users.insert_one({"user_id": "u3", "anggota_id": "a3", "status": "approved", "jenis_kelamin": "P"}))
    for n in checked_days:
        asyncio.run(db.amaliyah_entries.insert_one({"user_id": "u3", "item_id": "i1", "tanggal": _hari(n), "checked": True}))
    for n in haid_days:
        asyncio.run(db.amaliyah_uzur.insert_one({"user_id": "u3", "tanggal": _hari(n)}))


def test_haid_tidak_dihitung_sebagai_diam():
    db = AsyncMongoMockClient()["t_haid1"]
    asyncio.run(_isi(db))
    # Cici terakhir check-in 5 hari lalu, lalu haid 4 hari terakhir → tidak 'diam'
    _cici(db, checked_days=[5], haid_days=[0, 1, 2, 3, 4])
    body = TestClient(_app(db)).get("/monitoring/amaliyah", params={"days": 7}).json()
    cici = next(o for o in body["orang"] if o["nama"] == "Cici")
    assert cici["diam_hari"] == 0
    assert cici["sedang_haid"] is True
    assert cici["belum_hari_ini"] is False
    radar = {r["nama"]: r for r in body["radar"]}
    assert "Cici" not in radar or "tidak check-in" not in (radar["Cici"]["alasan"] or "")
    assert body["ringkasan"]["sedang_haid"] == 1


def test_diam_tetap_dihitung_di_luar_haid():
    db = AsyncMongoMockClient()["t_haid2"]
    asyncio.run(_isi(db))
    # Cici terakhir 5 hari lalu, haid hanya 2 hari terakhir → 3 hari non-haid (hari 0 tidak masuk: haid) → diam 3
    _cici(db, checked_days=[5], haid_days=[0, 1])
    body = TestClient(_app(db)).get("/monitoring/amaliyah", params={"days": 7}).json()
    cici = next(o for o in body["orang"] if o["nama"] == "Cici")
    assert cici["diam_hari"] == 3
    assert any(r["nama"] == "Cici" and r["status"] == "NASEHAT" for r in body["radar"])


def test_tren_vs_periode_sebelumnya():
    db = AsyncMongoMockClient()["t_tren"]
    asyncio.run(_isi(db))
    # Ana: periode sebelumnya 7/7 (hari 7..13 lalu) → sekarang 7/7 → sama
    for n in range(7, 14):
        asyncio.run(db.amaliyah_entries.insert_one({"user_id": "u1", "item_id": "i1", "tanggal": _hari(n), "checked": True}))
    # Cici: sekarang 4/7 (hari 0,2,4,6), sebelumnya 7/7 → turun
    _cici(db, checked_days=[0, 2, 4, 6])
    for n in range(7, 14):
        asyncio.run(db.amaliyah_entries.insert_one({"user_id": "u3", "item_id": "i1", "tanggal": _hari(n), "checked": True}))
    body = TestClient(_app(db)).get("/monitoring/amaliyah", params={"days": 7}).json()
    ana = next(o for o in body["orang"] if o["nama"] == "Ana")
    cici = next(o for o in body["orang"] if o["nama"] == "Cici")
    assert ana["tren"] == "sama" and ana["pct_prev"] == 100
    assert cici["tren"] == "turun" and cici["pct_prev"] == 100 and cici["pct"] == 57


def test_izin_sakit_dikecualikan_dan_bisa_dihapus():
    db = AsyncMongoMockClient()["t_izin"]
    asyncio.run(_isi(db))
    c = TestClient(_app(db))
    r = c.put("/monitoring/amaliyah/izin", json={"user_id": "u2", "tanggal": _hari(0), "jenis": "sakit"})
    assert r.status_code == 200, r.text
    body = c.get("/monitoring/amaliyah", params={"days": 7}).json()
    budi = next(o for o in body["orang"] if o["nama"] == "Budi")
    assert budi["izin_hari_ini"] == "sakit"
    assert budi["belum_hari_ini"] is False
    assert body["ringkasan"]["izin"] == 1
    assert c.put("/monitoring/amaliyah/izin", json={"user_id": "u2", "tanggal": _hari(0), "jenis": None}).status_code == 200
    body = c.get("/monitoring/amaliyah", params={"days": 7}).json()
    assert next(o for o in body["orang"] if o["nama"] == "Budi")["izin_hari_ini"] is None
    assert c.put("/monitoring/amaliyah/izin", json={"user_id": "u2", "tanggal": _hari(0), "jenis": "lainnya"}).status_code == 400


def test_tindak_lanjut_dan_pengingat():
    db = AsyncMongoMockClient()["t_tl"]
    asyncio.run(_isi(db))
    c = TestClient(_app(db))
    r = c.post("/monitoring/amaliyah/tindak-lanjut", json={"anggota_id": "a2", "catatan": "sudah dinasihati"})
    assert r.status_code == 200, r.text
    assert c.post("/monitoring/amaliyah/tindak-lanjut", json={"anggota_id": "a2", "catatan": "   "}).status_code == 400
    body = c.get("/monitoring/amaliyah", params={"days": 7}).json()
    budi = next(o for o in body["orang"] if o["nama"] == "Budi")
    assert budi["tl_hari"] == 0 and budi["tl_catatan"] == "sudah dinasihati"
    radar = next(r for r in body["radar"] if r["nama"] == "Budi")
    assert radar["tl_hari"] == 0
    assert len(c.get("/monitoring/amaliyah/tindak-lanjut", params={"anggota_id": "a2"}).json()) == 1
    # pengingat: sekali per hari
    p1 = c.post("/monitoring/amaliyah/pengingat", json={"anggota_id": "a2"}).json()
    p2 = c.post("/monitoring/amaliyah/pengingat", json={"anggota_id": "a2"}).json()
    assert p1["sudah_dikirim_hari_ini"] is False and p2["sudah_dikirim_hari_ini"] is True
    assert asyncio.run(db.amaliyah_pengingat.count_documents({"user_id": "u2"})) == 1


def test_pengingat_ke_semua_akun_satu_anggota():
    db = AsyncMongoMockClient()["t_pengingat2"]
    asyncio.run(_isi(db))
    # dua akun approved untuk anggota yang sama (kasus data nyata)
    asyncio.run(db.users.insert_one({"user_id": "u2b", "anggota_id": "a2", "status": "approved"}))
    c = TestClient(_app(db))
    assert c.post("/monitoring/amaliyah/pengingat", json={"anggota_id": "a2"}).json()["sudah_dikirim_hari_ini"] is False
    assert asyncio.run(db.amaliyah_pengingat.count_documents({"user_id": "u2"})) == 1
    assert asyncio.run(db.amaliyah_pengingat.count_documents({"user_id": "u2b"})) == 1
    assert c.post("/monitoring/amaliyah/pengingat", json={"anggota_id": "a2"}).json()["sudah_dikirim_hari_ini"] is True


def test_detail_bulanan_dan_heatmap():
    db = AsyncMongoMockClient()["t_bulan"]
    asyncio.run(_isi(db))
    c = TestClient(_app(db))
    today = datetime.now(WIB).date()
    r = c.get("/monitoring/amaliyah/orang/a1", params={"bulan": today.strftime("%Y-%m")})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["nama"] == "Ana" and len(body["hari"]) == today.day
    assert body["hari"][-1]["items"] == {"i1": True}
    assert c.get("/monitoring/amaliyah/orang/a1", params={"bulan": "2099-01"}).status_code == 400
    assert c.get("/monitoring/amaliyah/orang/a1", params={"bulan": "xx"}).status_code == 400
    amal = c.get("/monitoring/amaliyah", params={"days": 7}).json()
    assert len(amal["heatmap"]["rows"]) == 2 and len(amal["heatmap"]["rows"][0]["hari"]) == 7
