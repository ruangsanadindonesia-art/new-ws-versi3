import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Search, HeartHandshake, AlertTriangle, Download, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatApiErr } from "@/lib/AuthContext";
import {
  monitoringAmaliyah, monitoringAmaliyahOrang, setAmaliyahIzin, tambahTindakLanjut, kirimPengingatAmaliyah,
} from "@/lib/api";

const warna = (p) => (p == null ? "text-emerald-800/30" : p >= 80 ? "text-emerald-700" : p >= 50 ? "text-amber-700" : "text-red-600");
const bar = (p) => (p == null ? "bg-slate-200" : p >= 80 ? "bg-emerald-500" : p >= 50 ? "bg-amber-400" : "bg-red-500");
const diamTeks = (o) => (o.terakhir == null ? "belum pernah check-in" : o.diam_hari === 0 ? "check-in terakhir di periode ini" : o.diam_hari === 1 ? "sehari sebelum tanggal akhir" : `terakhir ${o.diam_hari} hari lalu`);
const trenIkon = (t) => (t === "naik" ? { s: "▲", c: "text-emerald-700" } : t === "turun" ? { s: "▼", c: "text-red-600" } : t === "sama" ? { s: "•", c: "text-emerald-800/50" } : null);
const tlTeks = (hari) => (hari == null ? null : hari === 0 ? "ditindaklanjuti hari ini" : `ditindaklanjuti ${hari} hari lalu`);
const pad = (n) => String(n).padStart(2, "0");
const hariIso = (x = new Date()) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
const bulanIso = (x = new Date()) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}`;
const tglPendek = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short" });

function unduhCsv(d) {
  // Ekspor rekap per tim untuk rapat. Catatan tindak lanjut dan isi harian tidak ikut.
  const head = ["Nama", "Tim", "Pemenuhan %", "Periode sebelumnya %", "Tren", "Check-in", "Target", "Terakhir check-in", "Diam (hari, tanpa haid/izin)", "Sedang haid", "Izin/sakit tgl akhir", "Tindak lanjut terakhir (tanggal)"];
  const rows = d.orang.map((o) => [o.nama, o.tim_nama, o.pct ?? "", o.pct_prev ?? "", o.tren ?? "", o.checkin, o.target, o.terakhir ?? "", o.diam_hari ?? "", o.sedang_haid ? "ya" : "", o.izin_hari_ini ?? "", o.tl_tanggal ?? ""]);
  const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `amaliyah-${d.start}-${d.end}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Detail amaliyah satu orang per bulan: centang per item per hari. Hari haid/izin ditandai.
function DetailBulanan({ anggotaId, onTutup }) {
  const [bulan, setBulan] = useState(() => bulanIso());
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    monitoringAmaliyahOrang(anggotaId, bulan).then(setData).catch((e) => toast.error(formatApiErr(e)));
  }, [anggotaId, bulan]);
  return (
    <section className="overflow-hidden rounded-xl border border-emerald-100 bg-white" data-testid="am-detail">
      <div className="flex flex-wrap items-center gap-2 border-b border-emerald-50 px-4 py-2">
        <p className="text-sm font-semibold text-emerald-950">Detail bulanan · {data?.nama ?? "…"}</p>
        {data && <span className="text-[11px] text-emerald-800/60">pemenuhan {data.pct ?? "—"}{data.pct != null && "%"} · {data.checkin}/{data.target}</span>}
        <div className="ml-auto flex items-center gap-2">
          <input type="month" value={bulan} max={bulanIso()} onChange={(e) => e.target.value && setBulan(e.target.value)} className="h-8 rounded-md border border-emerald-200 bg-white px-2 text-xs" data-testid="am-detail-bulan" />
          <button onClick={onTutup} className="grid h-8 w-8 place-items-center rounded-md text-emerald-800 hover:bg-emerald-50" aria-label="Tutup detail"><X size={14} /></button>
        </div>
      </div>
      {!data ? <div className="grid place-items-center p-8"><Loader2 className="animate-spin text-emerald-800" size={20} /></div> : (
        <div className="overflow-x-auto">
          <table className="text-[11px]">
            <thead className="text-emerald-800/70">
              <tr>
                <th className="sticky left-0 bg-white px-3 py-1.5 text-left font-medium">Amaliyah</th>
                {data.hari.map((h) => <th key={h.t} className={`min-w-[26px] px-0.5 py-1.5 text-center font-medium ${h.haid ? "bg-rose-50" : h.izin ? "bg-sky-50" : ""}`}>{Number(h.t.slice(8))}</th>)}
                <th className="px-2 py-1.5 text-center font-medium">%</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((it) => {
                const p = data.per_item.find((x) => x.id === it.id);
                return (
                  <tr key={it.id} className="border-t border-emerald-50">
                    <td className="sticky left-0 max-w-[160px] truncate bg-white px-3 py-1 text-emerald-950">{it.nama}</td>
                    {data.hari.map((h) => {
                      const ok = h.items[it.id];
                      const libur = h.haid || h.izin;
                      return (
                        <td key={h.t} className={`px-0.5 py-1 text-center ${h.haid ? "bg-rose-50" : h.izin ? "bg-sky-50" : ""}`} title={`${tglPendek(h.t)}${h.haid ? " · haid" : ""}${h.izin ? ` · ${h.izin}` : ""}`}>
                          {ok ? <span className="text-emerald-700">✓</span> : libur ? <span className="text-emerald-800/30">–</span> : <span className="text-red-400">·</span>}
                        </td>
                      );
                    })}
                    <td className={`px-2 py-1 text-center font-semibold tabular-nums ${warna(p?.pct ?? null)}`}>{p?.pct ?? "—"}{p?.pct != null && "%"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="border-t border-emerald-50 px-4 py-1.5 text-[10px] text-emerald-800/50">✓ sudah · · belum · – haid/izin (tidak dihitung untuk item gugur). Merah muda = haid, biru = izin/sakit.</p>
        </div>
      )}
    </section>
  );
}

// Heatmap check-in (orang × hari). Hanya jumlah item tercentang, tanpa isi.
function Heatmap({ hm, nItems }) {
  if (!hm || !hm.rows?.length) return null;
  const cell = (x) => {
    if (x.s === "haid") return "bg-rose-200";
    if (x.s) return "bg-sky-200";
    if (!nItems) return "bg-slate-100";
    const r = x.c / nItems;
    return r === 0 ? "bg-slate-100" : r < 0.5 ? "bg-emerald-200" : r < 1 ? "bg-emerald-400" : "bg-emerald-700";
  };
  return (
    <section className="overflow-hidden rounded-xl border border-emerald-100 bg-white" data-testid="am-heatmap">
      <p className="border-b border-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-950">Heatmap check-in</p>
      <div className="overflow-x-auto p-3">
        <table className="text-[10px]">
          <tbody>
            {hm.rows.map((r) => (
              <tr key={r.id}>
                <td className="sticky left-0 max-w-[120px] truncate bg-white pr-2 text-emerald-950">{r.nama}</td>
                {r.hari.map((x, k) => <td key={k} className="p-px"><div className={`h-3 w-3 rounded-sm ${cell(x)}`} title={`${tglPendek(hm.tgl[k])}: ${x.s === "haid" ? "haid" : x.s ? x.s : `${x.c}/${nItems} item`}`} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[10px] text-emerald-800/50">Gelap = lebih banyak item tercentang. Merah muda = haid, biru = izin/sakit. Tidak menampilkan isi amaliyah.</p>
      </div>
    </section>
  );
}

// Kontrol amaliyah seluruh tim: persentase pemenuhan (bukan isi harian). Hari haid tidak dihitung sebagai "diam".
export default function AmaliyahKontrol({ tim, isSpv }) {
  const [mode, setMode] = useState("7"); // "harian" | "7" | "14" | "30" | "custom"
  const [tanggal, setTanggal] = useState(() => hariIso());
  const [dari, setDari] = useState(() => hariIso(new Date(Date.now() - 6 * 864e5)));
  const [sampai, setSampai] = useState(() => hariIso());
  const [d, setD] = useState(null);
  const [q, setQ] = useState("");
  const [hanyaPerhatian, setHanyaPerhatian] = useState(false);
  const [detail, setDetail] = useState(null); // anggota id
  const [catatanUntuk, setCatatanUntuk] = useState(null);
  const [catatanTeks, setCatatanTeks] = useState("");
  const [reload, setReload] = useState(0);
  const rentangSalah = mode === "custom" && (!dari || !sampai || dari > sampai);
  useEffect(() => {
    if (rentangSalah) return;
    const rentang = mode === "harian" ? { dari: tanggal, sampai: tanggal }
      : mode === "custom" ? { dari, sampai }
      : { days: Number(mode) };
    setD(null);
    monitoringAmaliyah({ ...rentang, ...(tim ? { divisi_id: tim } : {}) }).then(setD).catch((e) => toast.error(formatApiErr(e)));
  }, [mode, tanggal, dari, sampai, tim, rentangSalah, reload]);
  const orang = useMemo(() => {
    if (!d) return [];
    const s = q.trim().toLowerCase();
    return d.orang.filter((o) => (!s || `${o.nama} ${o.tim_nama}`.toLowerCase().includes(s))
      && (!hanyaPerhatian || (o.pct != null && o.pct < 50) || o.diam_hari == null || o.diam_hari >= 3));
  }, [d, q, hanyaPerhatian]);

  const perTim = useMemo(() => {
    if (!d) return [];
    const m = new Map();
    d.orang.forEach((o) => {
      const k = o.tim_nama || "-";
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(o);
    });
    return [...m.entries()];
  }, [d]);

  const segarkan = () => setReload((x) => x + 1);
  const pengingat = async (o) => {
    try {
      const r = await kirimPengingatAmaliyah({ anggota_id: o.id });
      toast.success(r.sudah_dikirim_hari_ini ? `Pengingat untuk ${o.nama} sudah dikirim hari ini` : `Pengingat dikirim ke ${o.nama}`);
    } catch (e) { toast.error(formatApiErr(e)); }
  };
  const simpanCatatan = async (o) => {
    if (!catatanTeks.trim()) return;
    try {
      await tambahTindakLanjut({ anggota_id: o.id, catatan: catatanTeks.trim() });
      toast.success("Catatan tindak lanjut disimpan");
      setCatatanUntuk(null); setCatatanTeks(""); segarkan();
    } catch (e) { toast.error(formatApiErr(e)); }
  };
  const tandaiIzin = async (o, jenis) => {
    try {
      await setAmaliyahIzin({ user_id: o.user_id, tanggal: d.end, jenis: jenis || null });
      toast.success(jenis ? `Ditandai ${jenis} pada ${tglPendek(d.end)}` : "Tanda izin dihapus");
      segarkan();
    } catch (e) { toast.error(formatApiErr(e)); }
  };

  if (rentangSalah) return <div className="space-y-4"><div className="flex flex-wrap items-center gap-2"><input type="date" value={dari} onChange={(e) => setDari(e.target.value)} className="h-8 rounded-md border border-emerald-200 bg-white px-2 text-xs" /><span className="text-xs">s/d</span><input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} className="h-8 rounded-md border border-emerald-200 bg-white px-2 text-xs" /></div><p className="text-xs text-red-600">Tanggal awal harus sebelum atau sama dengan tanggal akhir.</p></div>;
  if (!d) return <div className="grid place-items-center rounded-xl border border-emerald-100 bg-white p-12"><Loader2 className="animate-spin text-emerald-800" size={24} /></div>;
  if (!d.ringkasan) return <div className="rounded-xl border border-dashed border-emerald-200 bg-white p-8 text-center text-sm text-emerald-800/70">Belum ada item amaliyah aktif.</div>;
  const r = d.ringkasan;
  const periode = `${tglPendek(d.start)} – ${tglPendek(d.end)}`;
  const aksiOrang = (o) => (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
      <button onClick={() => pengingat(o)} className="rounded-md border border-emerald-200 px-2 py-0.5 text-emerald-900 hover:bg-emerald-50" data-testid={`am-pengingat-${o.id}`}>Kirim pengingat</button>
      <button onClick={() => { setCatatanUntuk(catatanUntuk === o.id ? null : o.id); setCatatanTeks(""); }} className="rounded-md border border-emerald-200 px-2 py-0.5 text-emerald-900 hover:bg-emerald-50" data-testid={`am-catatan-${o.id}`}>Catat tindak lanjut</button>
      {o.user_id && (
        <select value={o.izin_hari_ini || ""} onChange={(e) => tandaiIzin(o, e.target.value)} className="h-6 rounded-md border border-emerald-200 bg-white px-1 text-[11px]" aria-label="Tandai izin atau sakit pada tanggal akhir" data-testid={`am-izin-${o.id}`}>
          <option value="">Izin/sakit: —</option>
          <option value="izin">Izin</option>
          <option value="sakit">Sakit</option>
        </select>
      )}
      {catatanUntuk === o.id && (
        <div className="mt-1 flex w-full flex-wrap gap-1.5">
          <Input value={catatanTeks} onChange={(e) => setCatatanTeks(e.target.value)} placeholder="Contoh: sudah dinasihati via WA" maxLength={500} className="h-7 min-w-0 flex-1 bg-white text-xs" />
          <button onClick={() => simpanCatatan(o)} className="rounded-md bg-emerald-900 px-2.5 text-[11px] text-white">Simpan</button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4" data-testid="amaliyah-kontrol">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-lg border border-emerald-200 bg-white p-1">
          {[["harian", "Harian"], ["7", "7 hari"], ["14", "14 hari"], ["30", "30 hari"], ["custom", "Custom"]].map(([k, l]) => (
            <button key={k} onClick={() => setMode(k)} className={`rounded-md px-3 py-1 text-xs font-medium ${mode === k ? "bg-emerald-900 text-white" : "text-emerald-800"}`} data-testid={`am-mode-${k}`}>{l}</button>
          ))}
        </div>
        {mode === "harian" && (
          <input type="date" value={tanggal} max={hariIso()} onChange={(e) => e.target.value && setTanggal(e.target.value)} className="h-8 rounded-md border border-emerald-200 bg-white px-2 text-xs" data-testid="am-tanggal" />
        )}
        {mode === "custom" && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-emerald-800/70">
            <input type="date" value={dari} max={sampai || hariIso()} onChange={(e) => setDari(e.target.value)} className="h-8 rounded-md border border-emerald-200 bg-white px-2" data-testid="am-dari" />
            <span>s/d</span>
            <input type="date" value={sampai} min={dari || undefined} max={hariIso()} onChange={(e) => setSampai(e.target.value)} className="h-8 rounded-md border border-emerald-200 bg-white px-2" data-testid="am-sampai" />
          </div>
        )}
        <span className="text-xs text-emerald-800/60">{periode}</span>
        <button onClick={() => unduhCsv(d)} className="ml-auto flex items-center gap-1.5 rounded-md border border-emerald-200 bg-white px-3 py-1 text-xs font-medium text-emerald-900 hover:bg-emerald-50" data-testid="am-export"><Download size={13} /> Ekspor CSV</button>
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <div className="rounded-xl border border-emerald-100 bg-white p-3"><p className={`font-display text-2xl font-bold tabular-nums ${warna(r.pct)}`}>{r.pct ?? "—"}{r.pct != null && "%"}</p><p className="text-[11px] text-emerald-800/70">Rata-rata pemenuhan</p></div>
        <div className="rounded-xl border border-emerald-100 bg-white p-3"><p className="font-display text-2xl font-bold tabular-nums text-emerald-950">{r.orang}</p><p className="text-[11px] text-emerald-800/70">Orang dipantau</p></div>
        <button onClick={() => setHanyaPerhatian(!hanyaPerhatian)} className={`rounded-xl border p-3 text-left ${hanyaPerhatian ? "border-red-300 bg-red-50 ring-2 ring-red-200" : "border-red-100 bg-white"}`}>
          <p className="font-display text-2xl font-bold tabular-nums text-red-600">{r.di_bawah_50}</p><p className="text-[11px] text-emerald-800/70">Di bawah 50%</p></button>
        <button onClick={() => setHanyaPerhatian(!hanyaPerhatian)} className={`rounded-xl border p-3 text-left ${hanyaPerhatian ? "border-amber-300 bg-amber-50 ring-2 ring-amber-200" : "border-amber-100 bg-white"}`}>
          <p className="font-display text-2xl font-bold tabular-nums text-amber-700">{r.diam_3}</p><p className="text-[11px] text-emerald-800/70">Diam ≥ 3 hari / belum pernah</p></button>
        <div className="rounded-xl border border-rose-100 bg-white p-3"><p className="font-display text-2xl font-bold tabular-nums text-rose-700">{r.sedang_haid ?? 0}</p><p className="text-[11px] text-emerald-800/70">Sedang haid (tgl akhir) · tidak dihitung diam</p></div>
      </div>

      {d.radar && (
        <section className="overflow-hidden rounded-xl border border-emerald-100 bg-white" data-testid="am-radar">
          <div className="flex flex-wrap items-center gap-2 border-b border-emerald-50 px-4 py-2">
            <p className="text-sm font-semibold text-emerald-950">Radar SPV</p>
            <span className="text-[11px] text-emerald-800/60">Nasihat {d.radar_ringkasan.nasehat} · Motivasi {d.radar_ringkasan.motivasi} · Belum isi di tanggal akhir {d.radar_ringkasan.belum_hari_ini}</span>
          </div>
          {d.radar.length === 0 ? <p className="px-4 py-5 text-center text-xs text-emerald-800/60">Semua sudah konsisten dan sudah mengisi di tanggal akhir periode.</p> : (
            <ul className="divide-y divide-emerald-50">
              {d.radar.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-2 px-4 py-2" data-testid={`am-radar-${x.id}`}>
                  <span className={`rounded px-1.5 py-px text-[10px] font-semibold ${x.status === "NASEHAT" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{x.status === "NASEHAT" ? "Nasihat" : "Motivasi"}</span>
                  <p className="min-w-0 flex-1 truncate text-sm text-emerald-950">{x.nama} <span className="text-xs text-emerald-800/50">· {x.tim_nama}</span></p>
                  <p className="text-[11px] text-emerald-800/70">
                    {x.alasan}{x.belum_hari_ini ? " · belum isi di tanggal akhir" : ""}{x.sedang_haid ? " · sedang haid" : ""}{x.izin_hari_ini ? ` · ${x.izin_hari_ini}` : ""}
                    {tlTeks(x.tl_hari) ? ` · ${tlTeks(x.tl_hari)}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0 overflow-hidden rounded-xl border border-emerald-100 bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b border-emerald-50 px-4 py-2">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-950"><HeartHandshake size={14} /> Per orang</p>
            <span className="text-[11px] text-emerald-800/60">{hanyaPerhatian ? "hanya yang perlu perhatian" : "terendah di atas"} · klik nama untuk detail bulanan</span>
            <div className="relative ml-auto w-44">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-emerald-700/60" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama…" className="h-8 bg-white pl-8 text-xs" />
            </div>
          </div>
          {orang.length === 0 ? <p className="px-4 py-6 text-center text-xs text-emerald-800/60">Tidak ada yang cocok.</p> : (
            <ul className="divide-y divide-emerald-50">
              {orang.map((o) => {
                const tr = trenIkon(o.tren);
                return (
                  <li key={o.id} className="px-4 py-2.5" data-testid={`am-orang-${o.id}`}>
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-1.5 text-sm font-medium text-emerald-950">
                          <button onClick={() => setDetail(detail === o.id ? null : o.id)} className="truncate text-left underline-offset-2 hover:underline" data-testid={`am-nama-${o.id}`}>{o.nama}</button>
                          <span className="text-xs font-normal text-emerald-800/50">· {o.tim_nama}</span>
                          {o.sedang_haid && <span className="rounded bg-rose-100 px-1.5 py-px text-[10px] font-semibold text-rose-800" data-testid={`am-haid-${o.id}`}>Haid</span>}
                          {o.izin_hari_ini && <span className="rounded bg-sky-100 px-1.5 py-px text-[10px] font-semibold text-sky-800">{o.izin_hari_ini === "sakit" ? "Sakit" : "Izin"}</span>}
                          {tr && <span className={`text-[11px] font-semibold ${tr.c}`} title={`Periode sebelumnya ${o.pct_prev ?? "—"}%`}>{tr.s}{o.pct_prev != null && <span className="ml-0.5 font-normal tabular-nums">{o.pct_prev}→{o.pct}</span>}</span>}
                        </p>
                        <p className={`text-[11px] ${o.diam_hari == null || o.diam_hari >= 3 ? "font-medium text-amber-700" : "text-emerald-800/60"}`}>
                          {(o.diam_hari == null || o.diam_hari >= 3) && <AlertTriangle size={10} className="mb-0.5 mr-0.5 inline" />}{diamTeks(o)}
                          {o.checkin > 0 && o.item_lemah.length > 0 && <span className="text-emerald-800/60"> · lemah: {o.item_lemah.join(", ")}</span>}
                          {tlTeks(o.tl_hari) && <span className="text-emerald-800/60"> · {tlTeks(o.tl_hari)}</span>}
                        </p>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-emerald-50"><div className={`h-full ${bar(o.pct)}`} style={{ width: `${o.pct ?? 0}%` }} /></div>
                        {isSpv || o.user_id ? aksiOrang(o) : null}
                      </div>
                      <div className="w-16 shrink-0 text-right">
                        <p className={`font-display text-lg font-bold tabular-nums ${warna(o.pct)}`}>{o.pct ?? "—"}{o.pct != null && "%"}</p>
                        <p className="text-[10px] tabular-nums text-emerald-800/50">{o.checkin}/{o.target}</p>
                      </div>
                    </div>
                    {o.tl_catatan && <p className="mt-1 text-[11px] italic text-emerald-800/60">Catatan ({o.tl_oleh || "pengawas"}, {tglPendek(o.tl_tanggal)}): {o.tl_catatan}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className="space-y-4">
          {isSpv && !tim && (
            <section className="overflow-hidden rounded-xl border border-emerald-100 bg-white">
              <p className="border-b border-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-950">Per tim</p>
              <ul className="divide-y divide-emerald-50">
                {d.tim.map((t) => (
                  <li key={t.id || "x"} className="px-4 py-2">
                    <div className="flex items-baseline justify-between text-xs"><span className="font-medium text-emerald-950">{t.nama}</span><span className={`font-semibold tabular-nums ${warna(t.pct)}`}>{t.pct ?? "—"}{t.pct != null && "%"}</span></div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-emerald-50"><div className={`h-full ${bar(t.pct)}`} style={{ width: `${t.pct ?? 0}%` }} /></div>
                    <p className="mt-0.5 text-[10px] text-emerald-800/50">{t.orang} orang{t.perlu_perhatian ? ` · ${t.perlu_perhatian} perlu perhatian` : ""}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="overflow-hidden rounded-xl border border-emerald-100 bg-white">
            <p className="border-b border-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-950">Per amaliyah</p>
            <ul className="divide-y divide-emerald-50">
              {d.item.map((i) => (
                <li key={i.id} className="px-4 py-2">
                  <div className="flex items-baseline justify-between text-xs"><span className="text-emerald-950">{i.nama}</span><span className={`font-semibold tabular-nums ${warna(i.pct)}`}>{i.pct ?? "—"}{i.pct != null && "%"}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-emerald-50"><div className={`h-full ${bar(i.pct)}`} style={{ width: `${i.pct ?? 0}%` }} /></div>
                </li>
              ))}
            </ul>
            <p className="border-t border-emerald-50 px-4 py-1.5 text-[10px] text-emerald-800/50">Hijau ≥ 80% · kuning 50–79% · merah &lt; 50%. Hari haid mengurangi target item gugur; hari izin/sakit tidak masuk target. Isi harian tiap orang tetap privat.</p>
          </section>
        </aside>
      </div>

      {detail && <DetailBulanan anggotaId={detail} onTutup={() => setDetail(null)} />}

      {d.heatmap && <Heatmap hm={d.heatmap} nItems={d.items_urut?.length || 0} />}

      {d.items_urut && (
        <section className="overflow-hidden rounded-xl border border-emerald-100 bg-white" data-testid="am-matriks">
          <p className="border-b border-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-950">Matriks per individu · per tim</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-xs">
              <thead className="text-left text-emerald-800/70">
                <tr><th className="sticky left-0 bg-white px-4 py-2 font-medium">Nama</th>{d.items_urut.map((i) => <th key={i.id} className="px-2 py-2 text-center font-medium">{i.nama}</th>)}<th className="px-2 py-2 text-center font-medium">Total</th></tr>
              </thead>
              <tbody>
                {perTim.map(([tn, list]) => (
                  <React.Fragment key={tn}>
                    <tr className="bg-emerald-50/60"><td colSpan={d.items_urut.length + 2} className="sticky left-0 px-4 py-1 text-[11px] font-semibold text-emerald-900">{tn}</td></tr>
                    {list.map((o) => (
                      <tr key={o.id} className="border-t border-emerald-50" data-testid={`am-matriks-${o.id}`}>
                        <td className="sticky left-0 bg-white px-4 py-1.5 text-emerald-950">{o.nama}</td>
                        {d.items_urut.map((i) => {
                          const c = o.sel?.find((x) => x.item_id === i.id);
                          return <td key={i.id} className={`px-2 py-1.5 text-center tabular-nums ${warna(c?.pct ?? null)}`}>{c && c.t ? `${c.c}/${c.t}` : "—"}</td>;
                        })}
                        <td className={`px-2 py-1.5 text-center font-semibold tabular-nums ${warna(o.pct)}`}>{o.pct ?? "—"}{o.pct != null && "%"}</td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
