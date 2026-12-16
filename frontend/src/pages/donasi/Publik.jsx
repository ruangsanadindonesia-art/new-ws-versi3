import { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine, Legend,
} from "recharts";
import { donasiPublik } from "@/lib/api";
import SanadLogo from "@/components/SanadLogo";
import { rupiah, rupiahSingkat, tanggalPendek } from "./format";

const FONT = '"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const WARNA = ["#059669", "#0ea5e9", "#f59e0b", "#8b5cf6", "#e11d48", "#14b8a6", "#64748b"];

export default function DonasiPublik() {
  const [data, setData] = useState(null);
  const [gagal, setGagal] = useState(false);

  useEffect(() => {
    donasiPublik().then(setData).catch(() => setGagal(true));
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 antialiased" style={{ fontFamily: FONT }}>
      <div className="mx-auto max-w-2xl px-4 pb-32 pt-10 sm:pt-14">
        <header className="flex flex-col items-center text-center">
          <SanadLogo variant="full" size={132} />
        </header>

        <section className="mt-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Bersama Menjaga Cahaya Ilmu</h1>
          <blockquote className="mx-auto mt-5 max-w-md">
            <p className="text-sm leading-relaxed text-slate-700">
              "Apabila anak Adam meninggal dunia, terputuslah amalnya kecuali dari tiga perkara: sedekah jariyah, ilmu yang
              bermanfaat, atau anak shalih yang mendoakannya."
            </p>
            <footer className="mt-2 text-xs text-slate-500">HR. Muslim</footer>
          </blockquote>
          <p className="mx-auto mt-5 max-w-md text-sm leading-relaxed text-slate-600">
            Dukung guru ngaji dan imam masjid yang setiap hari mengajarkan Al-Qur'an. Setiap donasi menjadi bagian dari
            amal yang terus mengalir.
          </p>
        </section>

        {gagal && (
          <div className="mt-6 rounded-2xl bg-rose-50 p-4 text-center text-sm text-rose-700">
            Data belum bisa dimuat. Muat ulang halaman beberapa saat lagi.
          </div>
        )}

        {!gagal && !data && <p className="mt-12 text-center text-sm text-slate-500">Memuat data…</p>}

        {data && (
          <div className="mt-10 space-y-6">
            <TotalDashboard data={data} />
            <TotalChart data={data} />
            <ProgramDashboards programs={data.program} />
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
      <p className="text-sm font-medium text-emerald-100">Total dana terkumpul · semua program</p>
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

function TotalChart({ data }) {
  const series = data.program;
  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-semibold">Donasi harian per program</h2>
        <span className="text-xs text-slate-400">30 hari terakhir</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">Batang bertumpuk: setiap warna adalah satu program.</p>
      <div className="mt-4 h-56 w-full">
        {series.length === 0 ? (
          <p className="pt-16 text-center text-sm text-slate-500">Belum ada program aktif.</p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.harian_per_program} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="tanggal" tickFormatter={(t) => t.slice(8)} tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} interval={6} />
              <YAxis tickFormatter={rupiahSingkat} tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={48} />
              <Tooltip
                cursor={{ fill: "#f8fafc" }}
                formatter={(v, key) => [rupiah(v), series.find((p) => p.id === key)?.nama || key]}
                labelFormatter={(t) => tanggalPendek(t)}
                contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }}
              />
              <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} formatter={(value) => series.find((p) => p.id === value)?.nama || value} />
              {series.map((p, i) => (
                <Bar key={p.id} dataKey={p.id} stackId="a" fill={WARNA[i % WARNA.length]} maxBarSize={14} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- per program */

function ProgramDashboards({ programs }) {
  const [aktif, setAktif] = useState(0);
  if (programs.length === 0) return null;
  const p = programs[Math.min(aktif, programs.length - 1)];

  return (
    <section className="space-y-4">
      <h2 className="text-sm font-semibold text-slate-500">Dashboard per program</h2>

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
          <div className="h-full rounded-full bg-emerald-500 transition-all duration-700" style={{ width: `${Math.min(100, p.persen)}%` }} />
          {[25, 50, 75].map((m) => (
            <span key={m} className="absolute top-1/2 h-4 w-px -translate-y-1/2 bg-slate-300" style={{ left: `${m}%` }} aria-hidden="true" />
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
          <p className="mt-1 text-sm font-semibold tabular-nums">{tercapai ? "Target tercapai" : rupiah(p.sisa)}</p>
        </div>
        <div className={`rounded-xl p-3 ${sangatMendesak ? "bg-rose-50" : mendesak ? "bg-amber-50" : "bg-slate-50"}`}>
          <p className={`text-xs ${sangatMendesak ? "text-rose-700" : mendesak ? "text-amber-700" : "text-slate-500"}`}>
            {sisaHari === null ? "Periode" : "Sisa waktu"}
          </p>
          <p className={`mt-1 text-sm font-semibold ${sangatMendesak ? "text-rose-700" : mendesak ? "text-amber-800" : "text-slate-900"}`}>
            {sisaHari === null ? "Tanpa batas" : sisaHari === 0 ? "Berakhir hari ini" : `${sisaHari} hari lagi`}
          </p>
        </div>
      </div>

      <p className="text-sm text-slate-600">
        {p.donasi_7_hari > 0 ? `${p.donasi_7_hari} donasi masuk dalam 7 hari terakhir.` : "Belum ada donasi dalam 7 hari terakhir."}{" "}
        <span className="text-slate-400">Total {p.jumlah_donasi} donasi.</span>
      </p>

      <div>
        <p className="text-xs font-medium text-slate-500">Dana terkumpul kumulatif · 30 hari</p>
        <p className="mb-2 text-xs text-slate-400">
          {p.target <= (p.terkumpul || 0) * 1.15 ? "Garis putus-putus menandai target." : `Target ${rupiah(p.target)} berada di luar skala grafik. Lihat progres di atas.`}
        </p>
        <div className="h-44 w-full">
          <CumulativeChart p={p} />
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

function CumulativeChart({ p }) {
  // Skala Y mengikuti dana yang sudah terkumpul agar pertumbuhannya terlihat.
  // Garis target hanya digambar bila target masuk dalam skala; kalau tidak, target ditampilkan sebagai teks di atas.
  const atas = Math.max((p.terkumpul || 0) * 1.15, 1);
  const tampilTarget = p.target > 0 && p.target <= atas;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={p.kumulatif} margin={{ top: 14, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="fillKumulatif" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity={0.3} />
            <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="#f1f5f9" />
        <XAxis dataKey="tanggal" tickFormatter={(t) => t.slice(8)} tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} interval={6} />
        <YAxis hide domain={[0, atas]} />
        {tampilTarget && (
          <ReferenceLine y={p.target} stroke="#f59e0b" strokeDasharray="4 4" label={{ value: "Target", position: "insideTopLeft", fontSize: 11, fill: "#b45309" }} />
        )}
        <Tooltip
          cursor={{ stroke: "#cbd5e1" }}
          formatter={(v) => [rupiah(v), "Terkumpul"]}
          labelFormatter={(t) => tanggalPendek(t)}
          contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 }}
        />
        <Area type="monotone" dataKey="nominal" stroke="#059669" strokeWidth={2} fill="url(#fillKumulatif)" dot={false} />
      </AreaChart>
    </ResponsiveContainer>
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

function prefersReducedMotion() {
  try {
    return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Ticker ucapan donatur di bawah layar. Setiap kali halaman dimuat, kartu muncul setelah 2,5 detik.
 * Tombol × menutupnya dengan animasi; tidak disimpan di penyimpanan browser, jadi muncul lagi saat refresh.
 * Berhenti berganti saat kursor di atasnya. Animasi dimatikan bila pengguna memilih "kurangi gerakan".
 */
function DonorTicker({ donatur }) {
  const daftar = useMemo(() => donatur.slice(0, 20), [donatur]);
  const [dalamDom, setDalamDom] = useState(false);
  const [tampil, setTampil] = useState(false);
  const [idx, setIdx] = useState(0);
  const [teksTampil, setTeksTampil] = useState(true);
  const [jeda, setJeda] = useState(false);
  const reduce = useMemo(prefersReducedMotion, []);

  // Muncul setelah jeda singkat; `tampil` dinyalakan di frame berikutnya agar transisi berjalan.
  useEffect(() => {
    if (daftar.length === 0) return undefined;
    const t = setTimeout(() => setDalamDom(true), 2500);
    return () => clearTimeout(t);
  }, [daftar.length]);

  useEffect(() => {
    if (!dalamDom) return undefined;
    const t = setTimeout(() => setTampil(true), 30);
    return () => clearTimeout(t);
  }, [dalamDom]);

  // Ganti nama: fade keluar, ganti isi, fade masuk.
  useEffect(() => {
    if (!tampil || jeda || daftar.length < 2) return undefined;
    const id = setInterval(() => {
      setTeksTampil(false);
      setTimeout(() => {
        setIdx((i) => (i + 1) % daftar.length);
        setTeksTampil(true);
      }, reduce ? 0 : 250);
    }, 6000);
    return () => clearInterval(id);
  }, [tampil, jeda, daftar.length, reduce]);

  if (!dalamDom || daftar.length === 0) return null;
  const d = daftar[idx % daftar.length];
  const durasi = reduce ? "" : "duration-500";

  function tutup() {
    setTampil(false);
    setTimeout(() => setDalamDom(false), reduce ? 0 : 500);
  }

  return (
    <div
      className={`fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 transition-all ${durasi} ease-out ${
        tampil ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0"
      }`}
      aria-live="polite"
      onMouseEnter={() => setJeda(true)}
      onMouseLeave={() => setJeda(false)}
    >
      <div className="flex w-full max-w-md items-start gap-3 rounded-2xl bg-white/95 p-4 shadow-xl shadow-slate-900/10 ring-1 ring-slate-200 backdrop-blur">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-sm text-white">✓</span>
        <p
          className={`min-w-0 flex-1 text-sm leading-relaxed text-slate-700 transition-opacity ${reduce ? "" : "duration-300"} ${
            teksTampil ? "opacity-100" : "opacity-0"
          }`}
        >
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
