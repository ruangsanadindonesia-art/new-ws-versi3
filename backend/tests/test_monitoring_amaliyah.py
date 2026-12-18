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
