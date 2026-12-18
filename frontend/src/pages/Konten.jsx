import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Plus, Settings2, ChevronLeft, ChevronRight, LayoutGrid, CalendarDays, List, Loader2, AlertTriangle, Search, BarChart3, UserCheck, Send } from "lucide-react";
import Antrean from "./konten/Antrean";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { formatApiErr } from "@/lib/AuthContext";
import { K, JENIS_URUT, JENIS_PENDEK, JenisBadge, StatusBadge, FASE, faseOf, ymd, tglPendek, fmt, PERAN_LABEL, URUT_STATUS, platformLabel } from "./konten/shared";
import DetailKonten from "./konten/Detail";
import BaruDialog from "./konten/Baru";

const VIEWS = [["pipeline", "Pipeline", LayoutGrid], ["kalender", "Kalender", CalendarDays], ["daftar", "Daftar", List], ["performa", "Performa", BarChart3], ["antrean", "Antrean posting", Send]];
const akhirBulan = (b) => new Date(b.getFullYear(), b.getMonth() + 1, 0);

function Kartu({ k, onBuka }) {
  return (
    <button onClick={() => onBuka(k)} className={`w-full rounded-lg border bg-white p-2.5 text-left shadow-sm hover:border-emerald-300 ${k.terlambat ? "border-red-200" : "border-emerald-100"}`} data-testid={`konten-${k.kode}`}>
      <div className="flex items-center gap-1.5 text-[10px] text-emerald-800/60">
        <JenisBadge j={k.jenis} iklan={k.iklan} /><span className="font-mono">{k.kode}</span>
        <span className={`ml-auto ${k.terlambat ? "font-semibold text-red-600" : ""}`}>{k.terlambat && <AlertTriangle size={10} className="mb-0.5 mr-0.5 inline" />}{tglPendek(k.tanggal_tayang)}{k.jam_tayang ? ` ${k.jam_tayang}` : ""}</span>
      </div>
      <p className="mt-1 line-clamp-2 text-sm font-medium leading-snug text-emerald-950">{k.judul}</p>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-emerald-50"><div className="h-full bg-emerald-500" style={{ width: `${k.progres}%` }} /></div>
      <div className="mt-1.5 flex items-center gap-1 text-[10px]">
        <StatusBadge k={k} />
        <span className="ml-auto truncate text-emerald-800/70">{k.pelaksana_nama || "-"}</span>
      </div>
    </button>
  );
}

function Pipeline({ rows, jenis, meta, onBuka }) {
  // Satu tipe dipilih → kolom = status tipe itu. Campuran → kolom = fase.
  const kolom = jenis.length === 1
    ? URUT_STATUS.filter((s) => [...meta.jenis[jenis[0]].alur, ...(meta.jenis[jenis[0]].alur_iklan || [])].some((a) => a.k === s))
      .map((s) => ({ k: s, label: meta.status_label[s], cocok: (x) => x.status_konten === s }))
    : FASE.map((f) => ({ k: f.k, label: f.label, cocok: (x) => faseOf(x) === f.k }));
  return (
    <div className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2" data-testid="konten-pipeline">
      {kolom.map((c) => {
        const list = rows.filter(c.cocok);
        return (
          <section key={c.k} className="flex w-[78vw] shrink-0 snap-start flex-col rounded-xl border border-emerald-100 bg-emerald-50/40 sm:w-60">
            <header className="flex items-center gap-2 px-3 py-2">
              <p className="text-sm font-semibold text-emerald-950">{c.label}</p>
              {list.some((k) => k.terlambat) && <span className="h-2 w-2 rounded-full bg-red-500" title="Ada yang terlambat" />}
              <span className="ml-auto rounded-full bg-white px-2 text-xs tabular-nums text-emerald-800">{list.length}</span>
            </header>
            <div className="flex max-h-[65vh] min-h-[80px] flex-col gap-2 overflow-y-auto px-2 pb-2">
              {list.length === 0 ? <p className="py-3 text-center text-[11px] text-emerald-800/40">Kosong</p> : list.map((k) => <Kartu key={k.id} k={k} onBuka={onBuka} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Kalender({ rows, bulan, onBuka, meta }) {
  const [meluas, setMeluas] = useState({}); // tanggal (YYYY-MM-DD) → tampilkan semua konten di kotak itu
  const y = bulan.getFullYear(), m = bulan.getMonth();
  const awal = new Date(y, m, 1).getDay(); // Ahad = 0 (kalender dimulai hari Ahad)
  const n = akhirBulan(bulan).getDate();
  const sel = [...Array(awal).fill(null), ...Array.from({ length: n }, (_, i) => i + 1)];
  const hariIni = ymd(new Date());
  // Satu konten bisa muncul di beberapa tanggal (jadwal per platform). Iklan = tanggal produksi.
  const entri = [];
  rows.forEach((k) => {
    const grup = {};
    Object.entries(k.jadwal || {}).forEach(([p, v]) => { if (v?.tanggal) (grup[v.tanggal] = grup[v.tanggal] || []).push(p); });
    if (!Object.keys(grup).length && k.tanggal_tayang) grup[k.tanggal_tayang] = [];
    Object.entries(grup).forEach(([t, ps]) => entri.push({ t, k, ps, jam: ps.map((p) => k.jadwal?.[p]?.jam).filter(Boolean).sort()[0] || "" }));
  });
  entri.sort((a, b) => (a.jam || "99").localeCompare(b.jam || "99"));
  return (
    <div className="overflow-x-auto rounded-xl border border-emerald-100 bg-white" data-testid="konten-kalender">
      <div className="grid min-w-[760px] grid-cols-7">
        {["Ahad", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"].map((h, i) => <div key={h} className={`border-b border-emerald-50 px-2 py-1.5 text-[11px] font-semibold ${i === 0 ? "text-red-600" : "text-emerald-800/70"}`}>{h}</div>)}
        {sel.map((d, i) => {
          const t = d ? ymd(new Date(y, m, d)) : null;
          const ahad = i % 7 === 0;
          const isi = t ? entri.filter((e) => e.t === t) : [];
          return (
            <div key={i} className={`min-h-[104px] border-b border-r border-emerald-50 p-1 ${t === hariIni ? "bg-emerald-50/60" : ahad ? "bg-red-50/30" : ""}`}>
              {d && <p className={`mb-1 text-[11px] font-semibold ${ahad ? "text-red-600" : t === hariIni ? "text-emerald-900" : "text-emerald-800/50"}`}>{d}</p>}
              <div className="space-y-1">
                {(meluas[t] ? isi : isi.slice(0, 6)).map(({ k, ps, jam }) => {
                  const tayang = ps.length > 0 && ps.every((p) => k.links?.[p]);
                  const plat = k.iklan ? "Produksi iklan" : k.grup === "TEKS" ? "" : ps.map((p) => platformLabel(meta, p)).join(", ");
                  return (
                    <button key={`${k.id}-${ps.join()}`} onClick={() => onBuka(k)} title={`${k.kode} · ${k.jenis_label} · ${k.status_label}${plat ? ` · ${plat}` : ""}${jam ? ` · ${jam}` : ""}\n${k.judul}`}
                      className={`flex w-full items-center gap-1 truncate rounded border px-1 py-0.5 text-left text-[10px] ${k.terlambat ? "border-red-200 bg-red-50" : tayang || ["SELESAI", "LAPORAN"].includes(k.status_konten) ? "border-emerald-100 bg-emerald-50" : k.status_konten === "REVIEW" ? "border-yellow-300 bg-yellow-50" : "border-amber-100 bg-amber-50/60"}`}>
                      <JenisBadge j={k.jenis} iklan={k.iklan} />{jam && <span className="tabular-nums text-emerald-800/60">{jam}</span>}<span className="truncate text-emerald-950">{k.judul}</span>
                    </button>
                  );
                })}
                {isi.length > 6 && (
                  <button type="button" onClick={() => setMeluas((s) => ({ ...s, [t]: !s[t] }))} data-testid="kalender-lebih"
                    className="w-full rounded py-0.5 text-center text-[10px] font-medium text-emerald-700 hover:bg-emerald-50 hover:underline">
                    {meluas[t] ? "Tutup" : `+${isi.length - 6} lagi`}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="border-t border-emerald-50 px-3 py-1.5 text-[10px] text-emerald-800/50">Konten organik tampil di tanggal posting tiap platform; konten iklan tampil di tanggal produksinya. Kuning tebal = menunggu review.</p>
    </div>
  );
}

function Daftar({ rows, onBuka }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-emerald-100 bg-white" data-testid="konten-daftar">
      <table className="w-full min-w-[860px] text-sm">
        <thead className="bg-emerald-50/60 text-left text-[11px] uppercase tracking-wide text-emerald-800/70">
          <tr><th className="px-3 py-2">Kode</th><th className="px-3 py-2">Tipe</th><th className="px-3 py-2">Judul</th><th className="px-3 py-2">Tayang</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Dikerjakan</th><th className="px-3 py-2">Target</th><th className="px-3 py-2">Pilar</th></tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-xs text-emerald-800/60">Belum ada konten.</td></tr>}
          {rows.map((k) => (
            <tr key={k.id} onClick={() => onBuka(k)} className="cursor-pointer border-t border-emerald-50 hover:bg-emerald-50/40">
              <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-emerald-800/70">{k.kode}</td>
              <td className="px-3 py-2"><JenisBadge j={k.jenis} iklan={k.iklan} /></td>
              <td className="max-w-[280px] truncate px-3 py-2 font-medium text-emerald-950">{k.judul}</td>
              <td className="whitespace-nowrap px-3 py-2 text-xs">{tglPendek(k.tanggal_tayang)}{k.jam_tayang ? ` ${k.jam_tayang}` : ""}</td>
              <td className="px-3 py-2"><StatusBadge k={k} /></td>
              <td className="whitespace-nowrap px-3 py-2 text-xs text-emerald-900">{k.pelaksana_nama || "-"}</td>
              <td className={`whitespace-nowrap px-3 py-2 text-xs ${k.terlambat ? "font-semibold text-red-600" : "text-emerald-800/70"}`}>{k.status_konten === "SELESAI" ? "—" : tglPendek(k.deadline)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-xs text-emerald-800/70">{k.pilar || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TabelRekap({ judul, rows }) {
  return (
    <section className="overflow-hidden rounded-xl border border-emerald-100 bg-white">
      <p className="border-b border-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-950">{judul}</p>
      {rows.length === 0 ? <p className="px-4 py-3 text-xs text-emerald-800/50">Belum ada data.</p> : (
        <div className="overflow-x-auto"><table className="w-full text-xs">
          <thead className="text-[10px] uppercase tracking-wide text-emerald-800/50"><tr>
            <th className="px-4 py-1.5 text-left font-medium">{judul.replace("Per ", "")}</th><th className="px-2 text-right font-medium">Konten</th>
            <th className="px-2 text-right font-medium">Rata views</th><th className="px-2 text-right font-medium">Reach</th><th className="px-2 text-right font-medium" title="Interaksi ÷ reach">ER</th>
            <th className="px-2 text-right font-medium">Leads</th><th className="px-4 text-right font-medium">Daftar</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.nama} className="border-t border-emerald-50"><td className="px-4 py-1.5 font-medium text-emerald-950">{r.nama}</td><td className="px-2 text-right tabular-nums">{r.konten}</td>
              <td className="px-2 text-right font-semibold tabular-nums">{fmt(r.rata_views)}</td><td className="px-2 text-right tabular-nums">{fmt(r.reach)}</td>
              <td className="px-2 text-right tabular-nums">{r.er == null ? "—" : `${r.er}%`}</td><td className="px-2 text-right tabular-nums">{r.leads}</td><td className="px-4 text-right tabular-nums">{r.daftar}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}

function Top({ judul, list, key2, onBuka }) {
  return (
    <section className="overflow-hidden rounded-xl border border-emerald-100 bg-white">
      <p className="border-b border-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-950">{judul}</p>
      <ol className="divide-y divide-emerald-50">{list.map((x, i) => (
        <li key={x.id}><button onClick={() => onBuka(x)} className="flex w-full items-center gap-2 px-4 py-2 text-left text-xs hover:bg-emerald-50/50">
          <span className="w-4 font-semibold text-emerald-800/50">{i + 1}</span><JenisBadge j={x.jenis} /><span className="min-w-0 flex-1 truncate text-emerald-950">{x.judul}</span>
          <span className="font-semibold tabular-nums text-emerald-900">{fmt(x[key2])}</span></button></li>
      ))}</ol>
    </section>
  );
}

// Rentang tanggal dipakai bersama semua mode (pipeline, kalender, daftar, performa).
function RentangBar({ rentang, setRentang }) {
  const hari = (n) => { const d = new Date(); const sampai = ymd(d); d.setDate(d.getDate() - (n - 1)); return { dari: ymd(d), sampai }; };
  const bulanIni = () => { const d = new Date(); return { dari: ymd(new Date(d.getFullYear(), d.getMonth(), 1)), sampai: ymd(akhirBulan(d)) }; };
  const geserBulan = (n) => { const d = new Date(`${rentang.dari}T00:00:00`); const a = new Date(d.getFullYear(), d.getMonth() + n, 1); setRentang({ dari: ymd(a), sampai: ymd(akhirBulan(a)) }); };
  const aktif = (r) => r.dari === rentang.dari && r.sampai === rentang.sampai;
  const preset = [["Bulan ini", bulanIni()], ["7 hari", hari(7)], ["30 hari", hari(30)]];
  const bulanLabel = new Date(`${rentang.dari}T00:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-100 bg-white px-2 py-1.5" data-testid="konten-rentang">
      <div className="flex items-center gap-1">
        <Button size="sm" variant="outline" className="h-7 w-7 p-0" onClick={() => geserBulan(-1)} aria-label="Bulan sebelumnya"><ChevronLeft size={14} /></Button>
        <span className="min-w-[110px] text-center text-xs font-semibold text-emerald-950">{bulanLabel}</span>
        <Button size="sm" variant="outline" className="h-7 w-7 p-0" onClick={() => geserBulan(1)} aria-label="Bulan berikutnya"><ChevronRight size={14} /></Button>
      </div>
      <div className="flex flex-wrap gap-1">
        {preset.map(([l, r]) => (
          <button key={l} onClick={() => setRentang(r)} className={`rounded-full border px-2.5 py-0.5 text-[11px] ${aktif(r) ? "border-emerald-800 bg-emerald-800 text-white" : "border-emerald-200 text-emerald-900"}`}>{l}</button>
        ))}
      </div>
      <div className="ml-auto flex items-center gap-1.5 text-[11px] text-emerald-800/70">
        <label htmlFor="rt-dari">Dari</label>
        <Input id="rt-dari" type="date" value={rentang.dari} max={rentang.sampai} onChange={(e) => e.target.value && setRentang({ ...rentang, dari: e.target.value })} className="h-7 w-36 bg-white text-xs" data-testid="rentang-dari" />
        <label htmlFor="rt-sampai">sampai</label>
        <Input id="rt-sampai" type="date" value={rentang.sampai} min={rentang.dari} onChange={(e) => e.target.value && setRentang({ ...rentang, sampai: e.target.value })} className="h-7 w-36 bg-white text-xs" data-testid="rentang-sampai" />
      </div>
    </div>
  );
}

// Grafik garis performa per hari tayang (pilih metrik).
const METRIK_GRAFIK = [["views", "Views", "#0f766e"], ["reach", "Reach", "#2563eb"], ["inter", "Interaksi", "#db2777"], ["leads", "Leads", "#d97706"]];
function GrafikPerforma({ harian }) {
  const [aktif, setAktif] = useState(["views", "inter", "leads"]);
  const data = harian.map((h) => ({ ...h, label: new Date(`${h.tanggal}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short" }) }));
  const tog = (m) => setAktif(aktif.includes(m) ? aktif.filter((x) => x !== m) : [...aktif, m]);
  return (
    <section className="rounded-xl border border-emerald-100 bg-white p-4" data-testid="grafik-performa">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-emerald-950">Tren per hari tayang</p>
        <div className="ml-auto flex flex-wrap gap-1">
          {METRIK_GRAFIK.map(([m, l, w]) => (
            <button key={m} onClick={() => tog(m)} aria-pressed={aktif.includes(m)} className={`rounded-full border px-2.5 py-0.5 text-[11px] ${aktif.includes(m) ? "text-white" : "border-slate-200 bg-white text-slate-500"}`}
              style={aktif.includes(m) ? { background: w, borderColor: w } : undefined}>{l}</button>
          ))}
        </div>
      </div>
      {data.length < 2 ? <p className="py-10 text-center text-xs text-emerald-800/60">Butuh minimal dua hari tayang berdata untuk grafik garis.</p> : (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={fmt} />
              <Tooltip formatter={(v) => fmt(v)} labelFormatter={(l, p) => `${l} · ${p?.[0]?.payload?.konten ?? 0} konten`} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {METRIK_GRAFIK.filter(([m]) => aktif.includes(m)).map(([m, l, w]) => (
                <Line key={m} type="monotone" dataKey={m} name={l} stroke={w} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function Performa({ rentang, jenis, onBuka }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    setD(null);
    K.rekap({ dari: rentang.dari, sampai: rentang.sampai, ...(jenis.length ? { jenis: jenis.join(",") } : {}) }).then(setD).catch((e) => toast.error(formatApiErr(e)));
  }, [rentang.dari, rentang.sampai, jenis]);
  if (!d) return <div className="grid place-items-center p-12"><Loader2 className="animate-spin text-emerald-800" /></div>;
  if (!d.jumlah_konten) return <div className="rounded-xl border border-dashed border-emerald-200 bg-white p-8 text-center text-sm text-emerald-800/70">Belum ada performa untuk rentang & tipe ini. Performa diisi publisher saat konten berstatus Laporan.</div>;
  return (
    <div className="space-y-4" data-testid="konten-performa">
      <GrafikPerforma harian={d.harian || []} />
      <p className="text-xs text-emerald-800/70">{d.jumlah_konten} konten berdata performa (tayang pada rentang ini). ER = interaksi ÷ reach. Leads = DM, tanya harga, tanya program, voice note.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Top judul="Views tertinggi" list={d.top_views} key2="views" onBuka={onBuka} />
        <Top judul="Leads terbanyak" list={d.top_leads} key2="leads" onBuka={onBuka} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <TabelRekap judul="Per tipe" rows={d.jenis} />
        <TabelRekap judul="Per platform" rows={d.platform} />
        <TabelRekap judul="Per pilar" rows={d.pilar} />
        <TabelRekap judul="Per bucket" rows={d.bucket} />
      </div>
    </div>
  );
}

function PilihAnggota({ meta, v, onChange, label, semua = false }) {
  const opsi = semua ? meta.anggota_semua : meta.anggota_tim;
  return (
    <select value={v || ""} onChange={(e) => onChange(e.target.value)} className="h-9 w-full rounded-md border border-input bg-white px-2 text-xs" aria-label={label}>
      <option value="">—</option>{opsi.map((a) => <option key={a.id} value={a.id}>{a.nama}{semua && a.tim ? ` · ${a.tim}` : ""}</option>)}
    </select>
  );
}

function PeranDialog({ meta, onClose, onSaved }) {
  const [peran, setPeran] = useState(Object.fromEntries(Object.entries(meta.peran).map(([r, v]) => [r, v.id || ""])));
  const teks = JENIS_URUT.filter((j) => meta.jenis[j].grup === "TEKS");
  const [penulis, setPenulis] = useState(Object.fromEntries(teks.map((j) => [j, meta.jenis[j].penulis?.id || ""])));
  const simpan = async () => {
    try { onSaved(await K.peran({ peran, penulis })); toast.success("Peran disimpan — tugas konten aktif ikut diperbarui"); }
    catch (e) { toast.error(formatApiErr(e)); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto" data-testid="konten-peran-dialog">
        <DialogHeader><DialogTitle className="font-display text-lg">Peran tim konten</DialogTitle>
          <DialogDescription className="text-emerald-800/70">Menentukan siapa memegang tugas di tiap status. Perubahan langsung berlaku juga untuk konten yang sedang berjalan.</DialogDescription></DialogHeader>
        <div className="space-y-2">
          {["LEAD", "PRODUKSI", "PUBLISHER", "IKLAN"].map((r) => (
            <div key={r} className="grid grid-cols-[150px_1fr] items-center gap-2"><span className="text-xs font-medium text-emerald-950">{PERAN_LABEL[r]}</span>
              <PilihAnggota meta={meta} v={peran[r]} label={r} semua={r === "IKLAN"} onChange={(v) => setPeran({ ...peran, [r]: v })} /></div>
          ))}
          <p className="pt-2 text-xs font-semibold text-emerald-950">Penulis copy (status Scripting)</p>
          {teks.map((j) => (
            <div key={j} className="grid grid-cols-[150px_1fr] items-center gap-2"><span className="text-xs text-emerald-900">{meta.jenis[j].label}</span>
              <PilihAnggota meta={meta} v={penulis[j]} label={j} onChange={(v) => setPenulis({ ...penulis, [j]: v })} /></div>
          ))}
          <p className="text-[10px] text-emerald-800/50">Kosong = Lead konten.</p>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Batal</Button><Button onClick={simpan} className="bg-emerald-900 text-white hover:bg-emerald-800">Simpan</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Panduan({ meta }) {
  const [buka, setBuka] = useState(() => { try { return localStorage.getItem("ws_konten_panduan2") === "1"; } catch { return false; } });
  const toggle = () => { setBuka(!buka); try { localStorage.setItem("ws_konten_panduan2", buka ? "0" : "1"); } catch { /* abaikan */ } };
  const nama = (r, j) => (r === "PENULIS" ? meta.jenis[j].penulis?.nama : meta.peran[r]?.nama) || "-";
  const grup = [["REELS", "Reels / Video", false], ["CAROUSEL", "Carousel & Single image", false], ["REELS", "Konten iklan (Reels; Carousel/Single serupa dengan Designed)", true],
    ["THREADS", "Threads, IG Story, WA Channel", false], ["KOL", "KOL / UGC", false]];
  return (
    <section className="rounded-xl border border-emerald-100 bg-white" data-testid="konten-panduan">
      <button onClick={toggle} className="flex w-full items-center justify-between px-4 py-2 text-left text-sm font-semibold text-emerald-950">
        Siapa memegang status apa <span className="text-xs font-normal text-emerald-700">{buka ? "Tutup" : "Buka"}</span>
      </button>
      {buka && (
        <div className="space-y-3 border-t border-emerald-50 p-4">
          {grup.map(([j, l, ik]) => {
            const alur = ik ? meta.jenis[j].alur_iklan : meta.jenis[j].alur;
            return (
            <div key={l} className="overflow-x-auto">
              <p className="mb-1 text-xs font-semibold text-emerald-950">{l}</p>
              <table className="text-[11px]"><tbody>
                {["LEAD", "PENULIS", "PRODUKSI", "PUBLISHER", "IKLAN"].filter((r) => alur.some((a) => a.pemegang.includes(r)))
                  .filter((r) => r !== "PENULIS" || nama("PENULIS", j) !== nama("LEAD", j)).map((r) => {
                    // Penulis = lead → digabung ke baris lead.
                    const peranku = (a) => [r, ...(r === "LEAD" && nama("PENULIS", j) === nama("LEAD", j) ? ["PENULIS"] : [])].some((x) => a.pemegang.includes(x));
                    const kerjaku = (a) => a.pelaksana === r || (r === "LEAD" && a.pelaksana === "PENULIS" && nama("PENULIS", j) === nama("LEAD", j));
                    return (
                      <tr key={r}><td className="whitespace-nowrap pr-3 font-medium text-emerald-900">{nama(r, j)}</td>
                        {alur.map((a) => <td key={a.k} className="px-0.5 py-0.5"><span className={`whitespace-nowrap rounded px-1.5 py-0.5 ${peranku(a) ? (kerjaku(a) ? "bg-emerald-800 text-white" : "bg-emerald-100 text-emerald-900") : "text-slate-300"}`}>{a.label}</span></td>)}</tr>
                    );
                  })}
              </tbody></table>
            </div>
            );
          })}
          <p className="text-[11px] text-emerald-800/70">Hijau tua = yang mengerjakan langkah itu. Hijau muda = tugasnya ikut tampil di <b>Tugas › Untuk saya</b>. Otomatis: setor hasil/revisi → Review (kuning, tugas lead); disetujui → Posting (organik) atau Edited/Designed (iklan, tugas tim iklan); semua link platform terisi → Posted; 72 jam setelah Posted → Laporan; laporan terisi → Selesai. Target produksi = H-1 jadwal posting terdekat; editor tidak bisa mengubah jadwal, tapi bisa minta perpanjangan. Semua anggota tim tetap bisa melihat seluruh konten di menu ini.</p>
        </div>
      )}
    </section>
  );
}

export default function Konten() {
  const [meta, setMeta] = useState(null);
  const [rows, setRows] = useState(null);
  const [view, setView] = useState(() => { try { return localStorage.getItem("ws_konten_view") || "pipeline"; } catch { return "pipeline"; } });
  const [rentang, setRentangRaw] = useState(() => { const d = new Date(); return { dari: ymd(new Date(d.getFullYear(), d.getMonth(), 1)), sampai: ymd(akhirBulan(d)) }; });
  const setRentang = (r) => { if (r.dari && r.sampai && r.dari <= r.sampai) setRentangRaw(r); else toast.error("Tanggal awal harus sebelum tanggal akhir"); };
  const bulan = new Date(`${rentang.dari}T00:00:00`); // bulan grid kalender
  const [jenis, setJenis] = useState([]);
  const [punyaSaya, setPunyaSaya] = useState(false);
  const [q, setQ] = useState("");
  const [buka, setBuka] = useState(null);
  const [dlg, setDlg] = useState(null);
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const loc = useLocation();

  const pilihView = (v) => { setView(v); try { localStorage.setItem("ws_konten_view", v); } catch { /* abaikan */ } };
  const rentangKey = `${rentang.dari}|${rentang.sampai}`;
  const load = async () => {
    try {
      setRows(await K.list({ dari: rentang.dari, sampai: rentang.sampai, arsip: view !== "pipeline" }));
    } catch (e) { toast.error(formatApiErr(e)); setRows([]); }
  };
  useEffect(() => { K.meta().then(setMeta).catch((e) => toast.error(formatApiErr(e))); }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [antrean, setAntrean] = useState(null);
  const muatAntrean = async () => { try { setAntrean(await K.antrean()); } catch (e) { toast.error(formatApiErr(e)); setAntrean({ items: [], total: 0, perlu_tindakan: 0 }); } };
  useEffect(() => { if (view === "performa") return; if (view === "antrean") { muatAntrean(); return; } setRows(null); load(); }, [view, rentangKey]);
  // Detail konten disimpan di URL (?buka=<id>) supaya tombol kembali HP menutup pop-up, bukan pindah halaman.
  useEffect(() => {
    const id = sp.get("buka");
    if (id) K.detail(id).then(setBuka).catch((e) => toast.error(formatApiErr(e)));
    else setBuka(null);
  }, [sp]);
  const tutup = () => {
    if (loc.state?.kontenBuka) { navigate(-1); return; } // entri riwayat yang kita buat saat membuka pop-up
    setBuka(null);
    if (sp.get("buka")) { sp.delete("buka"); setSp(sp, { replace: true }); }
  };
  const bukaKonten = (k) => { const p = new URLSearchParams(sp); p.set("buka", k.id); setSp(p, { state: { kontenBuka: true } }); };
  const segar = (k) => { if (k) setBuka(k); if (view !== "performa") load(); };

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows || []).filter((k) => (!jenis.length || jenis.includes(k.jenis))
      && (!punyaSaya || (k.pemegang_ids || []).includes(meta?.anggota_id))
      && (!s || `${k.kode} ${k.judul} ${k.pilar || ""} ${k.status_label}`.toLowerCase().includes(s))
      && (view !== "pipeline" || k.status_konten !== "SELESAI" || (Date.now() - new Date(k.updated_at || k.created_at).getTime()) < 14 * 864e5));
  }, [rows, q, jenis, punyaSaya, meta, view]);
  const telat = filtered.filter((k) => k.terlambat).length;
  const togJenis = (j) => setJenis(jenis.includes(j) ? jenis.filter((x) => x !== j) : [...jenis, j]);

  if (!meta) return <div className="grid place-items-center p-12"><Loader2 className="animate-spin text-emerald-800" /></div>;

  return (
    <div className="space-y-4" data-testid="konten-page">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-100 bg-white px-4 py-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-semibold text-emerald-950">Produksi Konten</h3>
          <p className="text-xs text-emerald-800/70">Satu konten = satu tugas. Statusnya mengikuti alur tipe konten, dan tugasnya berpindah ke orang yang memegang tiap status.
            {telat > 0 && <b className="ml-1 text-red-600">{telat} konten lewat target.</b>}</p>
        </div>
        {meta.bisa_kelola && <Button size="sm" variant="outline" onClick={() => setDlg("peran")} className="h-8 text-xs" data-testid="konten-peran"><Settings2 size={13} /> Peran</Button>}
        <Button size="sm" onClick={() => setDlg("baru")} className="h-8 bg-emerald-900 text-xs text-white hover:bg-emerald-800" data-testid="konten-baru"><Plus size={13} /> Konten baru</Button>
      </div>

      <Panduan meta={meta} />

      {view !== "antrean" && <RentangBar rentang={rentang} setRentang={setRentang} />}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-emerald-200 bg-white p-1">
          {VIEWS.map(([k, l, I]) => (
            <button key={k} onClick={() => pilihView(k)} data-testid={`konten-view-${k}`}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${view === k ? "bg-emerald-900 text-white" : "text-emerald-800"}`}><I size={13} /> {l}
              {k === "antrean" && antrean?.perlu_tindakan > 0 && <span className="ml-0.5 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white" data-testid="antrean-badge">{antrean.perlu_tindakan}</span>}
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-56">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-emerald-700/60" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari kode, judul, status…" className="h-8 bg-white pl-8 text-xs" />
        </div>
      </div>
      {view !== "antrean" && <div className="flex flex-wrap items-center gap-1" data-testid="konten-filter-jenis">
        <button onClick={() => setJenis([])} className={`rounded-full border px-2.5 py-0.5 text-[11px] ${!jenis.length ? "border-emerald-800 bg-emerald-800 text-white" : "border-emerald-200 bg-white text-emerald-900"}`}>Semua tipe</button>
        {JENIS_URUT.map((j) => (
          <button key={j} onClick={() => togJenis(j)} className={`rounded-full border px-2.5 py-0.5 text-[11px] ${jenis.includes(j) ? "border-emerald-800 bg-emerald-800 text-white" : "border-emerald-200 bg-white text-emerald-900"}`} data-testid={`konten-jenis-${j}`}>{JENIS_PENDEK[j]}</button>
        ))}
        {meta.anggota_id && view !== "performa" && (
          <button onClick={() => setPunyaSaya(!punyaSaya)} className={`ml-1 flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] ${punyaSaya ? "border-amber-500 bg-amber-100 text-amber-900" : "border-emerald-200 bg-white text-emerald-900"}`} data-testid="konten-punya-saya"><UserCheck size={11} /> Pegangan saya</button>
        )}
        {view === "pipeline" && <span className="text-[10px] text-emerald-800/50">{jenis.length === 1 ? `Kolom = status ${meta.jenis[jenis[0]].label}` : "Pilih satu tipe untuk melihat kolom per status"}</span>}
      </div>}

      {view === "antrean" ? <Antrean data={antrean} bisaAtur={meta.bisa_kelola || (meta.anggota_id && meta.peran?.PUBLISHER?.id === meta.anggota_id)} onBuka={bukaKonten} onChanged={muatAntrean} />
        : view === "performa" ? <Performa rentang={rentang} jenis={jenis} onBuka={bukaKonten} />
        : rows === null ? <div className="grid place-items-center p-12"><Loader2 className="animate-spin text-emerald-800" /></div>
        : view === "pipeline" ? <Pipeline rows={filtered} jenis={jenis} meta={meta} onBuka={bukaKonten} />
        : view === "kalender" ? <Kalender rows={filtered} bulan={bulan} onBuka={bukaKonten} meta={meta} />
        : <Daftar rows={filtered} onBuka={bukaKonten} />}

      {buka && <DetailKonten k={buka} meta={meta} onClose={tutup} onSaved={segar} />}
      {dlg === "baru" && <BaruDialog meta={meta} onClose={() => setDlg(null)} onSaved={(k) => { setDlg(null); segar(k); }} />}
      {dlg === "peran" && <PeranDialog meta={meta} onClose={() => setDlg(null)} onSaved={(m) => { setMeta(m); setDlg(null); load(); }} />}
    </div>
  );
}
