"""Program donasi beasiswa guru ngaji & imam masjid.

Dua bagian:
- Admin (login, SPV): catat program & setiap donasi masuk.
- Publik (tanpa login): ringkasan dana terkumpul untuk donatur.

Aturan privasi halaman publik:
- Hanya total dan progres agregat yang ditampilkan.
- Nama donatur hanya tampil bila donatur memilih `tampil_nama`. Selainnya anonim.
- `catatan` (internal) tidak pernah keluar dari endpoint admin.
"""
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field


WIB = timezone(timedelta(hours=7))


def _sekarang_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ------------------------------------------------------------------ model
class ProgramIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    nama: str = Field(min_length=1, max_length=120)
    deskripsi: str = Field(default="", max_length=2000)
    target: int = Field(gt=0, description="Target dana dalam rupiah")
    mulai: str = Field(description="YYYY-MM-DD")
    selesai: Optional[str] = None
    aktif: bool = True


class DonasiIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    program_id: str
    tanggal: str = Field(description="YYYY-MM-DD")
    nominal: int = Field(gt=0, description="Nominal dalam rupiah")
    nama_donatur: str = Field(default="", max_length=120)
    tampil_nama: bool = False
    metode: str = Field(default="TRANSFER", max_length=40)
    catatan: str = Field(default="", max_length=1000)


def _tanggal_valid(s: str) -> str:
    try:
        date.fromisoformat(s)
    except (TypeError, ValueError):
        raise HTTPException(400, "Format tanggal harus YYYY-MM-DD.")
    return s


# ------------------------------------------------------------------ logika murni (mudah diuji)
def _deret_harian(donasi: List[dict], hari_ini: date, hari: int = 30) -> List[dict]:
    """Deret nominal per hari untuk `hari` hari terakhir, termasuk hari ini."""
    batas = hari_ini - timedelta(days=hari - 1)
    harian: dict = {}
    for d in donasi:
        try:
            t = date.fromisoformat(d.get("tanggal", ""))
        except ValueError:
            continue
        if batas <= t <= hari_ini:
            harian[t.isoformat()] = harian.get(t.isoformat(), 0) + int(d["nominal"])
    return [{"tanggal": (batas + timedelta(days=i)).isoformat(),
             "nominal": harian.get((batas + timedelta(days=i)).isoformat(), 0)} for i in range(hari)]


def _kumulatif(donasi: List[dict], hari_ini: date, hari: int = 30) -> List[dict]:
    """Dana terkumpul kumulatif per hari (termasuk donasi sebelum jendela `hari`)."""
    batas = hari_ini - timedelta(days=hari - 1)
    base = 0
    per_hari: dict = {}
    for d in donasi:
        try:
            t = date.fromisoformat(d.get("tanggal", ""))
        except ValueError:
            continue
        if t < batas:
            base += int(d["nominal"])
        elif t <= hari_ini:
            per_hari[t.isoformat()] = per_hari.get(t.isoformat(), 0) + int(d["nominal"])
    out, run = [], base
    for i in range(hari):
        t = (batas + timedelta(days=i)).isoformat()
        run += per_hari.get(t, 0)
        out.append({"tanggal": t, "nominal": run})
    return out


def _harian_per_program(programs: List[dict], donasi: List[dict], hari_ini: date, hari: int = 30) -> List[dict]:
    """Deret harian dengan satu kolom per program aktif (untuk grafik batang bertumpuk)."""
    batas = hari_ini - timedelta(days=hari - 1)
    ids = [p["id"] for p in programs]
    tabel = {(i, (batas + timedelta(days=k)).isoformat()): 0 for i in ids for k in range(hari)}
    for d in donasi:
        pid = d.get("program_id")
        if pid not in ids:
            continue
        key = (pid, d.get("tanggal", ""))
        if key in tabel:
            tabel[key] += int(d["nominal"])
    out = []
    for k in range(hari):
        t = (batas + timedelta(days=k)).isoformat()
        row = {"tanggal": t}
        for pid in ids:
            row[pid] = tabel[(pid, t)]
        out.append(row)
    return out


def _donatur_bernama(donasi: List[dict], nama_program: dict, batas: int) -> List[dict]:
    """Hanya donatur yang memilih tampil nama. Urut terbaru."""
    rows = sorted(
        (d for d in donasi if d.get("tampil_nama") and (d.get("nama_donatur") or "").strip()),
        key=lambda d: (d.get("tanggal", ""), d.get("dibuat_at", "")),
        reverse=True,
    )[:batas]
    return [{
        "nama": d["nama_donatur"].strip(),
        "nominal": int(d["nominal"]),
        "tanggal": d["tanggal"],
        "program_id": d.get("program_id"),
        "program": nama_program.get(d.get("program_id"), ""),
    } for d in rows]


def ringkas_publik(programs: List[dict], donasi: List[dict], hari_ini: date) -> dict:
    """Bentuk data publik. Tidak mengembalikan catatan internal dan tidak menyebut nama yang anonim."""
    terkumpul: dict = {}
    jumlah: dict = {}
    for d in donasi:
        pid = d.get("program_id")
        terkumpul[pid] = terkumpul.get(pid, 0) + int(d.get("nominal", 0))
        jumlah[pid] = jumlah.get(pid, 0) + 1

    nama_program = {p["id"]: p.get("nama", "") for p in programs}
    aktif = [p for p in programs if p.get("aktif", True)]
    aktif_ids = {p["id"] for p in aktif}
    sejak_7 = (hari_ini - timedelta(days=6)).isoformat()

    daftar_program = []
    for p in aktif:
        pid = p["id"]
        target = int(p.get("target", 0))
        dana = terkumpul.get(pid, 0)
        donasi_p = [d for d in donasi if d.get("program_id") == pid]
        selesai = p.get("selesai")
        hari_tersisa = None
        if selesai:
            try:
                hari_tersisa = max(0, (date.fromisoformat(selesai) - hari_ini).days)
            except ValueError:
                hari_tersisa = None
        daftar_program.append({
            "id": pid,
            "nama": p.get("nama", ""),
            "deskripsi": p.get("deskripsi", ""),
            "target": target,
            "terkumpul": dana,
            "sisa": max(0, target - dana),
            "persen": min(100, round(dana * 100 / target)) if target else 0,
            "jumlah_donasi": jumlah.get(pid, 0),
            "donasi_7_hari": sum(1 for d in donasi_p if d.get("tanggal", "") >= sejak_7),
            "mulai": p.get("mulai"),
            "selesai": selesai,
            "hari_tersisa": hari_tersisa,
            "harian": _deret_harian(donasi_p, hari_ini),
            "kumulatif": _kumulatif(donasi_p, hari_ini),
            "donatur": _donatur_bernama(donasi_p, nama_program, 20),
        })

    # Total mencakup seluruh donasi (termasuk program yang sudah disembunyikan).
    # Daftar nama donatur hanya dari program yang tampil.
    donasi_aktif = [d for d in donasi if d.get("program_id") in aktif_ids]
    return {
        "total_terkumpul": sum(terkumpul.values()),
        "total_donasi": len(donasi),
        "donasi_7_hari": sum(1 for d in donasi if d.get("tanggal", "") >= sejak_7),
        "program": daftar_program,
        "donatur": _donatur_bernama(donasi_aktif, nama_program, 50),
        "harian": _deret_harian(donasi, hari_ini),
        "harian_per_program": _harian_per_program(aktif, donasi, hari_ini),
        "diperbarui": hari_ini.isoformat(),
    }


# ------------------------------------------------------------------ router
def build_donasi_router(srv) -> APIRouter:
    db = srv.db
    get_current_user = srv.get_current_user
    require_spv = srv.require_spv
    router = APIRouter(prefix="/donasi", tags=["donasi"])
    publik = APIRouter(prefix="/publik", tags=["donasi-publik"])

    # ---------------- admin
    @router.get("/admin/program")
    async def daftar_program(user: dict = Depends(require_spv)):
        return await db.donasi_program.find({}, {"_id": 0}).sort("mulai", -1).to_list(500)

    @router.post("/admin/program")
    async def buat_program(payload: ProgramIn, user: dict = Depends(require_spv)):
        _tanggal_valid(payload.mulai)
        if payload.selesai:
            _tanggal_valid(payload.selesai)
        doc = {**payload.model_dump(), "id": str(uuid.uuid4()),
               "dibuat_oleh": user.get("name") or user.get("email"), "dibuat_at": _sekarang_iso()}
        await db.donasi_program.insert_one(dict(doc))
        doc.pop("_id", None)
        return doc

    @router.put("/admin/program/{pid}")
    async def ubah_program(pid: str, payload: ProgramIn, user: dict = Depends(require_spv)):
        _tanggal_valid(payload.mulai)
        if payload.selesai:
            _tanggal_valid(payload.selesai)
        res = await db.donasi_program.update_one({"id": pid}, {"$set": payload.model_dump()})
        if res.matched_count == 0:
            raise HTTPException(404, "Program tidak ditemukan.")
        return await db.donasi_program.find_one({"id": pid}, {"_id": 0})

    @router.get("/admin/masuk")
    async def daftar_masuk(program_id: Optional[str] = None, user: dict = Depends(require_spv)):
        q = {"program_id": program_id} if program_id else {}
        return await db.donasi_masuk.find(q, {"_id": 0}).sort([("tanggal", -1), ("dibuat_at", -1)]).to_list(5000)

    @router.post("/admin/masuk")
    async def catat_masuk(payload: DonasiIn, user: dict = Depends(require_spv)):
        _tanggal_valid(payload.tanggal)
        if not await db.donasi_program.find_one({"id": payload.program_id}, {"_id": 1}):
            raise HTTPException(400, "Program tidak ditemukan.")
        doc = {**payload.model_dump(), "id": str(uuid.uuid4()),
               "dibuat_oleh": user.get("name") or user.get("email"), "dibuat_at": _sekarang_iso()}
        await db.donasi_masuk.insert_one(dict(doc))
        doc.pop("_id", None)
        return doc

    @router.put("/admin/masuk/{did}")
    async def ubah_masuk(did: str, payload: DonasiIn, user: dict = Depends(require_spv)):
        _tanggal_valid(payload.tanggal)
        res = await db.donasi_masuk.update_one({"id": did}, {"$set": payload.model_dump()})
        if res.matched_count == 0:
            raise HTTPException(404, "Data donasi tidak ditemukan.")
        return await db.donasi_masuk.find_one({"id": did}, {"_id": 0})

    @router.delete("/admin/masuk/{did}")
    async def hapus_masuk(did: str, user: dict = Depends(require_spv)):
        res = await db.donasi_masuk.delete_one({"id": did})
        if res.deleted_count == 0:
            raise HTTPException(404, "Data donasi tidak ditemukan.")
        return {"ok": True}

    # ---------------- publik (tanpa login)
    @publik.get("/ringkasan")
    async def ringkasan_publik():
        programs = await db.donasi_program.find({}, {"_id": 0}).to_list(500)
        donasi = await db.donasi_masuk.find({}, {"_id": 0, "catatan": 0, "dibuat_oleh": 0, "metode": 0}).to_list(50000)
        hari_ini = datetime.now(WIB).date()
        return ringkas_publik(programs, donasi, hari_ini)

    router.include_router(publik)
    return router
