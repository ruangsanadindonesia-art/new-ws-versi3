import { useEffect, useMemo, useState } from "react";
import {
  donasiListProgram, donasiBuatProgram, donasiUbahProgram,
  donasiListMasuk, donasiCatatMasuk, donasiUbahMasuk, donasiHapusMasuk,
} from "@/lib/api";
import { rupiah, tanggalPendek, hariIniIso } from "./format";

const KOSONG_PROGRAM = { nama: "", deskripsi: "", target: "", mulai: hariIniIso(), selesai: "", aktif: true };
const KOSONG_DONASI = { program_id: "", tanggal: hariIniIso(), nominal: "", nama_donatur: "", tampil_nama: false, metode: "TRANSFER", catatan: "" };

function errText(e) {
  return e?.response?.data?.detail || e?.message || "Terjadi kesalahan.";
}

export default function DonasiKelola() {
  const [programs, setPrograms] = useState([]);
  const [masuk, setMasuk] = useState([]);
  const [formProgram, setFormProgram] = useState(KOSONG_PROGRAM);
  const [editProgramId, setEditProgramId] = useState(null);
  const [formDonasi, setFormDonasi] = useState(KOSONG_DONASI);
  const [editDonasiId, setEditDonasiId] = useState(null);
  const [pesan, setPesan] = useState("");
  const [filterProgram, setFilterProgram] = useState("");

  const muatProgram = () => donasiListProgram().then(setPrograms);
  const muatMasuk = () => donasiListMasuk(filterProgram || undefined).then(setMasuk);

  useEffect(() => { muatProgram().catch((e) => setPesan(errText(e))); }, []);
  useEffect(() => { muatMasuk().catch((e) => setPesan(errText(e))); }, [filterProgram]); // eslint-disable-line react-hooks/exhaustive-deps

  const namaProgram = useMemo(() => Object.fromEntries(programs.map((p) => [p.id, p.nama])), [programs]);
  const total = useMemo(() => masuk.reduce((s, d) => s + (Number(d.nominal) || 0), 0), [masuk]);

  async function simpanProgram(e) {
    e.preventDefault();
    const body = { ...formProgram, target: Number(formProgram.target), selesai: formProgram.selesai || null };
    try {
      if (editProgramId) await donasiUbahProgram(editProgramId, body);
      else await donasiBuatProgram(body);
      setFormProgram(KOSONG_PROGRAM);
      setEditProgramId(null);
      setPesan("Program tersimpan.");
      muatProgram();
    } catch (err) {
      setPesan(errText(err));
    }
  }

  async function simpanDonasi(e) {
    e.preventDefault();
    const body = { ...formDonasi, nominal: Number(formDonasi.nominal) };
    try {
      if (editDonasiId) await donasiUbahMasuk(editDonasiId, body);
      else await donasiCatatMasuk(body);
      setFormDonasi({ ...KOSONG_DONASI, program_id: formDonasi.program_id });
      setEditDonasiId(null);
      setPesan("Donasi tersimpan.");
      muatMasuk();
    } catch (err) {
      setPesan(errText(err));
    }
  }

  async function hapusDonasi(d) {
    if (!window.confirm(`Hapus donasi ${rupiah(d.nominal)} dari ${d.nama_donatur || "donatur anonim"}?`)) return;
    try {
      await donasiHapusMasuk(d.id);
      muatMasuk();
    } catch (err) {
      setPesan(errText(err));
    }
  }

  function mulaiEditDonasi(d) {
    setEditDonasiId(d.id);
    setFormDonasi({
      program_id: d.program_id, tanggal: d.tanggal, nominal: d.nominal, nama_donatur: d.nama_donatur || "",
      tampil_nama: !!d.tampil_nama, metode: d.metode || "TRANSFER", catatan: d.catatan || "",
    });
  }

  function mulaiEditProgram(p) {
    setEditProgramId(p.id);
    setFormProgram({ nama: p.nama, deskripsi: p.deskripsi || "", target: p.target, mulai: p.mulai, selesai: p.selesai || "", aktif: !!p.aktif });
  }

  const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none";
  const label = "mb-1 block text-xs font-medium text-slate-600";

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Kelola Donasi Beasiswa</h1>
          <p className="text-sm text-slate-500">Data di sini hanya terlihat oleh SPV. Halaman publik: /donasi</p>
        </div>
        <a href="/donasi" target="_blank" rel="noreferrer" className="text-sm font-medium text-emerald-700 underline">
          Buka halaman publik
        </a>
      </header>

      {pesan && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{pesan}</div>}

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 font-semibold text-slate-900">{editProgramId ? "Ubah program" : "Program baru"}</h2>
        <form onSubmit={simpanProgram} className="grid gap-3 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className={label}>Nama program</label>
            <input className={input} required value={formProgram.nama} onChange={(e) => setFormProgram({ ...formProgram, nama: e.target.value })} />
          </div>
          <div className="md:col-span-2">
            <label className={label}>Deskripsi (tampil di halaman publik)</label>
            <textarea className={input} rows={2} value={formProgram.deskripsi} onChange={(e) => setFormProgram({ ...formProgram, deskripsi: e.target.value })} />
          </div>
          <div>
            <label className={label}>Target (Rp)</label>
            <input className={input} type="number" min="1" required value={formProgram.target} onChange={(e) => setFormProgram({ ...formProgram, target: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={label}>Mulai</label>
              <input className={input} type="date" required value={formProgram.mulai} onChange={(e) => setFormProgram({ ...formProgram, mulai: e.target.value })} />
            </div>
            <div>
              <label className={label}>Berakhir (opsional)</label>
              <input className={input} type="date" value={formProgram.selesai} onChange={(e) => setFormProgram({ ...formProgram, selesai: e.target.value })} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 md:col-span-2">
            <input type="checkbox" checked={formProgram.aktif} onChange={(e) => setFormProgram({ ...formProgram, aktif: e.target.checked })} />
            Tampilkan di halaman publik
          </label>
          <div className="flex gap-2 md:col-span-2">
            <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
              {editProgramId ? "Simpan perubahan" : "Tambah program"}
            </button>
            {editProgramId && (
              <button type="button" onClick={() => { setEditProgramId(null); setFormProgram(KOSONG_PROGRAM); }} className="rounded-lg border px-4 py-2 text-sm">
                Batal
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 font-semibold text-slate-900">{editDonasiId ? "Ubah donasi" : "Catat donasi masuk"}</h2>
        <form onSubmit={simpanDonasi} className="grid gap-3 md:grid-cols-2">
          <div>
            <label className={label}>Program</label>
            <select className={input} required value={formDonasi.program_id} onChange={(e) => setFormDonasi({ ...formDonasi, program_id: e.target.value })}>
              <option value="">Pilih program</option>
              {programs.map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={label}>Tanggal</label>
              <input className={input} type="date" required value={formDonasi.tanggal} onChange={(e) => setFormDonasi({ ...formDonasi, tanggal: e.target.value })} />
            </div>
            <div>
              <label className={label}>Nominal (Rp)</label>
              <input className={input} type="number" min="1" required value={formDonasi.nominal} onChange={(e) => setFormDonasi({ ...formDonasi, nominal: e.target.value })} />
            </div>
          </div>
          <div>
            <label className={label}>Nama donatur</label>
            <input className={input} value={formDonasi.nama_donatur} onChange={(e) => setFormDonasi({ ...formDonasi, nama_donatur: e.target.value })} />
          </div>
          <div>
            <label className={label}>Metode</label>
            <select className={input} value={formDonasi.metode} onChange={(e) => setFormDonasi({ ...formDonasi, metode: e.target.value })}>
              <option>TRANSFER</option>
              <option>QRIS</option>
              <option>TUNAI</option>
              <option>LAINNYA</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className={label}>Catatan internal (tidak tampil ke publik)</label>
            <input className={input} value={formDonasi.catatan} onChange={(e) => setFormDonasi({ ...formDonasi, catatan: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 md:col-span-2">
            <input type="checkbox" checked={formDonasi.tampil_nama} onChange={(e) => setFormDonasi({ ...formDonasi, tampil_nama: e.target.checked })} />
            Donatur setuju namanya ditampilkan di halaman publik
          </label>
          <div className="flex gap-2 md:col-span-2">
            <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
              {editDonasiId ? "Simpan perubahan" : "Catat donasi"}
            </button>
            {editDonasiId && (
              <button type="button" onClick={() => { setEditDonasiId(null); setFormDonasi(KOSONG_DONASI); }} className="rounded-lg border px-4 py-2 text-sm">
                Batal
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">Daftar donasi masuk</h2>
          <div className="flex items-center gap-2 text-sm">
            <select className="rounded-lg border border-slate-300 px-2 py-1" value={filterProgram} onChange={(e) => setFilterProgram(e.target.value)}>
              <option value="">Semua program</option>
              {programs.map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}
            </select>
            <span className="text-slate-600">Total: <strong>{rupiah(total)}</strong></span>
          </div>
        </div>
        {masuk.length === 0 ? (
          <p className="text-sm text-slate-500">Belum ada donasi.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Tanggal</th>
                  <th className="pr-3">Program</th>
                  <th className="pr-3">Donatur</th>
                  <th className="pr-3 text-right">Nominal</th>
                  <th className="pr-3">Tampil</th>
                  <th className="pr-3">Catatan</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {masuk.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2 pr-3 whitespace-nowrap">{tanggalPendek(d.tanggal)}</td>
                    <td className="pr-3">{namaProgram[d.program_id] || "-"}</td>
                    <td className="pr-3">{d.nama_donatur || <span className="text-slate-400">anonim</span>}</td>
                    <td className="pr-3 text-right font-medium whitespace-nowrap">{rupiah(d.nominal)}</td>
                    <td className="pr-3">{d.tampil_nama ? "Ya" : "Tidak"}</td>
                    <td className="pr-3 max-w-[180px] truncate text-slate-500">{d.catatan}</td>
                    <td className="whitespace-nowrap text-right">
                      <button onClick={() => mulaiEditDonasi(d)} className="mr-2 text-emerald-700 hover:underline">Ubah</button>
                      <button onClick={() => hapusDonasi(d)} className="text-rose-600 hover:underline">Hapus</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 font-semibold text-slate-900">Daftar program</h2>
        <ul className="divide-y divide-slate-100 text-sm">
          {programs.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <strong>{p.nama}</strong> · target {rupiah(p.target)} · {p.aktif ? "tampil publik" : "disembunyikan"}
              </span>
              <button onClick={() => mulaiEditProgram(p)} className="text-emerald-700 hover:underline">Ubah</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
