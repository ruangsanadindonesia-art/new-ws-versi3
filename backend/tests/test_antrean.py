from datetime import datetime

import konten as K


def _k(**kw):
    base = {"jenis": "REELS", "platforms": ["IG", "TIKTOK"], "jadwal": {}, "up_jobs": [], "tanggal_tayang": "2026-12-20", "jam_tayang": "19:00"}
    base.update(kw)
    return base


def test_belum_dikirim_dan_terjadwal():
    now = datetime(2026, 12, 19, 10, 0)
    k = _k(jadwal={"IG": {"tanggal": "2026-12-20", "jam": "19:00"}, "TIKTOK": {"tanggal": "2026-12-21", "jam": "20:00"}})
    rows = {r["platform"]: r for r in K.baris_antrean(k, now)}
    assert rows["IG"]["state"] == "belum_dikirim" and rows["IG"]["perlu"] is False
    assert rows["TIKTOK"]["state"] == "belum_dikirim"


def test_lewat_jam_perlu_tindakan():
    now = datetime(2026, 12, 21, 10, 0)
    k = _k(jadwal={"IG": {"tanggal": "2026-12-20", "jam": "19:00"}, "TIKTOK": {"tanggal": "2026-12-22", "jam": "20:00"}})
    rows = {r["platform"]: r for r in K.baris_antrean(k, now)}
    assert rows["IG"]["state"] == "lewat" and rows["IG"]["perlu"] is True
    assert rows["TIKTOK"]["state"] == "belum_dikirim"


def test_status_job_terakhir_dipakai():
    now = datetime(2026, 12, 19, 10, 0)
    jobs = [
        {"platform": "instagram", "status": "error", "pesan": "rate limit", "at": "1"},
        {"platform": "instagram", "status": "scheduled", "at": "2"},  # percobaan terbaru
        {"platform": "tiktok", "status": "success", "post_url": "https://tiktok.com/x", "at": "3"},
    ]
    rows = {r["platform"]: r for r in K.baris_antrean(_k(up_jobs=jobs), now)}
    assert rows["IG"]["state"] == "terjadwal"
    assert rows["TIKTOK"]["state"] == "tayang" and rows["TIKTOK"]["post_url"] == "https://tiktok.com/x"


def test_gagal_perlu_tindakan():
    now = datetime(2026, 12, 19, 10, 0)
    rows = K.baris_antrean(_k(up_jobs=[{"platform": "instagram", "status": "error", "pesan": "Jam sudah lewat"}]), now)
    ig = [r for r in rows if r["platform"] == "IG"][0]
    assert ig["state"] == "gagal" and ig["perlu"] and ig["pesan"] == "Jam sudah lewat"


def test_konten_manual_tidak_diberi_state_otomatis():
    now = datetime(2026, 12, 19, 10, 0)
    rows = K.baris_antrean(_k(jenis="STORY", platforms=["STORY"]), now)
    assert len(rows) == 1 and rows[0]["state"] == "manual" and rows[0]["perlu"] is False


def test_iklan_tidak_masuk_antrean():
    now = datetime(2026, 12, 19, 10, 0)
    assert K.baris_antrean(_k(platforms=["IKLAN"]), now) == []


def test_platform_yang_sama_dianggap_satu_job():
    now = datetime(2026, 12, 19, 10, 0)
    rows = K.baris_antrean(_k(platforms=["SHORT", "YT"]), now)
    assert [r["platform"] for r in rows] == ["SHORT", "YT"]  # tampil dua baris, pengiriman dedup di _rencana_kirim


def test_error_sistem_tampil_di_antrean():
    now = datetime(2026, 12, 19, 10, 0)
    jobs = [{"platform": "-", "status": "error", "pesan": "UPLOADPOST_API_KEY belum diatur"}]
    rows = K.baris_antrean(_k(up_jobs=jobs), now)
    sistem = [r for r in rows if r["platform"] == "-"]
    assert len(sistem) == 1 and sistem[0]["perlu"] and "API_KEY" in sistem[0]["pesan"]
