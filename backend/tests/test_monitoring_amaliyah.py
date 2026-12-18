"""Monitoring amaliyah: orang tanpa target tidak dihitung sebagai 'di bawah 50%' atau 'perlu perhatian'."""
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
    # item biasa (target harian) untuk semua orang
    await db.amaliyah_items.insert_one({"id": "i1", "nama": "Tilawah", "target_metrik": "harian", "urutan": 1, "aktif": True})
    today = datetime.now(WIB).date()
    # Ana check-in tiap hari 7 hari terakhir; Budi tidak pernah check-in
    for n in range(7):
        await db.amaliyah_entries.insert_one({"user_id": "u1", "item_id": "i1", "tanggal": (today - timedelta(days=n)).isoformat(), "checked": True})


def _app(db):
    async def sekarang():
        return {"user_id": "spv", "role": "spv", "name": "SPV"}

    async def user_scope(user):
        return {"is_spv": True, "head_divisi_id": None}

    app = FastAPI()
    app.include_router(build_monitoring_router(db, sekarang, user_scope))
    return app


def test_orang_tanpa_target_tidak_dihitung_di_bawah_50():
    db = AsyncMongoMockClient()["test_monitoring"]
    asyncio.run(_isi(db))
    # Budi: item gugur seluruhnya selama haid → target 0 (pct None)
    asyncio.run(db.amaliyah_items.update_one({"id": "i1"}, {"$set": {"gugur_haid": True}}))
    today = datetime.now(WIB).date()
    for n in range(7):
        asyncio.run(db.amaliyah_uzur.insert_one({"user_id": "u2", "tanggal": (today - timedelta(days=n)).isoformat()}))
    c = TestClient(_app(db))
    r = c.get("/monitoring/amaliyah", params={"days": 7})
    assert r.status_code == 200, r.text
    body = r.json()
    budi = next(o for o in body["orang"] if o["nama"] == "Budi")
    assert budi["pct"] is None
    assert body["ringkasan"]["di_bawah_50"] == 0
    tim = body["tim"][0]
    assert tim["perlu_perhatian"] == 1  # hanya Budi: diam (belum pernah check-in), bukan karena pct


def test_di_bawah_50_dihitung_untuk_yang_punya_target():
    db = AsyncMongoMockClient()["test_monitoring2"]
    asyncio.run(_isi(db))
    c = TestClient(_app(db))
    body = c.get("/monitoring/amaliyah", params={"days": 7}).json()
    ana = next(o for o in body["orang"] if o["nama"] == "Ana")
    budi = next(o for o in body["orang"] if o["nama"] == "Budi")
    assert ana["pct"] == 100 and budi["pct"] == 0
    assert body["ringkasan"]["di_bawah_50"] == 1


def test_radar_dan_matriks_per_individu():
    db = AsyncMongoMockClient()["test_monitoring3"]
    asyncio.run(_isi(db))
    # Cici: check-in 4 dari 7 hari (57% → MOTIVASI), terakhir hari ini
    asyncio.run(db.anggota.insert_one({"id": "a3", "nama": "Cici", "divisi_id": "d1"}))
    asyncio.run(db.users.insert_one({"user_id": "u3", "anggota_id": "a3", "status": "approved"}))
    today = datetime.now(WIB).date()
    for n in (0, 2, 4, 6):
        asyncio.run(db.amaliyah_entries.insert_one({"user_id": "u3", "item_id": "i1", "tanggal": (today - timedelta(days=n)).isoformat(), "checked": True}))
    c = TestClient(_app(db))
    body = c.get("/monitoring/amaliyah", params={"days": 7}).json()
    status = {r["nama"]: r["status"] for r in body["radar"]}
    assert status == {"Budi": "NASEHAT", "Cici": "MOTIVASI"}  # Ana konsisten & sudah isi hari ini → tidak masuk radar
    assert body["radar_ringkasan"] == {"belum_hari_ini": 1, "nasehat": 1, "motivasi": 1}
    cici = next(o for o in body["orang"] if o["nama"] == "Cici")
    assert cici["sel"] == [{"item_id": "i1", "c": 4, "t": 7, "pct": 57}]
    assert body["items_urut"] == [{"id": "i1", "nama": "Tilawah"}]


def test_filter_harian_dan_custom_rentang():
    db = AsyncMongoMockClient()["test_monitoring4"]
    asyncio.run(_isi(db))
    today = datetime.now(WIB).date()
    kemarin = (today - timedelta(days=1)).isoformat()
    c = TestClient(_app(db))
    # harian: hanya hari ini → Ana sudah isi, Budi belum
    b = c.get("/monitoring/amaliyah", params={"dari": today.isoformat(), "sampai": today.isoformat()}).json()
    assert b["days"] == 1 and b["start"] == b["end"] == today.isoformat()
    ana = next(o for o in b["orang"] if o["nama"] == "Ana")
    assert ana["pct"] == 100 and ana["hari_ini"] == 1
    # rentang custom kemarin: Ana tetap 100%, dan "terakhir" tidak melihat check-in setelah tanggal akhir
    k = c.get("/monitoring/amaliyah", params={"dari": kemarin, "sampai": kemarin}).json()
    assert k["days"] == 1 and k["end"] == kemarin
    ana_k = next(o for o in k["orang"] if o["nama"] == "Ana")
    assert ana_k["diam_hari"] == 0  # check-in terakhir sampai tanggal akhir (kemarin) = kemarin; entri hari ini diabaikan
    # validasi
    assert c.get("/monitoring/amaliyah", params={"dari": "2000-01-10", "sampai": "2000-01-01"}).status_code == 400
    assert c.get("/monitoring/amaliyah", params={"dari": today.isoformat(), "sampai": (today + timedelta(days=1)).isoformat()}).status_code == 400
    assert c.get("/monitoring/amaliyah", params={"dari": "2000-01-01", "sampai": "2000-06-01"}).status_code == 400
    assert c.get("/monitoring/amaliyah", params={"dari": "bukan-tanggal", "sampai": "2000-01-01"}).status_code == 400
