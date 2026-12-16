import { useEffect, useMemo, useState } from "react";
import { ResponsiveContainer, AreaChart, Area, XAxis, Tooltip, CartesianGrid } from "recharts";
import { donasiPublik } from "@/lib/api";
import SanadLogo from "@/components/SanadLogo";
import { rupiah, tanggalPendek } from "./format";

const FONT = '"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const KUNCI_TUTUP = "donasi_ticker_tutup";

export default function DonasiPublik() {
  const [data, setData] = useState(null);
  const [gagal, setGagal] = useState(false);

  useEffect(() => {
    donasiPublik().then(setData).catch(() => setGagal(true));
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 antialiased" style={{ fontFamily: FONT }}>
      <div className="mx-auto max-w-2xl px-4 pb-32 pt-6 sm:pt-10">
        <header>
          <SanadLogo variant="full" size={76} />
        </header>

        <section className="mt-8">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Bersama Menjaga Cahaya Ilmu</h1>
          <blockquote className="mt-4 border-l-2 border-emerald-500 pl-4">
            <p className="text-sm leading-relaxed text-slate-700">
              "Apabila anak Adam meninggal dunia, terputuslah amalnya kecuali dari tiga perkara: sedekah jariyah, ilmu yang
              bermanfaat, atau anak shalih yang mendoakannya."
            </p>
            <footer className="mt-1 text-xs text-slate-500">HR. Muslim</footer>
          </blockquote>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Dukung guru ngaji dan imam masjid yang setiap hari mengajarkan Al-Qur'an. Setiap donasi menjadi bagian dari
            amal yang terus mengalir.
          </p>
        </section>

        {gagal && (
          <div className="mt-6 rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">
            Data belum bisa dimuat. Muat ulang halaman beberapa saat lagi.
          </div>
        )}

        {!gagal && !data && <p className="mt-12 text-center text-sm text-slate-500">Memuat data…</p>}

        {data && (
          <div className="mt-8 space-y-6">
            <TotalDashboard data={data} />
            <ProgramDashboards programs={data.program} />
            <TotalChart harian={data.harian} />
            <p className="pt-2 text-center text-xs text-slate-400">Diperbarui {tanggalPendek(data.diperbarui)}</p>
          </div>
        )}
      </div>

      {data && <DonorTicker donatur={data.donatur} />}
    </div>
  );
}

/* ---------------------------------------------------------------- total */

function TotalDashboard({ data }) {
  return (
    <section className="rounded-3xl bg-gradient-to-br from-emerald-600 to-teal-700 p-6 text-white shadow-lg shadow-emerald-900/10">
      <p className="text-sm font-medium text-emerald-100">Total dana terkumpul</p>
      <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">{rupiah(data.total_terkumpul)}</p>
      <div className="mt-5 grid grid-cols-3 gap-3 border-t border-white/15 pt-4">
        <Stat label="Donasi" value={data.total_donasi} />
        <Stat label="7 hari terakhir" value={data.donasi_7_hari} />
        <Stat label="Program aktif" value={data.program.length} />
      </div>
    </section>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <p className="text-xs text-emerald-100">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

/* ---------------------------------------------------------------- per program */

function ProgramDashboards({ programs }) {
  const [aktif, setAktif] = useState(0);
  if (programs.length === 0) return null;
  const p = programs[Math.min(aktif, programs.length - 1)];

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-500">Dashboard per program</h2>
      </div>

      {programs.length > 1 && (
        <div role="tablist" aria-label="Pilih program" className="flex gap-2 overflow-x-auto pb-1">
          {programs.map((prog, i) => (
            <button
              key={prog.id}
              role="tab"
              aria-selected={i === aktif}
              onClick={() => setAktif(i)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition ${
                i === aktif ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-slate-900"
              }`}
            >
              {prog.nama}
            </button>
          ))}
        </div>
      )}

      <ProgramCard key={p.id} p={p} />
    </section>
  );
}

function ProgramCard({ p }) {
  const tercapai = p.persen >= 100;
  const sisaHari = p.hari_tersisa;
  const mendesak = sisaHari !== null && sisaHari <= 14;
  const sangatMendesak = sisaHari !== null && sisaHari <= 3;

  return (
    <article className="space-y-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
      <div>
        <h3 className="text-lg font-semibold leading-snug">{p.nama}</h3>
        {p.deskripsi && <p className="mt-1 text-sm leading-relaxed text-slate-600">{p.deskripsi}</p>}
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-2xl font-bold tabular-nums text-emerald-700">{rupiah(p.terkumpul)}</p>
          <p className="text-sm font-semibold tabular-nums text-slate-700">{p.persen}%</p>
        </div>
        <div className="relative mt-3 h-3 w-full rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-700"
            style={{ width: `${Math.min(100, p.persen)}%` }}
          />
          {[25, 50, 75].map((m) => (
            <span
              key={m}
              className="absolute top-1/2 h-4 w-px -translate-y-1/2 bg-slate-300"
              style={{ left: `${m}%` }}
              aria-hidden="true"
            />
          ))}
        </div>
        <div className="mt-2 flex justify-between text-xs text-slate-500">
          <span>0</span>
          <span>Target {rupiah(p.target)}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-xs text-slate-500">{tercapai ? "Status" : "Masih dibutuhkan"}</p>
          <p className="mt-1 text-sm font-semibold tabular-nums">
            {tercapai ? "Target tercapai" : rupiah(p.sisa)}
          </p>
        </div>
        <div
          className={`rounded-xl p-3 ${
            sangatMendesak ? "bg-rose-50" : mendesak ? "bg-amber-50" : "bg-slate-50"
          }`}
        >
          <p className={`text-xs ${sangatMendesak ? "text-rose-700" : mendesak ? "text-amber-700" : "text-slate-500"}`}>
            {sisaHari === null ? "Periode" : "Sisa waktu"}
          </p>
          <p
            className={`mt-1 text-sm font-semibold ${
              sangatMendesak ? "text-rose-700" : mendesak ? "text-amber-800" : "text-slate-900"
            }`}
          >
            {sisaHari === null ? "Tanpa batas" : sisaHari === 0 ? "Berakhir hari ini" : `${sisaHari} hari lagi`}
          </p>
        </div>
      </div>

      <p className="text-sm text-slate-600">
        {p.donasi_7_hari > 0
          ? `${p.donasi_7_hari} donasi masuk dalam 7 hari terakhir.`
          : "Belum ada donasi dalam 7 hari terakhir."}{" "}
        <span className="text-slate-400">Total {p.jumlah_donasi} donasi.</span>
      </p>

      <div>
        <p className="mb-2 text-xs font-medium text-slate-500">Donasi harian · 30 hari terakhir</p>
        <div className="h-36 w-full">
          <MiniChart harian={p.harian} />
        </div>
      </div>

      {p.donatur.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-medium text-slate-500">Donatur program ini</p>
          <ul className="divide-y divide-slate-100">
            {p.donatur.slice(0, 5).map((d, i) => (
              <DonaturRow key={i} d={d} tampilProgram={false} />
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

/* ---------------------------------------------------------------- charts */

function MiniChart({ harian }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={harian} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
        <defs>
          <linearGradient id="fillProgram" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity={0.25} />
            <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="#f1f5f9" />
        <XAxis dataKey="tanggal" tickFormatter={(t) => t.slice(8)} tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} interval={6} />
        <Tooltip
          cursor={{ stroke: "#cbd5e1" }}
          formatter={(v) => [rupiah(v), "Donasi"]}
          labelFormatter={(t) => tanggalPendek(t)}
          contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }}
        />
        <Area type="monotone" dataKey="nominal" stroke="#059669" strokeWidth={2} fill="url(#fillProgram)" dot={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

function TotalChart({ harian }) {
  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-semibold">Donasi harian · semua program</h2>
        <span className="text-xs text-slate-400">30 hari terakhir</span>
      </div>
      <div className="mt-4 h-44 w-full">
        <MiniChart harian={harian} />
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- donatur */

function DonaturRow({ d, tampilProgram = true }) {
  return (
    <li className="flex items-center gap-3 py-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-sm font-semibold text-emerald-700">
        {d.nama.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium">{d.nama}</p>
        <p className="text-xs text-slate-500">
          {tampilProgram && d.program ? `${d.program} · ` : ""}
          {tanggalPendek(d.tanggal)}
        </p>
      </div>
      <p className="shrink-0 text-sm font-semibold tabular-nums">{rupiah(d.nominal)}</p>
    </li>
  );
}

/**
 * Ticker ucapan donatur: satu kartu kecil di bawah layar, berganti setiap 6 detik.
 * Tidak modal, tidak menutupi konten, bisa ditutup, dan tidak muncul lagi setelah ditutup pada sesi ini.
 * Dinonaktifkan bila pengguna memilih "kurangi gerakan" atau tidak ada donatur bernama.
 */
function DonorTicker({ donatur }) {
  const daftar = useMemo(() => donatur.slice(0, 20), [donatur]);
  const [idx, setIdx] = useState(0);
  const [tampil, setTampil] = useState(false);
  const [ditutup, setDitutup] = useState(() => {
    try { return sessionStorage.getItem(KUNCI_TUTUP) === "1"; } catch { return false; }
  });
  const [jeda, setJeda] = useState(false);

  useEffect(() => {
    if (ditutup || daftar.length === 0) return undefined;
    const mulai = setTimeout(() => setTampil(true), 2500);
    return () => clearTimeout(mulai);
  }, [ditutup, daftar.length]);

  useEffect(() => {
    if (!tampil || jeda || ditutup || daftar.length === 0) return undefined;
    const id = setInterval(() => setIdx((i) => (i + 1) % daftar.length), 6000);
    return () => clearInterval(id);
  }, [tampil, jeda, ditutup, daftar.length]);

  if (ditutup || daftar.length === 0) return null;
  const d = daftar[idx % daftar.length];
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  function tutup() {
    setTampil(false);
    setDitutup(true);
    try { sessionStorage.setItem(KUNCI_TUTUP, "1"); } catch { /* abaikan */ }
  }

  return (
    <div
      className={`fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 transition-all duration-500 ${
        tampil ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"
      } ${reduce ? "transition-none" : ""}`}
      aria-live="polite"
      onMouseEnter={() => setJeda(true)}
      onMouseLeave={() => setJeda(false)}
    >
      <div className="flex w-full max-w-md items-start gap-3 rounded-2xl bg-white/95 p-4 shadow-xl shadow-slate-900/10 ring-1 ring-slate-200 backdrop-blur">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-sm text-white">✓</span>
        <p className="min-w-0 flex-1 text-sm leading-relaxed text-slate-700">
          <span className="font-semibold text-slate-900">Hamdulillah,</span> {d.nama} telah berdonasi{" "}
          <span className="font-semibold tabular-nums text-slate-900">{rupiah(d.nominal)}</span> untuk {d.program || "program ini"}.
        </p>
        <button onClick={tutup} aria-label="Tutup" className="shrink-0 rounded-md px-2 text-lg leading-none text-slate-400 hover:text-slate-700">
          ×
        </button>
      </div>
    </div>
  );
}
