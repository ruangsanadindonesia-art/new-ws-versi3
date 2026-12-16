import { useEffect, useState } from "react";
import { ResponsiveContainer, AreaChart, Area, XAxis, Tooltip, CartesianGrid } from "recharts";
import { donasiPublik } from "@/lib/api";
import { rupiah, tanggalPendek } from "./format";

const FONT = '"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

export default function DonasiPublik() {
  const [data, setData] = useState(null);
  const [gagal, setGagal] = useState(false);

  useEffect(() => {
    donasiPublik().then(setData).catch(() => setGagal(true));
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 antialiased" style={{ fontFamily: FONT }}>
      <div className="mx-auto max-w-2xl px-4 pb-16 pt-6 sm:pt-10">
        <header className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-sm font-semibold text-white">RS</div>
          <div>
            <p className="text-sm font-semibold leading-tight">Ruang Sanad</p>
            <p className="text-xs text-slate-500">Program donasi</p>
          </div>
        </header>

        <section className="mt-8">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Beasiswa Guru Ngaji &amp; Imam Masjid</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Pantau perkembangan dana yang terkumpul. Angka di halaman ini diperbarui oleh tim kami.
          </p>
        </section>

        {gagal && (
          <div className="mt-6 rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">
            Data belum bisa dimuat. Muat ulang halaman beberapa saat lagi.
          </div>
        )}

        {!gagal && !data && <p className="mt-12 text-center text-sm text-slate-500">Memuat data…</p>}

        {data && (
          <div className="mt-8 space-y-5">
            <section className="rounded-3xl bg-gradient-to-br from-emerald-600 to-teal-700 p-6 text-white shadow-lg shadow-emerald-900/10">
              <p className="text-sm font-medium text-emerald-100">Total dana terkumpul</p>
              <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">{rupiah(data.total_terkumpul)}</p>
              <div className="mt-5 grid grid-cols-2 gap-4 border-t border-white/15 pt-4">
                <div>
                  <p className="text-xs text-emerald-100">Jumlah donasi</p>
                  <p className="mt-0.5 text-lg font-semibold tabular-nums">{data.total_donasi}</p>
                </div>
                <div>
                  <p className="text-xs text-emerald-100">Program aktif</p>
                  <p className="mt-0.5 text-lg font-semibold tabular-nums">{data.program.length}</p>
                </div>
              </div>
            </section>

            {data.program.length > 0 && (
              <section className="space-y-3">
                <h2 className="px-1 text-sm font-semibold text-slate-500">Program</h2>
                {data.program.map((p) => {
                  const tercapai = p.persen >= 100;
                  return (
                    <article key={p.id} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <h3 className="font-semibold leading-snug">{p.nama}</h3>
                          {p.deskripsi && <p className="mt-1 text-sm leading-relaxed text-slate-600">{p.deskripsi}</p>}
                        </div>
                        {tercapai ? (
                          <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                            Tercapai
                          </span>
                        ) : (
                          <span className="shrink-0 text-sm font-semibold tabular-nums text-emerald-700">{p.persen}%</span>
                        )}
                      </div>

                      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${Math.min(100, p.persen)}%` }} />
                      </div>

                      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
                        <p>
                          <span className="font-semibold tabular-nums">{rupiah(p.terkumpul)}</span>
                          <span className="text-slate-500"> terkumpul</span>
                        </p>
                        <p className="text-slate-500">
                          dari <span className="tabular-nums">{rupiah(p.target)}</span>
                        </p>
                      </div>
                      <p className="mt-2 text-xs text-slate-400">
                        {p.jumlah_donasi} donasi
                        {p.selesai ? ` · berakhir ${tanggalPendek(p.selesai)}` : ""}
                      </p>
                    </article>
                  );
                })}
              </section>
            )}

            <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-semibold">Donasi harian</h2>
                <span className="text-xs text-slate-400">30 hari terakhir</span>
              </div>
              <div className="mt-4 h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.harian} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="donasiFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="#f1f5f9" />
                    <XAxis
                      dataKey="tanggal"
                      tickFormatter={(t) => t.slice(8)}
                      tick={{ fontSize: 11, fill: "#94a3b8" }}
                      axisLine={false}
                      tickLine={false}
                      interval={6}
                    />
                    <Tooltip
                      cursor={{ stroke: "#cbd5e1" }}
                      formatter={(v) => [rupiah(v), "Donasi"]}
                      labelFormatter={(t) => tanggalPendek(t)}
                      contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12, boxShadow: "0 4px 12px rgba(15,23,42,0.08)" }}
                    />
                    <Area type="monotone" dataKey="nominal" stroke="#059669" strokeWidth={2} fill="url(#donasiFill)" dot={false} activeDot={{ r: 4 }} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
              <h2 className="font-semibold">Donatur</h2>
              <p className="mt-1 text-xs text-slate-500">Hanya donatur yang memilih untuk ditampilkan namanya.</p>
              {data.donatur.length === 0 ? (
                <p className="mt-4 text-sm text-slate-500">Belum ada nama donatur yang ditampilkan.</p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-100">
                  {data.donatur.map((d, i) => (
                    <li key={i} className="flex items-center gap-3 py-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-sm font-semibold text-emerald-700">
                        {d.nama.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-medium">{d.nama}</p>
                        <p className="text-xs text-slate-500">
                          {d.program} · {tanggalPendek(d.tanggal)}
                        </p>
                      </div>
                      <p className="shrink-0 text-sm font-semibold tabular-nums">{rupiah(d.nominal)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="pt-2 text-center text-xs text-slate-400">Diperbarui {tanggalPendek(data.diperbarui)}</p>
          </div>
        )}
      </div>
    </div>
  );
}
