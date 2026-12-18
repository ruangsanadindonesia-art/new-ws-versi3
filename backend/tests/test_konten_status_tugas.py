"""Pemetaan status konten → status tugas: shooted/scripted di workspace produksi mulai sebagai Belum mulai."""
import konten as K


def test_shooted_dan_scripted_produksi_belum_mulai():
    assert K.status_tugas("VIDEO", "SHOOTED") == "BELUM_MULAI"
    assert K.status_tugas("VIDEO_IKLAN", "SHOOTED") == "BELUM_MULAI"
    assert K.status_tugas("DESAIN", "SCRIPTED") == "BELUM_MULAI"
    assert K.status_tugas("DESAIN_IKLAN", "SCRIPTED") == "BELUM_MULAI"


def test_setelah_mulai_edit_design_dikerjakan():
    assert K.status_tugas("VIDEO", "EDITING") == "DALAM_PROSES"
    assert K.status_tugas("DESAIN", "DESIGN") == "DALAM_PROSES"


def test_scripted_teks_tetap_dikerjakan_bukan_produksi():
    assert K.status_tugas("TEKS", "SCRIPTED") == "DALAM_PROSES"


def test_status_generik_tidak_berubah():
    assert K.status_tugas("VIDEO", "IDE") == "BELUM_MULAI"
    assert K.status_tugas("VIDEO", "REVIEW") == "MENUNGGU_REVIEW"
    assert K.status_tugas("VIDEO", "POSTING") == "DALAM_PROSES"
