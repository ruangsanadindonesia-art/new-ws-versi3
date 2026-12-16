import { useEffect, useState } from "react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { donasiPublik } from "@/lib/api";
import { rupiah, rupiahSingkat, tanggalPendek } from "./format";

export default function DonasiPublik() {
  const [data, setData] = useState(null);
  const [gagal, setGagal] = useState(false);

  useEffect(() => {
    donasiPublik()
      .then(setData)
      .catch(() => setGagal(true));
  }, []);

  return (
    <div className="min-h-screen bg-emerald-50/40 text-slate-800">
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
        <header className="space-y-2 text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Ruang Sanad</p>
          <h1 className="text-2xl font-bold text-slate-900">Beasiswa Guru Ngaji &amp; Imam Masjid</h1>
          <p className="text-sm text-slate-600">
            Pantau dana yang sudah terkumpul. Angka di halaman ini diperbarui oleh tim kami.
          </p>
        </header>

        {gagal && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-center text-sm text-rose-700">
            Data belum bisa dimuat. Coba muat ulang halaman beberapa saat lagi.
          </div>
        )}

        {!gagal && !data && <div className="py-12 text-center text-sm text-slate-500">Memuat data…</div>}

        {data && (
          <>
            <section className="rounded-2xl border border-emerald-100 bg-white p-6 text-center shadow-sm">
              <p className="text-sm text-slate-500">Total dana terkumpul</p>
              <p className="mt-1 text-4xl font-bold text-emerald-700">{rupiah(data.total_terkumpul)}</p>
              <p className="mt-1 text-sm text-slate-500">dari {data.total_donasi} donasi</p>
            </section>

            {data.program.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">Program</h2>
                {data.program.map((p) => (
                  <div key={p.id} className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900">{p.nama}</p>
                        {p.deskripsi && <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{p.deskripsi}</p>}
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-800">
                        {p.persen >= 100 ? "Target tercapai" : `${p.persen}%`}
                      </span>
                    </div>
                    <div className="mt-4 h-3 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${p.persen}%` }} />
                    </div>
                    <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm text-slate-600">
                      <span>
                        Terkumpul <strong className="text-slate-900">{rupiah(p.terkumpul)}</strong>
                      </span>
                      <span>Target {rupiah(p.target)}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {p.jumlah_donasi} donasi
                      {p.selesai ? ` · berakhir ${tanggalPendek(p.selesai)}` : ""}
                    </p>
                  </div>
                ))}
              </section>
            )}

            <section className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm">
              <h2 className="mb-3 text-lg font-semibold text-slate-900">Donasi 30 hari terakhir</h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.harian} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="tanggal" tickFormatter={(t) => t.slice(8)} tick={{ fontSize: 11 }} interval={4} />
                    <YAxis tickFormatter={rupiahSingkat} tick={{ fontSize: 11 }} width={64} />
                    <Tooltip formatter={(v) => rupiah(v)} labelFormatter={(t) => tanggalPendek(t)} />
                    <Area type="monotone" dataKey="nominal" stroke="#059669" fill="#a7f3d0" name="Donasi" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm">
              <h2 className="mb-1 text-lg font-semibold text-slate-900">Terima kasih, para donatur</h2>
              <p className="mb-3 text-xs text-slate-500">Hanya donatur yang memilih untuk ditampilkan namanya.</p>
              {data.donatur.length === 0 ? (
                <p className="text-sm text-slate-500">Belum ada nama donatur yang ditampilkan.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.donatur.map((d, i) => (
                    <li key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0">
                        <span className="font-medium text-slate-900">{d.nama}</span>
                        <span className="block break-words text-xs text-slate-500">
                          {d.program} · {tanggalPendek(d.tanggal)}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold text-emerald-700">{rupiah(d.nominal)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="text-center text-xs text-slate-400">Diperbarui {tanggalPendek(data.diperbarui)}</p>
          </>
        )}
      </div>
    </div>
  );
}
