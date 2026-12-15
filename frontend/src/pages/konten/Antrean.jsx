import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, AlertTriangle, Clock, Send, RotateCcw, XCircle, ExternalLink, CheckCircle2, CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatApiErr } from "@/lib/AuthContext";
import { K, JenisBadge, tglPendek } from "./shared";

// Tampilan antrean posting: apa yang tayang hari ini, dan apa yang gagal atau terlewat.
const STATE = {
  tayang: { label: "Tayang", cls: "bg-emerald-100 text-emerald-800", icon: CheckCircle2 },
  terjadwal: { label: "Terjadwal", cls: "bg-violet-100 text-violet-800", icon: CalendarClock },
  diproses: { label: "Diproses", cls: "bg-sky-100 text-sky-800", icon: Clock },
  belum_dikirim: { label: "Belum dikirim", cls: "bg-slate-100 text-slate-700", icon: Clock },
  lewat: { label: "Lewat jam", cls: "bg-red-100 text-red-700", icon: AlertTriangle },
  gagal: { label: "Gagal", cls: "bg-red-600 text-white", icon: AlertTriangle },
  manual: { label: "Manual", cls: "bg-amber-50 text-amber-900", icon: Clock },
};

function Baris({ b, item, bisaAtur, busy, onKirim, onBatal, onBuka }) {
  const st = STATE[b.state] || STATE.belum_dikirim;
  const Icon = st.icon;
  const platformNyata = b.platform !== "-";  // baris "Sistem" hanya menampilkan pesan, tanpa aksi
  const bisaKirim = platformNyata && bisaAtur && item.otomatis && ["belum_dikirim", "lewat", "gagal"].includes(b.state);
  const bisaBatal = platformNyata && bisaAtur && item.otomatis && b.state === "terjadwal";
  return (
    <li className={`flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5 ${b.perlu ? "bg-red-50" : "bg-white"}`} data-testid={`antrean-${item.kode}-${b.platform}`}>
      <span className="w-20 shrink-0 text-xs font-semibold text-emerald-950">{b.label}</span>
      <span className="w-24 shrink-0 text-[11px] tabular-nums text-emerald-800/80">{b.tanggal ? `${tglPendek(b.tanggal)}${b.jam ? ` ${b.jam}` : ""}` : "—"}</span>
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${st.cls}`}><Icon size={10} />{st.label}</span>
      {b.pesan && <span className="min-w-0 flex-1 truncate text-[11px] text-red-700" title={b.pesan}>{b.pesan}</span>}
      <div className="ml-auto flex flex-wrap gap-1">
        {b.post_url && <a href={b.post_url} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 items-center gap-1 rounded border border-emerald-200 px-2 text-[11px] text-emerald-800 hover:bg-emerald-50"><ExternalLink size={11} />Buka post</a>}
        {bisaKirim && (
          <Button size="sm" disabled={busy} onClick={() => onKirim(item, b.platform)} className="h-7 bg-violet-700 px-2 text-[11px] text-white hover:bg-violet-800" data-testid="antrean-kirim">
            {b.state === "gagal" ? <><RotateCcw size={11} /> Coba lagi</> : <><Send size={11} /> Kirim sekarang</>}
          </Button>
        )}
        {bisaBatal && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onBatal(item, b.platform)} className="h-7 px-2 text-[11px]" data-testid="antrean-batal"><XCircle size={11} /> Batalkan jadwal</Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => onBuka(item)} className="h-7 px-2 text-[11px]">Buka</Button>
      </div>
    </li>
  );
}

export default function Antrean({ data, bisaAtur, onBuka, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("perlu");  // perlu | semua
  const items = useMemo(() => {
    const list = data?.items || [];
    return filter === "perlu" ? list.filter((x) => x.perlu > 0) : list;
  }, [data, filter]);
  if (!data) return <div className="grid place-items-center p-12"><Loader2 className="animate-spin text-emerald-800" /></div>;

  const jalan = async (fn, ok) => {
    setBusy(true);
    try { await fn(); toast.success(ok); await onChanged(); }
    catch (e) { toast.error(formatApiErr(e)); }
    setBusy(false);
  };
  const kirim = (item, platform) => jalan(() => K.kirimUpload(item.id, [platform]), "Dikirim ke Upload-Post");
  const batal = (item, platform) => {
    if (!window.confirm("Batalkan jadwal platform ini di Upload-Post? Konten tetap di tahap Posting dan bisa dikirim ulang.")) return;
    jalan(() => K.batalJadwal(item.id, platform), "Jadwal dibatalkan");
  };

  return (
    <section className="space-y-3" data-testid="antrean">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-emerald-200 bg-white p-1 text-xs">
          {[["perlu", `Perlu tindakan${data.perlu_tindakan ? ` (${data.perlu_tindakan})` : ""}`], ["semua", `Semua (${data.total})`]].map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}
              className={`rounded-md px-2.5 py-1 font-medium ${filter === k ? "bg-emerald-900 text-white" : "text-emerald-800"}`} data-testid={`antrean-filter-${k}`}>{l}</button>
          ))}
        </div>
        <p className="text-[11px] text-emerald-800/60">Urutan: yang perlu tindakan di atas, lalu jadwal terdekat. Hanya konten di tahap Posting.</p>
      </div>
      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-emerald-200 bg-white p-8 text-center text-sm text-emerald-800/70">
          {filter === "perlu" ? "Tidak ada yang perlu tindakan. Semua jadwal aman." : "Belum ada konten di tahap Posting."}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2" data-testid="antrean-list">
          {items.map((item) => (
            <article key={item.id} className={`space-y-2 rounded-xl border bg-white p-3 ${item.perlu ? "border-red-300" : "border-emerald-100"}`} data-testid={`antrean-item-${item.kode}`}>
              <header className="flex flex-wrap items-center gap-2">
                <JenisBadge j={item.jenis} />
                <span className="font-mono text-[10px] text-emerald-800/60">{item.kode}</span>
                <span className={`ml-auto rounded px-1.5 py-px text-[10px] font-semibold ${item.otomatis ? (item.mode === "otomatis" ? "bg-violet-100 text-violet-800" : "bg-slate-100 text-slate-700") : "bg-amber-50 text-amber-900"}`}>
                  {!item.otomatis ? "Posting manual" : item.mode === "otomatis" ? "Otomatis" : "Manual (Upload-Post)"}
                </span>
              </header>
              <p className="line-clamp-2 text-sm font-medium leading-snug text-emerald-950">{item.judul}</p>
              <ul className="space-y-1">
                {item.platforms.map((b) => (
                  <Baris key={b.platform} b={b} item={item} bisaAtur={bisaAtur} busy={busy} onKirim={kirim} onBatal={batal} onBuka={onBuka} />
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
