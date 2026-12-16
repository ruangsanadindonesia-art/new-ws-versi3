from datetime import date

from donasi import ringkas_publik

HARI_INI = date(2026, 12, 16)

PROGRAM = [
    {"id": "p1", "nama": "Beasiswa guru ngaji", "deskripsi": "", "target": 100_000_000, "mulai": "2026-12-01", "aktif": True},
    {"id": "p2", "nama": "Program lama", "deskripsi": "", "target": 5_000_000, "mulai": "2025-01-01", "aktif": False},
]

DONASI = [
    {"id": "d1", "program_id": "p1", "tanggal": "2026-12-16", "nominal": 2_000_000,
     "nama_donatur": "Budi", "tampil_nama": True, "catatan": "RAHASIA-INTERNAL", "dibuat_at": "2026-12-16T01:00"},
    {"id": "d2", "program_id": "p1", "tanggal": "2026-12-15", "nominal": 3_000_000,
     "nama_donatur": "Siti", "tampil_nama": False, "catatan": "jangan tampil", "dibuat_at": "2026-12-15T01:00"},
    {"id": "d3", "program_id": "p2", "tanggal": "2026-12-10", "nominal": 1_000_000,
     "nama_donatur": "Ahmad", "tampil_nama": True, "catatan": "", "dibuat_at": "2026-12-10T01:00"},
]


def test_total_dan_persen():
    out = ringkas_publik(PROGRAM, DONASI, HARI_INI)
    assert out["total_terkumpul"] == 6_000_000
    assert out["total_donasi"] == 3
    prog = {p["id"]: p for p in out["program"]}
    assert prog["p1"]["terkumpul"] == 5_000_000
    assert prog["p1"]["persen"] == 5
    assert prog["p1"]["jumlah_donasi"] == 2


def test_program_nonaktif_tidak_tampil_tapi_tetap_dihitung_di_total():
    out = ringkas_publik(PROGRAM, DONASI, HARI_INI)
    ids = [p["id"] for p in out["program"]]
    assert "p2" not in ids
    assert out["total_terkumpul"] == 6_000_000


def test_anonim_tidak_menyebut_nama():
    out = ringkas_publik(PROGRAM, DONASI, HARI_INI)
    nama = [d["nama"] for d in out["donatur"]]
    assert nama == ["Budi"]  # Siti anonim; Ahmad dari program yang disembunyikan
    assert "Siti" not in str(out)
    assert "Ahmad" not in str(out)


def test_setiap_program_punya_harian_donatur_dan_sisa():
    out = ringkas_publik(PROGRAM, DONASI, HARI_INI)
    prog = {p["id"]: p for p in out["program"]}
    p1 = prog["p1"]
    assert p1["sisa"] == 95_000_000
    assert len(p1["harian"]) == 30
    assert p1["harian"][-1]["nominal"] == 2_000_000
    assert [d["nama"] for d in p1["donatur"]] == ["Budi"]
    assert p1["donasi_7_hari"] == 2
    assert p1["hari_tersisa"] is None
    assert "p2" not in prog


def test_catatan_internal_tidak_pernah_keluar():
    out = ringkas_publik(PROGRAM, DONASI, HARI_INI)
    teks = repr(out)
    assert "RAHASIA-INTERNAL" not in teks
    assert "jangan tampil" not in teks


def test_deret_harian_30_hari_dan_isi_benar():
    out = ringkas_publik(PROGRAM, DONASI, HARI_INI)
    assert len(out["harian"]) == 30
    assert out["harian"][-1] == {"tanggal": "2026-12-16", "nominal": 2_000_000}
    assert out["harian"][0]["tanggal"] == "2026-11-17"  # 30 hari termasuk hari ini


def test_target_nol_tidak_error_dan_persen_dibatasi_100():
    prog = [{"id": "x", "nama": "x", "target": 0, "mulai": "2026-12-01", "aktif": True}]
    don = [{"id": "y", "program_id": "x", "tanggal": "2026-12-16", "nominal": 50, "nama_donatur": "", "tampil_nama": False}]
    assert ringkas_publik(prog, don, HARI_INI)["program"][0]["persen"] == 0

    prog[0]["target"] = 10
    assert ringkas_publik(prog, don, HARI_INI)["program"][0]["persen"] == 100


def test_kumulatif_naik_dan_berakhir_di_total_program():
    out = ringkas_publik(PROGRAM, DONASI, HARI_INI)
    p1 = {p["id"]: p for p in out["program"]}["p1"]
    kum = [k["nominal"] for k in p1["kumulatif"]]
    assert len(kum) == 30
    assert all(a <= b for a, b in zip(kum, kum[1:]))
    assert kum[-1] == p1["terkumpul"] == 5_000_000


def test_harian_per_program_kolom_sesuai_program_aktif():
    out = ringkas_publik(PROGRAM, DONASI, HARI_INI)
    baris = out["harian_per_program"]
    assert len(baris) == 30
    last = baris[-1]
    assert last["tanggal"] == "2026-12-16"
    assert last["p1"] == 2_000_000
    assert "p2" not in last  # program nonaktif tidak punya kolom
