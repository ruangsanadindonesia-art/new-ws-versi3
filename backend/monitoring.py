"""SPV/Head Monitoring endpoints: deadline radar, workload, compliance, stagnation, division progress."""
import uuid
from datetime import datetime, timezone, timedelta, date
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from motor.motor_asyncio import AsyncIOMotorDatabase
from pydantic import BaseModel, Field


class IzinPayload(BaseModel):
    user_id: str
    tanggal: str
    jenis: Optional[str] = None  # "izin" | "sakit" | None = hapus tanda


class TindakLanjutPayload(BaseModel):
    anggota_id: str
    catatan: str = Field(min_length=1, max_length=500)


class PengingatPayload(BaseModel):
    anggota_id: str


def build_monitoring_router(db: AsyncIOMotorDatabase, get_current_user, user_scope) -> APIRouter:
    router = APIRouter(prefix="/monitoring", tags=["monitoring"])

    def _today():
        return date.today().isoformat()

    def _days_from_today(n):
        return (date.today() + timedelta(days=n)).isoformat()

    async def _guard(user, divisi_id=None):
        """SPV → full access. Head → restricted to own divisi. Else → 403."""
        scope = await user_scope(user)
        if scope["is_spv"]:
            return {"is_spv": True, "divisi": divisi_id}
        if scope.get("head_divisi_id"):
            return {"is_spv": False, "divisi": scope["head_divisi_id"]}
        raise HTTPException(403, "Hanya SPV atau Head Divisi yang bisa mengakses monitoring.")

    # ================= PUSAT KENDALI (satu panggilan untuk layar Monitoring) =================
    WIB = timezone(timedelta(hours=7))
    RUTIN = ["HARIAN", "MINGGUAN", "BULANAN"]

    def _batas(t: dict):
        dl = t.get("deadline")
        if not dl:
            return None
        try:
            d = date.fromisoformat(str(dl)[:10])
        except ValueError:
            return None
        hh, mm = (t.get("deadline_jam") or "23:59").split(":")
        return datetime(d.year, d.month, d.day, int(hh), int(mm), tzinfo=WIB)

    def _iso(v):
        if not v:
            return None
        try:
            x = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        except ValueError:
            return None
        return x if x.tzinfo else x.replace(tzinfo=timezone.utc)

    @router.get("/kendali")
    async def kendali(divisi_id: Optional[str] = None, user: dict = Depends(get_current_user)):
        """Daftar tugas yang perlu tindakan + ringkasan per tim & per orang.
        Bucket (urutan prioritas): TERLAMBAT, HARI_INI, SEGERA (<=3 hari), REVIEW_LAMA (menunggu review >2 hari),
        MACET (tidak ada perubahan >=3 hari), TANPA_DEADLINE. Tugas rutin tidak dihitung."""
        g = await _guard(user, divisi_id)
        if not g["is_spv"]:
            divisi_id = g["divisi"]
        anggota = await db.anggota.find({}, {"_id": 0, "id": 1, "nama": 1, "divisi_id": 1, "warna": 1}).to_list(1000)
        amap = {a["id"]: a for a in anggota}
        divisi = await db.divisi.find({}, {"_id": 0, "id": 1, "nama": 1, "warna": 1, "head_anggota_id": 1}).sort("urutan", 1).to_list(200)
        dmap = {d["id"]: d for d in divisi}

        def tim_of(t):  # tim tugas = tim R (fallback: divisi tempat tugas disimpan)
            r = amap.get(t.get("penerima_tugas_id"))
            return (r or {}).get("divisi_id") or t.get("divisi_id")

        q = {"archived": {"$ne": True}, "kategori": {"$nin": RUTIN}}
        if divisi_id:
            members = [a["id"] for a in anggota if a.get("divisi_id") == divisi_id]
            q["$or"] = [{"divisi_id": divisi_id}, {"penerima_tugas_id": {"$in": members}}]
        rows = await db.tasks.find(q, {"_id": 0, "id": 1, "nama": 1, "status": 1, "deadline": 1, "deadline_jam": 1, "prioritas": 1,
                                       "penerima_tugas_id": 1, "pemberi_id": 1, "divisi_id": 1, "updated_at": 1, "review_at": 1,
                                       "selesai_at": 1, "approved_at": 1}).to_list(5000)
        now = datetime.now(WIB)
        today = now.date()
        items, per_tim, per_orang = [], {}, {}
        for t in rows:
            tim = tim_of(t)
            pt = per_tim.setdefault(tim, {"aktif": 0, "terlambat": 0, "hari_ini": 0, "segera": 0, "macet": 0, "dinilai_30": 0, "tepat_30": 0})
            batas = _batas(t)
            if t.get("status") == "SELESAI":
                # Ketepatan 30 hari terakhir: tugas berdeadline yang jatuh tempo dalam 30 hari
                if batas and (now - batas).days <= 30 and batas <= now + timedelta(days=0):
                    pt["dinilai_30"] += 1
                    sel = _iso(t.get("selesai_at") or t.get("approved_at") or t.get("updated_at"))
                    if sel is None or sel <= batas:
                        pt["tepat_30"] += 1
                continue
            r_id = t.get("penerima_tugas_id")
            po = per_orang.setdefault(r_id or "_", {"aktif": 0, "terlambat": 0, "segera": 0, "macet": 0})
            pt["aktif"] += 1
            po["aktif"] += 1
            upd = _iso(t.get("updated_at"))
            diam = (now - upd).days if upd else 0
            bucket, telat, sisa = None, None, None
            if batas and batas < now:
                bucket, telat = "TERLAMBAT", max(1, (today - batas.date()).days) if batas.date() < today else 0
                pt["terlambat"] += 1
                po["terlambat"] += 1
                pt["dinilai_30"] += 1 if (now - batas).days <= 30 else 0
            elif batas and batas.date() == today:
                bucket = "HARI_INI"
                pt["hari_ini"] += 1
                po["segera"] += 1
            elif batas and (batas.date() - today).days <= 3:
                bucket, sisa = "SEGERA", (batas.date() - today).days
                pt["segera"] += 1
                po["segera"] += 1
            elif t.get("status") == "MENUNGGU_REVIEW" and (now - (_iso(t.get("review_at")) or upd or now)).days >= 2:
                bucket = "REVIEW_LAMA"
            elif diam >= 3:
                bucket = "MACET"
                pt["macet"] += 1
                po["macet"] += 1
            elif not batas:
                bucket = "TANPA_DEADLINE"
            if not bucket:
                continue
            r = amap.get(r_id) or {}
            items.append({"id": t["id"], "nama": t["nama"], "status": t.get("status"), "prioritas": t.get("prioritas"),
                          "deadline": t.get("deadline"), "deadline_jam": t.get("deadline_jam"), "bucket": bucket,
                          "telat_hari": telat, "sisa_hari": sisa, "diam_hari": diam,
                          "r_id": r_id, "r_nama": r.get("nama") or "Belum ada R", "a_nama": (amap.get(t.get("pemberi_id")) or {}).get("nama"),
                          "tim_id": tim, "tim_nama": (dmap.get(tim) or {}).get("nama") or "-"})
        urut = {"TERLAMBAT": 0, "HARI_INI": 1, "SEGERA": 2, "REVIEW_LAMA": 3, "MACET": 4, "TANPA_DEADLINE": 5}
        prio = {"TINGGI": 0, "SEDANG": 1, "RENDAH": 2}
        items.sort(key=lambda x: (urut[x["bucket"]], -(x["telat_hari"] or 0), x["deadline"] or "9999", x.get("deadline_jam") or "23:59", prio.get(x.get("prioritas"), 3)))
        summary = {b: sum(1 for i in items if i["bucket"] == b) for b in urut}
        tim_rows = []
        for d in divisi:
            if divisi_id and d["id"] != divisi_id:
                continue
            v = per_tim.get(d["id"], {"aktif": 0, "terlambat": 0, "hari_ini": 0, "segera": 0, "macet": 0, "dinilai_30": 0, "tepat_30": 0})
            tim_rows.append({"id": d["id"], "nama": d["nama"], "warna": d.get("warna"), "kepala": (amap.get(d.get("head_anggota_id")) or {}).get("nama"),
                             **{k: v[k] for k in ("aktif", "terlambat", "hari_ini", "segera", "macet")},
                             "tepat_waktu_pct": round(v["tepat_30"] / v["dinilai_30"] * 100) if v["dinilai_30"] else None})
        orang_rows = []
        for a_id, v in per_orang.items():
            a = amap.get(a_id) or {}
            if divisi_id and a.get("divisi_id") != divisi_id and a_id != "_":
                continue
            orang_rows.append({"id": a_id, "nama": a.get("nama") or "Belum ada R", "warna": a.get("warna"),
                               "tim_nama": (dmap.get(a.get("divisi_id")) or {}).get("nama") or "-", **v})
        orang_rows.sort(key=lambda x: (-x["terlambat"], -x["segera"], -x["aktif"]))
        return {"items": items, "summary": summary, "per_tim": tim_rows, "per_orang": orang_rows,
                "is_spv": g["is_spv"], "divisi_id": divisi_id, "dihitung_at": now.isoformat()}

    def _di_bawah_50(o: dict) -> bool:
        # Tanpa target (pct None, mis. semua item gugur haid) bukan "di bawah 50%".
        return o["pct"] is not None and o["pct"] < 50

    def _perlu_perhatian(o: dict) -> bool:
        return _di_bawah_50(o) or o["diam_hari"] is None or o["diam_hari"] >= 3

    def _target_item(metrik: str, n: int) -> int:
        m = (metrik or "").lower()
        if n <= 0:
            return 0
        if "minggu" in m or "pekan" in m:
            return max(1, -(-n // 7))
        if "bulan" in m:
            return max(1, -(-n // 30))
        return n

    def _hitung(items, gugur, periode, done_u, libur_u, izin_u):
        """Target & capaian satu orang untuk satu periode.
        Izin/sakit: hari tidak masuk target item apa pun. Haid: hanya mengurangi target item gugur_haid."""
        n_izin = sum(1 for d in periode if d in izin_u)
        n_g = sum(1 for d in periode if d not in libur_u)
        tgt = got = 0
        sel, lemah = [], []
        for i in items:
            n = n_g if i["id"] in gugur else len(periode) - n_izin
            t = _target_item(i.get("target_metrik"), n)
            c = min(sum(1 for d in periode if (i["id"], d) in done_u), t)
            tgt += t
            got += c
            sel.append({"item_id": i["id"], "c": c, "t": t, "pct": round(c / t * 100) if t else None})
            if t and c / t < 0.5:
                lemah.append(i["nama"])
        return {"tgt": tgt, "got": got, "sel": sel, "lemah": lemah}

    async def _guard_anggota(user, anggota_id: str) -> dict:
        ang = await db.anggota.find_one({"id": anggota_id}, {"_id": 0, "id": 1, "nama": 1, "divisi_id": 1})
        if not ang:
            raise HTTPException(404, "Anggota tidak ditemukan.")
        g = await _guard(user, ang.get("divisi_id"))
        if not g["is_spv"] and g["divisi"] != ang.get("divisi_id"):
            raise HTTPException(403, "Di luar tim Anda.")
        return ang

    @router.get("/amaliyah")
    async def amaliyah_kontrol(days: int = 7, dari: Optional[str] = None, sampai: Optional[str] = None,
                               divisi_id: Optional[str] = None, user: dict = Depends(get_current_user)):
        """Pemenuhan amaliyah per orang/tim/item untuk periode terpilih, plus tren vs periode sebelumnya.
        Hari haid dan izin/sakit tidak dihitung sebagai 'diam' (terakhir check-in)."""
        g = await _guard(user, divisi_id)
        if not g["is_spv"]:
            divisi_id = g["divisi"]
        today_wib = datetime.now(WIB).date()
        if dari or sampai:
            try:
                d0 = date.fromisoformat(dari or sampai)
                d1 = date.fromisoformat(sampai or dari)
            except ValueError:
                raise HTTPException(400, "Format tanggal harus YYYY-MM-DD.")
            if d1 < d0:
                raise HTTPException(400, "Tanggal akhir tidak boleh sebelum tanggal awal.")
            if d1 > today_wib:
                raise HTTPException(400, "Tanggal tidak boleh di masa depan.")
            if (d1 - d0).days + 1 > 90:
                raise HTTPException(400, "Rentang maksimal 90 hari.")
            start_d, end_d = d0, d1
            days = (d1 - d0).days + 1
        else:
            days = max(1, min(days, 90))
            end_d = today_wib
            start_d = end_d - timedelta(days=days - 1)
        tgl = [(start_d + timedelta(days=k)).isoformat() for k in range(days)]
        prev = [(start_d - timedelta(days=days - k)).isoformat() for k in range(days)]  # periode pembanding
        items = await db.amaliyah_items.find({"aktif": {"$ne": False}}, {"_id": 0, "id": 1, "nama": 1, "target_metrik": 1, "gugur_haid": 1}).sort("urutan", 1).to_list(200)
        if not items:
            return {"days": days, "orang": [], "tim": [], "item": [], "ringkasan": None}

        anggota = await db.anggota.find({}, {"_id": 0, "id": 1, "nama": 1, "divisi_id": 1, "warna": 1}).to_list(1000)
        amap = {a["id"]: a for a in anggota}
        divisi = await db.divisi.find({}, {"_id": 0, "id": 1, "nama": 1}).sort("urutan", 1).to_list(200)
        dmap = {d["id"]: d["nama"] for d in divisi}
        users = await db.users.find({"anggota_id": {"$nin": [None, ""]}, "status": "approved"}, {"_id": 0, "user_id": 1, "anggota_id": 1}).to_list(1000)
        if divisi_id:
            users = [u for u in users if (amap.get(u["anggota_id"]) or {}).get("divisi_id") == divisi_id]
        u2a = {u["user_id"]: u["anggota_id"] for u in users}
        a2u = {v: k for k, v in u2a.items()}
        uids = list(u2a) or ["_"]
        gugur = {i["id"] for i in items if i.get("gugur_haid")}

        rows = await db.amaliyah_entries.find({"user_id": {"$in": uids}, "checked": True, "tanggal": {"$gte": prev[0], "$lte": tgl[-1]}},
                                              {"_id": 0, "user_id": 1, "item_id": 1, "tanggal": 1}).to_list(200000)
        uz_rows = await db.amaliyah_uzur.find({"user_id": {"$in": uids}}, {"_id": 0, "user_id": 1, "tanggal": 1}).to_list(200000)
        iz_rows = await db.amaliyah_izin.find({"user_id": {"$in": uids}}, {"_id": 0, "user_id": 1, "tanggal": 1, "jenis": 1}).to_list(200000)
        all_rows = await db.amaliyah_entries.find({"user_id": {"$in": uids}, "checked": True, "tanggal": {"$lte": tgl[-1]}},
                                                  {"_id": 0, "user_id": 1, "tanggal": 1}).sort("tanggal", -1).to_list(50000)
        tl_rows = await db.amaliyah_tindak_lanjut.find({"anggota_id": {"$in": list(u2a.values()) or ["_"]}},
                                                       {"_id": 0, "anggota_id": 1, "tanggal": 1, "catatan": 1, "oleh_nama": 1}).sort("at", -1).to_list(50000)

        empty: set = set()
        done_by, uzur_by, izin_by, libur_by, last = {}, {}, {}, {}, {}
        for r in rows:
            a = u2a.get(r["user_id"])
            if a:
                done_by.setdefault(a, set()).add((r["item_id"], r["tanggal"]))
        for r in uz_rows:
            a = u2a.get(r["user_id"])
            if a:
                uzur_by.setdefault(a, set()).add(r["tanggal"])
                libur_by.setdefault(a, set()).add(r["tanggal"])
        for r in iz_rows:
            a = u2a.get(r["user_id"])
            if a:
                izin_by.setdefault(a, {})[r["tanggal"]] = r.get("jenis") or "izin"
                libur_by.setdefault(a, set()).add(r["tanggal"])
        for r in all_rows:
            a = u2a.get(r["user_id"])
            if a and a not in last:
                last[a] = r["tanggal"]
        tl_map = {}
        for r in tl_rows:
            tl_map.setdefault(r["anggota_id"], {"tanggal": r["tanggal"], "catatan": r.get("catatan"), "oleh_nama": r.get("oleh_nama")})

        orang, hm_map, item_acc = [], {}, {i["id"]: [0, 0] for i in items}
        for a_id in sorted(set(u2a.values()), key=lambda x: (amap.get(x) or {}).get("nama", "")):
            done_a = done_by.get(a_id, empty)
            libur_a = libur_by.get(a_id, empty)
            uzur_a = uzur_by.get(a_id, empty)
            izin_a = izin_by.get(a_id, {})
            cur = _hitung(items, gugur, tgl, done_a, libur_a, set(izin_a))
            prv = _hitung(items, gugur, prev, done_a, libur_a, set(izin_a))
            for s in cur["sel"]:
                item_acc[s["item_id"]][0] += s["c"]
                item_acc[s["item_id"]][1] += s["t"]
            pct = round(cur["got"] / cur["tgt"] * 100) if cur["tgt"] else None
            pct_prev = round(prv["got"] / prv["tgt"] * 100) if prv["tgt"] else None
            tren = None
            if pct is not None and pct_prev is not None:
                tren = "naik" if pct - pct_prev >= 5 else ("turun" if pct - pct_prev <= -5 else "sama")
            terakhir = last.get(a_id)
            diam = None
            if terakhir:
                raw = (end_d - date.fromisoformat(terakhir)).days
                # hari haid/izin di antara tidak dihitung sebagai 'diam'
                diam = sum(1 for k in range(raw) if (end_d - timedelta(days=k)).isoformat() not in libur_a)
            hari_ini = sum(1 for i in items if (i["id"], tgl[-1]) in done_a)
            tgl_akhir_libur = tgl[-1] in libur_a
            hm_map[a_id] = [{"c": sum(1 for i in items if (i["id"], d) in done_a),
                             "s": "haid" if d in uzur_a else izin_a.get(d)} for d in tgl]
            a = amap.get(a_id) or {}
            tl = tl_map.get(a_id)
            orang.append({"id": a_id, "user_id": a2u.get(a_id), "nama": a.get("nama", "-"), "warna": a.get("warna"),
                          "tim_id": a.get("divisi_id"), "tim_nama": dmap.get(a.get("divisi_id"), "-"),
                          "pct": pct, "pct_prev": pct_prev, "tren": tren, "checkin": cur["got"], "target": cur["tgt"],
                          "terakhir": terakhir, "diam_hari": diam, "item_lemah": cur["lemah"][:3], "sel": cur["sel"],
                          "hari_ini": hari_ini, "belum_hari_ini": hari_ini == 0 and pct is not None and not tgl_akhir_libur,
                          "sedang_haid": tgl[-1] in uzur_a, "izin_hari_ini": izin_a.get(tgl[-1]),
                          "tl_hari": (end_d - date.fromisoformat(tl["tanggal"])).days if tl else None,
                          "tl": tl})
        orang.sort(key=lambda o: (o["pct"] if o["pct"] is not None else -1))

        def _perlu_perhatian_o(o):
            return _di_bawah_50(o) or o["diam_hari"] is None or o["diam_hari"] >= 3

        tim = {}
        for o in orang:
            t = tim.setdefault(o["tim_id"], {"id": o["tim_id"], "nama": o["tim_nama"], "checkin": 0, "target": 0, "orang": 0, "perlu_perhatian": 0})
            t["checkin"] += o["checkin"]; t["target"] += o["target"]; t["orang"] += 1
            t["perlu_perhatian"] += 1 if _perlu_perhatian_o(o) else 0
        tim_rows = [{**t, "pct": round(t["checkin"] / t["target"] * 100) if t["target"] else None} for t in tim.values()]
        tim_rows.sort(key=lambda t: (t["pct"] if t["pct"] is not None else -1))
        item_rows = [{"id": i["id"], "nama": i["nama"], "gugur_haid": bool(i.get("gugur_haid")),
                      "pct": round(item_acc[i["id"]][0] / item_acc[i["id"]][1] * 100) if item_acc[i["id"]][1] else None} for i in items]
        item_rows.sort(key=lambda x: (x["pct"] if x["pct"] is not None else -1))
        tot_t = sum(o["target"] for o in orang); tot_c = sum(o["checkin"] for o in orang)
        # Radar SPV: siapa yang perlu tindakan, dan kategorinya.
        radar = []
        for o in orang:
            if o["diam_hari"] is None:
                st, alasan = "NASEHAT", "belum pernah check-in"
            elif o["diam_hari"] >= 3:
                st, alasan = "NASEHAT", f"tidak check-in {o['diam_hari']} hari (haid/izin tidak dihitung)"
            elif o["pct"] is not None and o["pct"] < 50:
                st, alasan = "NASEHAT", f"pemenuhan {o['pct']}% (di bawah 50%)"
            elif o["pct"] is not None and o["pct"] < 80:
                st, alasan = "MOTIVASI", f"pemenuhan {o['pct']}% (50–79%)"
            else:
                st, alasan = "KONSISTEN", None
            if st != "KONSISTEN" or o["belum_hari_ini"]:
                radar.append({"id": o["id"], "user_id": o["user_id"], "nama": o["nama"], "tim_nama": o["tim_nama"], "tim_id": o["tim_id"],
                              "status": st, "alasan": alasan, "pct": o["pct"], "tren": o["tren"], "diam_hari": o["diam_hari"],
                              "belum_hari_ini": o["belum_hari_ini"], "sedang_haid": o["sedang_haid"], "izin_hari_ini": o["izin_hari_ini"],
                              "tl_hari": o["tl_hari"], "item_lemah": o["item_lemah"]})
        urut_radar = {"NASEHAT": 0, "MOTIVASI": 1, "KONSISTEN": 2}
        radar.sort(key=lambda x: (urut_radar[x["status"]], x["pct"] if x["pct"] is not None else -1))
        radar_ringkasan = {"belum_hari_ini": sum(1 for r in radar if r["belum_hari_ini"]),
                           "nasehat": sum(1 for r in radar if r["status"] == "NASEHAT"),
                           "motivasi": sum(1 for r in radar if r["status"] == "MOTIVASI")}
        items_urut = [{"id": i["id"], "nama": i["nama"]} for i in items]
        heatmap = {"tgl": tgl, "rows": [{"id": o["id"], "nama": o["nama"], "tim_nama": o["tim_nama"], "hari": hm_map[o["id"]]} for o in orang]}
        return {"days": days, "start": tgl[0], "end": tgl[-1], "prev": {"start": prev[0], "end": prev[-1]},
                "orang": [{k: v for k, v in o.items() if k != "tl"} | {"tl_catatan": (o["tl"] or {}).get("catatan"), "tl_oleh": (o["tl"] or {}).get("oleh_nama"), "tl_tanggal": (o["tl"] or {}).get("tanggal")} for o in orang],
                "tim": tim_rows, "item": item_rows, "items_urut": items_urut, "radar": radar, "radar_ringkasan": radar_ringkasan,
                "heatmap": heatmap,
                "ringkasan": {"pct": round(tot_c / tot_t * 100) if tot_t else None, "orang": len(orang),
                              "diam_3": sum(1 for o in orang if o["diam_hari"] is None or o["diam_hari"] >= 3),
                              "di_bawah_50": sum(1 for o in orang if _di_bawah_50(o)),
                              "sedang_haid": sum(1 for o in orang if o["sedang_haid"]),
                              "izin": sum(1 for o in orang if o["izin_hari_ini"])}}

    @router.get("/amaliyah/orang/{anggota_id}")
    async def amaliyah_orang(anggota_id: str, bulan: Optional[str] = None, user: dict = Depends(get_current_user)):
        """Detail amaliyah satu orang per bulan: centang per item per hari, plus tanda haid/izin."""
        ang = await _guard_anggota(user, anggota_id)
        today_wib = datetime.now(WIB).date()
        try:
            y, m = (int(x) for x in (bulan or today_wib.strftime("%Y-%m")).split("-"))
            first = date(y, m, 1)
        except ValueError:
            raise HTTPException(400, "Format bulan harus YYYY-MM.")
        if first > today_wib:
            raise HTTPException(400, "Bulan belum berjalan.")
        nxt = date(y + (m == 12), m % 12 + 1, 1)
        last = min(nxt - timedelta(days=1), today_wib)
        tgl = [(first + timedelta(days=k)).isoformat() for k in range((last - first).days + 1)]
        items = await db.amaliyah_items.find({"aktif": {"$ne": False}}, {"_id": 0, "id": 1, "nama": 1, "target_metrik": 1, "gugur_haid": 1}).sort("urutan", 1).to_list(200)
        u = await db.users.find_one({"anggota_id": anggota_id, "status": "approved"}, {"_id": 0, "user_id": 1})
        uid = (u or {}).get("user_id") or "_"
        rows = await db.amaliyah_entries.find({"user_id": uid, "checked": True, "tanggal": {"$gte": tgl[0], "$lte": tgl[-1]}},
                                              {"_id": 0, "item_id": 1, "tanggal": 1}).to_list(20000)
        uz = await db.amaliyah_uzur.find({"user_id": uid, "tanggal": {"$gte": tgl[0], "$lte": tgl[-1]}}, {"_id": 0, "tanggal": 1}).to_list(400)
        iz = await db.amaliyah_izin.find({"user_id": uid, "tanggal": {"$gte": tgl[0], "$lte": tgl[-1]}}, {"_id": 0, "tanggal": 1, "jenis": 1}).to_list(400)
        done_u = {(r["item_id"], r["tanggal"]) for r in rows}
        uzur_u = {r["tanggal"] for r in uz}
        izin_u = {r["tanggal"]: r.get("jenis") or "izin" for r in iz}
        gugur = {i["id"] for i in items if i.get("gugur_haid")}
        hit = _hitung(items, gugur, tgl, done_u, uzur_u | set(izin_u), set(izin_u))
        hari = [{"t": d, "haid": d in uzur_u, "izin": izin_u.get(d),
                 "items": {i["id"]: (i["id"], d) in done_u for i in items}} for d in tgl]
        return {"nama": ang.get("nama"), "bulan": first.strftime("%Y-%m"), "start": tgl[0], "end": tgl[-1],
                "items": [{"id": i["id"], "nama": i["nama"], "gugur_haid": bool(i.get("gugur_haid"))} for i in items],
                "hari": hari, "pct": round(hit["got"] / hit["tgt"] * 100) if hit["tgt"] else None,
                "checkin": hit["got"], "target": hit["tgt"],
                "per_item": [{"id": s["item_id"], "c": s["c"], "t": s["t"], "pct": s["pct"]} for s in hit["sel"]]}

    @router.put("/amaliyah/izin")
    async def set_izin(p: IzinPayload, user: dict = Depends(get_current_user)):
        """SPV/kepala tim menandai izin/sakit satu hari. jenis kosong = hapus tanda."""
        u = await db.users.find_one({"user_id": p.user_id}, {"_id": 0, "anggota_id": 1})
        if not u or not u.get("anggota_id"):
            raise HTTPException(404, "Pengguna tidak ditemukan.")
        await _guard_anggota(user, u["anggota_id"])
        try:
            d = date.fromisoformat(p.tanggal)
        except ValueError:
            raise HTTPException(400, "Format tanggal harus YYYY-MM-DD.")
        today_wib = datetime.now(WIB).date()
        if d > today_wib or (today_wib - d).days > 90:
            raise HTTPException(400, "Tanggal izin harus dalam 90 hari terakhir dan tidak di masa depan.")
        if p.jenis not in (None, "izin", "sakit"):
            raise HTTPException(400, "Jenis harus 'izin' atau 'sakit'.")
        key = {"user_id": p.user_id, "tanggal": p.tanggal}
        if p.jenis:
            await db.amaliyah_izin.update_one(key, {"$set": {**key, "jenis": p.jenis, "at": datetime.now(timezone.utc).isoformat()}}, upsert=True)
        else:
            await db.amaliyah_izin.delete_one(key)
        return {"ok": True}

    @router.post("/amaliyah/tindak-lanjut")
    async def tambah_tindak_lanjut(p: TindakLanjutPayload, user: dict = Depends(get_current_user)):
        """Catatan tindak lanjut (mis. sudah dinasihati). Hanya SPV dan kepala tim tim terkait yang bisa melihat."""
        await _guard_anggota(user, p.anggota_id)
        if not p.catatan.strip():
            raise HTTPException(400, "Catatan tidak boleh kosong.")
        sc = await user_scope(user)
        oleh = await db.anggota.find_one({"id": sc.get("anggota_id")}, {"_id": 0, "nama": 1}) if sc.get("anggota_id") else None
        doc = {"id": str(uuid.uuid4()), "anggota_id": p.anggota_id, "catatan": p.catatan.strip(),
               "oleh_nama": (oleh or {}).get("nama") or "Pengawas", "oleh_user_id": user["user_id"],
               "tanggal": datetime.now(WIB).date().isoformat(), "at": datetime.now(timezone.utc).isoformat()}
        await db.amaliyah_tindak_lanjut.insert_one(doc)
        return {k: v for k, v in doc.items() if k != "_id"}

    @router.get("/amaliyah/tindak-lanjut")
    async def daftar_tindak_lanjut(anggota_id: str, user: dict = Depends(get_current_user)):
        await _guard_anggota(user, anggota_id)
        return await db.amaliyah_tindak_lanjut.find({"anggota_id": anggota_id}, {"_id": 0}).sort("at", -1).to_list(20)

    @router.post("/amaliyah/pengingat")
    async def kirim_pengingat(p: PengingatPayload, user: dict = Depends(get_current_user)):
        """Pengingat 'belum isi amaliyah' untuk satu orang; muncul di feed notifikasi penerima pada hari ini (sekali per hari)."""
        await _guard_anggota(user, p.anggota_id)
        # Satu anggota bisa punya lebih dari satu akun approved: kirim ke semuanya agar tidak ada yang terlewat.
        akun = await db.users.find({"anggota_id": p.anggota_id, "status": "approved"}, {"_id": 0, "user_id": 1}).to_list(20)
        if not akun:
            raise HTTPException(404, "Anggota ini belum punya akun aktif.")
        sc = await user_scope(user)
        dari = (await db.anggota.find_one({"id": sc.get("anggota_id")}, {"_id": 0, "nama": 1})) if sc.get("anggota_id") else None
        tanggal = datetime.now(WIB).date().isoformat()
        baru = False
        for u in akun:
            key = {"user_id": u["user_id"], "tanggal": tanggal}
            res = await db.amaliyah_pengingat.update_one(key, {"$setOnInsert": {**key, "id": str(uuid.uuid4()),
                                                                             "dari_nama": (dari or {}).get("nama") or "Pengawas",
                                                                             "at": datetime.now(timezone.utc).isoformat()}}, upsert=True)
            baru = baru or res.upserted_id is not None
        return {"ok": True, "sudah_dikirim_hari_ini": not baru}

    @router.get("/deadline-radar")
    async def deadline_radar(divisi_id: Optional[str] = None, user: dict = Depends(get_current_user)):
        g = await _guard(user, divisi_id)
        if not g["is_spv"]:
            divisi_id = g["divisi"]
        base = {"archived": {"$ne": True}, "status": {"$ne": "SELESAI"}}
        if divisi_id:
            base["divisi_id"] = divisi_id
        today = _today()
        d3 = _days_from_today(3)

        overdue = await db.tasks.find({**base, "deadline": {"$lt": today, "$ne": None}}, {"_id": 0}).sort("deadline", 1).to_list(500)
        today_tasks = await db.tasks.find({**base, "deadline": today}, {"_id": 0}).to_list(500)
        upcoming = await db.tasks.find({**base, "deadline": {"$gt": today, "$lte": d3}}, {"_id": 0}).sort("deadline", 1).to_list(500)

        anggota = await db.anggota.find({}, {"_id": 0}).to_list(500)
        anggota_map = {a["id"]: a["nama"] for a in anggota}
        divisi = await db.divisi.find({}, {"_id": 0}).to_list(200)
        divisi_map = {d["id"]: d["nama"] for d in divisi}

        def _decorate(rows):
            return [{
                **r,
                "penerima_nama": anggota_map.get(r.get("penerima_tugas_id"), r.get("penerima_tugas") or "-"),
                "divisi_nama": divisi_map.get(r.get("divisi_id"), "-"),
            } for r in rows]

        return {
            "overdue": _decorate(overdue),
            "today": _decorate(today_tasks),
            "upcoming": _decorate(upcoming),
            "summary": {
                "overdue": len(overdue),
                "today": len(today_tasks),
                "upcoming": len(upcoming),
            },
        }

    @router.get("/workload")
    async def workload(divisi_id: Optional[str] = None, user: dict = Depends(get_current_user)):
        g = await _guard(user, divisi_id)
        if not g["is_spv"]:
            divisi_id = g["divisi"]
        anggota_q = {}
        if divisi_id:
            anggota_q["divisi_id"] = divisi_id
        anggota = await db.anggota.find(anggota_q, {"_id": 0}).sort("urutan", 1).to_list(500)
        divisi = await db.divisi.find({}, {"_id": 0}).to_list(200)
        divisi_map = {d["id"]: d["nama"] for d in divisi}
        rows = []
        for a in anggota:
            base = {"penerima_tugas_id": a["id"], "archived": {"$ne": True}}
            active = await db.tasks.count_documents({**base, "status": {"$ne": "SELESAI"}})
            proses = await db.tasks.count_documents({**base, "status": {"$in": ["DALAM_PROSES", "MENUNGGU_REVIEW", "REVISI"]}})
            kendala = await db.tasks.count_documents({**base, "status": "TERKENDALA"})
            belum = await db.tasks.count_documents({**base, "status": "BELUM_MULAI"})
            overdue = await db.tasks.count_documents({**base, "status": {"$ne": "SELESAI"}, "deadline": {"$lt": _today(), "$ne": None}})
            rows.append({
                **a,
                "divisi_nama": divisi_map.get(a.get("divisi_id"), "-"),
                "aktif": active,
                "proses": proses,
                "kendala": kendala,
                "belum": belum,
                "overdue": overdue,
            })
        rows.sort(key=lambda x: x["aktif"], reverse=True)
        max_val = max([r["aktif"] for r in rows] + [1])
        return {"anggota": rows, "max": max_val}

    @router.get("/amaliyah-compliance")
    async def amaliyah_compliance(days: int = 7, user: dict = Depends(get_current_user)):
        g = await _guard(user)
        if not g["is_spv"]:
            raise HTTPException(403, "Data kepatuhan amaliyah hanya untuk SPV.")
        end = date.today()
        start = end - timedelta(days=days - 1)
        start_s, end_s = start.isoformat(), end.isoformat()
        items = await db.amaliyah_items.find({}, {"_id": 0}).sort("urutan", 1).to_list(500)
        entries = await db.amaliyah_entries.find(
            {"tanggal": {"$gte": start_s, "$lte": end_s}, "checked": True},
            {"_id": 0},
        ).to_list(20000)
        by_item = {}
        for e in entries:
            by_item[e["item_id"]] = by_item.get(e["item_id"], 0) + 1

        result = []
        for it in items:
            done = by_item.get(it["id"], 0)
            target = days
            pct = round(done / target * 100, 1) if target else 0
            result.append({**it, "done": done, "target": target, "pct": pct})
        result.sort(key=lambda x: x["pct"], reverse=True)
        total_target = sum(r["target"] for r in result) or 1
        total_done = sum(r["done"] for r in result)
        return {
            "days": days,
            "start": start_s,
            "end": end_s,
            "items": result,
            "overall_pct": round(total_done / total_target * 100, 1),
        }

    @router.get("/stagnant-tasks")
    async def stagnant_tasks(days: int = 3, user: dict = Depends(get_current_user)):
        g = await _guard(user)
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        stg_q = {
            "archived": {"$ne": True},
            "status": {"$in": ["BELUM_MULAI", "DALAM_PROSES", "TERKENDALA", "REVISI", "MENUNGGU_REVIEW"]},
            "updated_at": {"$lt": cutoff},
        }
        if not g["is_spv"]:
            stg_q["divisi_id"] = g["divisi"]
        rows = await db.tasks.find(stg_q, {"_id": 0}).sort("updated_at", 1).to_list(500)

        anggota = await db.anggota.find({}, {"_id": 0}).to_list(500)
        anggota_map = {a["id"]: a["nama"] for a in anggota}
        divisi = await db.divisi.find({}, {"_id": 0}).to_list(200)
        divisi_map = {d["id"]: d["nama"] for d in divisi}
        out = [{
            **r,
            "penerima_nama": anggota_map.get(r.get("penerima_tugas_id"), r.get("penerima_tugas") or "-"),
            "divisi_nama": divisi_map.get(r.get("divisi_id"), "-"),
            "hari_diam": (datetime.now(timezone.utc) - datetime.fromisoformat(r["updated_at"].replace("Z", "+00:00") if "Z" in r["updated_at"] else r["updated_at"])).days if r.get("updated_at") else 0,
        } for r in rows]
        return {"days_threshold": days, "tasks": out}

    @router.get("/division-progress")
    async def division_progress(user: dict = Depends(get_current_user)):
        g = await _guard(user)
        div_q = {} if g["is_spv"] else {"id": g["divisi"]}
        divisi = await db.divisi.find(div_q, {"_id": 0}).sort("urutan", 1).to_list(200)
        rows = []
        for d in divisi:
            base = {"divisi_id": d["id"], "archived": {"$ne": True}}
            total = await db.tasks.count_documents(base)
            selesai = await db.tasks.count_documents({**base, "status": "SELESAI"})
            terkendala = await db.tasks.count_documents({**base, "status": "TERKENDALA"})
            overdue = await db.tasks.count_documents({**base, "status": {"$ne": "SELESAI"}, "deadline": {"$lt": _today(), "$ne": None}})
            pct = round(selesai / total * 100, 1) if total else 0
            rows.append({**d, "total": total, "selesai": selesai, "terkendala": terkendala, "overdue": overdue, "pct": pct})
        return {"divisi": rows}

    @router.get("/workload-heatmap")
    async def workload_heatmap(user: dict = Depends(get_current_user)):
        """Matrix divisi × status untuk peta beban tim (heatmap)."""
        g = await _guard(user)
        statuses = ["BELUM_MULAI", "DALAM_PROSES", "TERKENDALA", "SELESAI", "OVERDUE"]
        div_q = {} if g["is_spv"] else {"id": g["divisi"]}
        divisi = await db.divisi.find(div_q, {"_id": 0}).sort("urutan", 1).to_list(200)
        today = _today()
        rows = []
        max_cell = 1
        for d in divisi:
            base = {"divisi_id": d["id"], "archived": {"$ne": True}}
            cells = {
                "BELUM_MULAI": await db.tasks.count_documents({**base, "status": "BELUM_MULAI"}),
                "DALAM_PROSES": await db.tasks.count_documents({**base, "status": {"$in": ["DALAM_PROSES", "MENUNGGU_REVIEW", "REVISI"]}}),
                "TERKENDALA": await db.tasks.count_documents({**base, "status": "TERKENDALA"}),
                "SELESAI": await db.tasks.count_documents({**base, "status": "SELESAI"}),
                "OVERDUE": await db.tasks.count_documents({**base, "status": {"$ne": "SELESAI"}, "deadline": {"$lt": today, "$ne": None}}),
            }
            total = await db.tasks.count_documents(base)
            active = cells["BELUM_MULAI"] + cells["DALAM_PROSES"] + cells["TERKENDALA"]
            for v in cells.values():
                max_cell = max(max_cell, v)
            rows.append({**d, "cells": cells, "total": total, "aktif": active})
        totals = {s: sum(r["cells"][s] for r in rows) for s in statuses}
        totals["total"] = sum(r["total"] for r in rows)
        return {"statuses": statuses, "divisi": rows, "max": max_cell, "totals": totals}

    @router.get("/user/{anggota_id}")
    async def user_monitoring(anggota_id: str, days: int = 7, user: dict = Depends(get_current_user)):
        """Combined per-anggota monitoring: deadline radar, workload, amaliyah compliance, stagnant tasks."""
        g = await _guard(user)
        ang = await db.anggota.find_one({"id": anggota_id}, {"_id": 0})
        if not ang:
            return {"error": "anggota_not_found"}
        if not g["is_spv"] and ang.get("divisi_id") != g["divisi"]:
            raise HTTPException(403, "Anggota ini di luar divisi Anda.")
        div = await db.divisi.find_one({"id": ang.get("divisi_id")}, {"_id": 0}) if ang.get("divisi_id") else None
        ang["divisi_nama"] = div.get("nama") if div else "-"
        ang["divisi_warna"] = div.get("warna") if div else "#059669"

        base = {"penerima_tugas_id": anggota_id, "archived": {"$ne": True}}
        today = _today()
        d3 = _days_from_today(3)

        overdue = await db.tasks.find({**base, "status": {"$ne": "SELESAI"}, "deadline": {"$lt": today, "$ne": None}}, {"_id": 0}).sort("deadline", 1).to_list(200)
        today_tasks = await db.tasks.find({**base, "status": {"$ne": "SELESAI"}, "deadline": today}, {"_id": 0}).to_list(200)
        upcoming = await db.tasks.find({**base, "status": {"$ne": "SELESAI"}, "deadline": {"$gt": today, "$lte": d3}}, {"_id": 0}).sort("deadline", 1).to_list(200)

        # Workload
        aktif = await db.tasks.count_documents({**base, "status": {"$ne": "SELESAI"}})
        selesai = await db.tasks.count_documents({**base, "status": "SELESAI"})
        proses = await db.tasks.count_documents({**base, "status": {"$in": ["DALAM_PROSES", "MENUNGGU_REVIEW", "REVISI"]}})
        kendala = await db.tasks.count_documents({**base, "status": "TERKENDALA"})
        belum = await db.tasks.count_documents({**base, "status": "BELUM_MULAI"})
        total = aktif + selesai
        pct = round(selesai / total * 100, 1) if total else 0

        # Stagnant tasks (user-scoped)
        cutoff = (datetime.now(timezone.utc) - timedelta(days=3)).isoformat()
        stg = await db.tasks.find({**base, "status": {"$in": ["BELUM_MULAI", "DALAM_PROSES", "TERKENDALA", "REVISI", "MENUNGGU_REVIEW"]}, "updated_at": {"$lt": cutoff}}, {"_id": 0}).sort("updated_at", 1).to_list(100)
        stg_out = []
        for r in stg:
            try:
                iso = r["updated_at"].replace("Z", "+00:00") if "Z" in (r.get("updated_at") or "") else r.get("updated_at")
                hari = (datetime.now(timezone.utc) - datetime.fromisoformat(iso)).days if iso else 0
            except Exception:
                hari = 0
            stg_out.append({**r, "hari_diam": hari})

        # Amaliyah compliance (only if linked to user)
        amal = {"overall_pct": 0, "items": [], "days": days, "start": "-", "end": "-", "linked": False}
        if ang.get("user_id"):
            end_d = date.today()
            start_d = end_d - timedelta(days=days - 1)
            items = await db.amaliyah_items.find({}, {"_id": 0}).sort("urutan", 1).to_list(500)
            entries = await db.amaliyah_entries.find({
                "tanggal": {"$gte": start_d.isoformat(), "$lte": end_d.isoformat()},
                "checked": True,
                "user_id": ang["user_id"],
            }, {"_id": 0}).to_list(20000)
            by_item = {}
            for e in entries:
                by_item[e["item_id"]] = by_item.get(e["item_id"], 0) + 1
            arr = []
            for it in items:
                done = by_item.get(it["id"], 0)
                pct_a = round(done / days * 100, 1) if days else 0
                arr.append({**it, "done": done, "target": days, "pct": pct_a})
            arr.sort(key=lambda x: x["pct"], reverse=True)
            total_target = len(items) * days or 1
            total_done = sum(a["done"] for a in arr)
            amal = {
                "overall_pct": round(total_done / total_target * 100, 1),
                "items": arr,
                "days": days,
                "start": start_d.isoformat(),
                "end": end_d.isoformat(),
                "linked": True,
            }

        return {
            "anggota": ang,
            "deadline": {
                "overdue": overdue, "today": today_tasks, "upcoming": upcoming,
                "summary": {"overdue": len(overdue), "today": len(today_tasks), "upcoming": len(upcoming)},
            },
            "workload": {
                "aktif": aktif, "selesai": selesai, "proses": proses, "kendala": kendala,
                "belum": belum, "total": total, "pct": pct,
            },
            "stagnant": stg_out,
            "amaliyah": amal,
        }

    return router
