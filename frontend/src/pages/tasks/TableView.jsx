import { Fragment, useState } from "react";
import { DndContext, PointerSensor, useSensor, useSensors, closestCenter } from "@dnd-kit/core";
import { arrayMove, SortableContext, verticalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, Trash2, ArrowRightLeft, Archive, ArchiveRestore, MoreVertical, Pencil, GripVertical, Repeat, Plus, X, Columns3, ArrowUp, ArrowDown, RotateCcw } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TIPES, KONTEN_JENIS, KontenStatus, UpdateBadge } from "./shared";
import { RoleTag, raciRoles, PersonSelect, PeopleSelect, RaciLegend } from "./raci";
import { reorderTasks, createTaskList, updateTaskList, deleteTaskList, createTaskLabel, updateTaskLabel, deleteTaskLabel } from "@/lib/api";
import { toast } from "sonner";

// Kolom yang urutannya bisa diatur pengguna (No & Nama Tugas tetap di kiri). Tersimpan per perangkat.
export const KOLOM_DEFAULT = ["tipe", "status", "r", "a", "c", "i", "prioritas", "mulai", "deadline", "hasil"];
const KOLOM_NAMA = { tipe: "Tipe", status: "Status", r: "Mengerjakan (R)", a: "Penyetuju (A)", c: "Konsultasi (C)", i: "Info (I)", prioritas: "Prioritas", mulai: "Mulai", deadline: "Deadline", hasil: "Hasil Tugas" };
const KOLOM_KEY = "ws_tabel_kolom_v1";
function bacaUrutan() {
  try {
    const v = JSON.parse(localStorage.getItem(KOLOM_KEY) || "null");
    if (Array.isArray(v) && v.length === KOLOM_DEFAULT.length && KOLOM_DEFAULT.every((k) => v.includes(k))) return v;
  } catch { /* abaikan */ }
  return KOLOM_DEFAULT;
}

const STATUS_LABELS = { BELUM_MULAI: "Belum Mulai", DALAM_PROSES: "Dalam Proses", MENUNGGU_REVIEW: "Menunggu review", SELESAI: "Selesai", TERKENDALA: "Terkendala", REVISI: "Revisi" };
const STATUS_COLORS = { BELUM_MULAI: "bg-slate-100 text-slate-700", DALAM_PROSES: "bg-amber-100 text-amber-800", MENUNGGU_REVIEW: "bg-violet-100 text-violet-800", SELESAI: "bg-emerald-100 text-emerald-800", TERKENDALA: "bg-orange-100 text-orange-800", REVISI: "bg-red-100 text-red-700" };

export default function TableView({
  tasks, lists, labels, anggotaAll, divisiList, currentDivisiId,
  selectedIds, setSelectedIds,
  onSaveCell, onEdit, onMove, onArchive, onUnarchive, onDelete, onReorderLocal, arsipMode,
  refreshLists, refreshLabels, refreshAnggota, isSpv = true, myAnggotaId = null, onSetujui = null, emptyText = "Tidak ada tugas.",
}) {
  const listMap = Object.fromEntries(lists.map((l) => [l.id, l]));
  const labelMap = Object.fromEntries(labels.map((l) => [l.id, l]));
  const anggotaMap = Object.fromEntries(anggotaAll.map((a) => [a.id, a]));

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [urutan, setUrutanRaw] = useState(bacaUrutan);
  const [tarik, setTarik] = useState(null);
  const [sasaran, setSasaran] = useState(null);
  const setUrutan = (u) => { setUrutanRaw(u); try { localStorage.setItem(KOLOM_KEY, JSON.stringify(u)); } catch { /* abaikan */ } };
  const pindahKolom = (dari, ke) => {
    setTarik(null); setSasaran(null);
    if (!dari || !ke || dari === ke || !urutan.includes(dari) || !urutan.includes(ke)) return;
    const u = urutan.filter((x) => x !== dari);
    u.splice(u.indexOf(ke) + (urutan.indexOf(dari) < urutan.indexOf(ke) ? 1 : 0), 0, dari);
    setUrutan(u);
  };
  const header = {
    tipe: "Tipe",
    status: (
      <ColumnHeader label="Status" items={lists} refresh={refreshLists}
        onCreate={async (nama) => { await createTaskList({ nama, divisi_id: currentDivisiId }); }}
        onUpdate={async (item, patch) => { await updateTaskList(item.id, { ...item, ...patch }); }}
        onDelete={async (id) => { await deleteTaskList(id); }} />
    ),
    r: <span className="inline-flex items-center gap-1.5" title="Responsible — mengerjakan"><RoleTag role="R" /> Mengerjakan</span>,
    a: <span className="inline-flex items-center gap-1.5" title="Accountable — menyetujui hasil"><RoleTag role="A" /> Penyetuju</span>,
    c: <span className="inline-flex items-center gap-1.5" title="Consulted — dimintai masukan"><RoleTag role="C" /> Konsultasi</span>,
    i: <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Informed — diberi kabar"><RoleTag role="I" /> Info</span>,
    prioritas: "Prioritas", mulai: "Mulai", deadline: "Deadline", hasil: "Hasil Tugas",
  };

  const toggleSelect = (id) => setSelectedIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  const anySelected = selectedIds.length > 0;
  const allSelected = tasks.length > 0 && selectedIds.length === tasks.length;

  const onDragEnd = async (evt) => {
    if (!evt.over || evt.active.id === evt.over.id) return;
    const oldIdx = tasks.findIndex((t) => t.id === evt.active.id);
    const newIdx = tasks.findIndex((t) => t.id === evt.over.id);
    const reordered = arrayMove(tasks, oldIdx, newIdx);
    onReorderLocal(reordered);
    try { await reorderTasks(reordered.map((t) => t.id)); }
    catch { toast.error("Gagal simpan urutan"); }
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <div className="overflow-hidden rounded-xl border border-emerald-100 bg-white" data-testid="task-table">
        <div className="flex items-center gap-3 border-b border-emerald-100 px-3 py-1.5 text-[11px] text-emerald-800/70"><RaciLegend /><span>Kolom bertanda R/A/C/I adalah pembagian peran tiap tugas. Seret judul kolom untuk memindah urutannya.</span>
          <AturKolom urutan={urutan} setUrutan={setUrutan} /></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1400px] text-sm">
            <thead className="whitespace-nowrap bg-emerald-50 text-left">
              <tr>
                <th className="w-12 p-3">
                  {anySelected ? (
                    <input type="checkbox" checked={allSelected}
                      onChange={(e) => setSelectedIds(e.target.checked ? tasks.map((t) => t.id) : [])}
                      data-testid="select-all-checkbox" className="h-4 w-4 cursor-pointer" />
                  ) : <span className="text-[11px] font-semibold text-emerald-900/70">No</span>}
                </th>
                <th className="p-3 font-semibold text-emerald-900">Nama Tugas</th>
                {urutan.map((k) => (
                  <th key={k} draggable onDragStart={(e) => { setTarik(k); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", `kolom:${k}`); }}
                    onDragOver={(e) => { e.preventDefault(); if (tarik !== k) setSasaran(k); }} onDragLeave={() => setSasaran(null)}
                    onDrop={(e) => { e.preventDefault(); const d = e.dataTransfer.getData("text/plain"); pindahKolom(d.startsWith("kolom:") ? d.slice(6) : tarik, k); }} onDragEnd={() => { setTarik(null); setSasaran(null); }}
                    className={`${KOLOM_LEBAR[k]} cursor-grab select-none p-3 font-semibold text-emerald-900 ${tarik === k ? "opacity-40" : ""} ${sasaran === k ? "border-l-2 border-emerald-600 bg-emerald-100" : ""}`}
                    title="Seret untuk memindah kolom" data-testid={`th-${k}`}>
                    <span className="inline-flex items-center gap-1"><GripVertical size={11} className="text-emerald-700/30" />{header[k]}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
              <tbody>
                {tasks.map((t, idx) => (
                  <Row key={t.id} task={t} idx={idx + 1} lists={lists} labels={labels} labelMap={labelMap} listMap={listMap}
                    anggotaAll={anggotaAll} anggotaMap={anggotaMap} divisiList={divisiList} currentDivisiId={currentDivisiId}
                    selected={selectedIds.includes(t.id)} anySelected={anySelected}
                    onToggleSelect={() => toggleSelect(t.id)} onSaveCell={onSaveCell}
                    onEdit={onEdit} onMove={onMove} onArchive={onArchive} onUnarchive={onUnarchive} onDelete={onDelete}
                    arsipMode={arsipMode} isSpv={isSpv} myAnggotaId={myAnggotaId} onSetujui={onSetujui}
                    refreshLists={refreshLists} refreshLabels={refreshLabels} refreshAnggota={refreshAnggota} urutan={urutan} />
                ))}
                {tasks.length === 0 && (
                  <tr><td colSpan={12} className="p-8 text-center text-sm text-emerald-800/60">{emptyText}</td></tr>
                )}
              </tbody>
            </SortableContext>
          </table>
        </div>
      </div>
    </DndContext>
  );
}

const KOLOM_LEBAR = { tipe: "", status: "", r: "w-36", a: "w-36", c: "w-36", i: "w-32", prioritas: "w-28", mulai: "w-32", deadline: "w-32", hasil: "w-48" };

// Alternatif tanpa seret (mis. di HP/trackpad): naik/turun + kembalikan ke urutan bawaan.
function AturKolom({ urutan, setUrutan }) {
  const geser = (i, d) => { const u = [...urutan]; [u[i], u[i + d]] = [u[i + d], u[i]]; setUrutan(u); };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50" data-testid="atur-kolom"><Columns3 size={12} /> Atur kolom</button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-2" align="end">
        <p className="mb-1 text-[10px] font-semibold uppercase text-emerald-800/60">Urutan kolom</p>
        {urutan.map((k, i) => (
          <div key={k} className="flex items-center gap-1 rounded px-1 py-0.5 text-xs hover:bg-emerald-50">
            <span className="flex-1 text-emerald-950">{KOLOM_NAMA[k]}</span>
            <button disabled={i === 0} onClick={() => geser(i, -1)} className="rounded p-0.5 text-emerald-700 disabled:opacity-20" aria-label={`Naikkan ${KOLOM_NAMA[k]}`}><ArrowUp size={12} /></button>
            <button disabled={i === urutan.length - 1} onClick={() => geser(i, 1)} className="rounded p-0.5 text-emerald-700 disabled:opacity-20" aria-label={`Turunkan ${KOLOM_NAMA[k]}`}><ArrowDown size={12} /></button>
          </div>
        ))}
        <button onClick={() => setUrutan(KOLOM_DEFAULT)} className="mt-1 flex w-full items-center justify-center gap-1 rounded border border-emerald-100 py-1 text-[11px] text-emerald-800 hover:bg-emerald-50"><RotateCcw size={11} /> Urutan bawaan</button>
      </PopoverContent>
    </Popover>
  );
}

function ColumnHeader({ label, items, onCreate, onUpdate, onDelete, refresh }) {
  const [open, setOpen] = useState(false);
  const [nama, setNama] = useState("");
  const submit = async () => {
    if (!nama.trim()) return;
    try { await onCreate(nama.trim()); setNama(""); refresh(); toast.success(`${label} ditambahkan`); }
    catch { toast.error("Gagal"); }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="flex items-center gap-1 hover:text-emerald-700" data-testid={`col-header-${label.toLowerCase()}`}>
          {label} <Plus size={11} className="opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" align="start">
        <p className="mb-1 text-[10px] uppercase font-semibold text-emerald-800/60">Kelola {label}</p>
        <div className="max-h-48 space-y-0.5 overflow-auto">
          {items.map((it) => (
            <div key={it.id} className="group flex items-center gap-1.5 rounded px-1.5 py-1 text-xs hover:bg-emerald-50">
              {it.warna && <span className="h-2.5 w-2.5 rounded-full" style={{ background: it.warna }} />}
              {onUpdate ? (
                <Input className="h-6 flex-1 border-transparent bg-transparent px-1 text-xs hover:border-emerald-200" defaultValue={it.nama}
                  onBlur={(e) => e.target.value !== it.nama && onUpdate(it, { nama: e.target.value }).then(refresh)} />
              ) : (
                <span className="flex-1 text-emerald-900">{it.nama}</span>
              )}
              {onDelete && (
                <button onClick={async () => { if (window.confirm(`Hapus "${it.nama}"?`)) { await onDelete(it.id); refresh(); toast.success("Dihapus"); } }}
                  className="rounded p-0.5 text-red-500 opacity-0 hover:bg-red-50 group-hover:opacity-100"><Trash2 size={11} /></button>
              )}
            </div>
          ))}
          {items.length === 0 && <p className="px-1.5 py-2 text-[10px] italic text-emerald-800/50">Belum ada.</p>}
        </div>
        <div className="mt-2 flex gap-1 border-t border-emerald-100 pt-2">
          {onCreate ? (
            <>
              <Input className="h-7 flex-1 text-xs" placeholder={`+ ${label} baru`} value={nama} onChange={(e) => setNama(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()} data-testid={`col-header-input-${label.toLowerCase()}`} />
              <Button size="sm" onClick={submit} className="h-7 bg-emerald-700 px-2 hover:bg-emerald-800"><Plus size={12} /></Button>
            </>
          ) : <p className="px-1 py-0.5 text-[10px] italic text-emerald-800/50">Hanya SPV yang bisa menambah.</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Row({ task, idx, lists, labels, labelMap, listMap, anggotaAll, anggotaMap, divisiList, currentDivisiId, selected, anySelected, onToggleSelect, onSaveCell, onEdit, onMove, onArchive, onUnarchive, onDelete, arsipMode, isSpv = true, myAnggotaId = null, onSetujui = null, refreshLists, refreshLabels, refreshAnggota, urutan = KOLOM_DEFAULT }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };
  const isKonten = !!task.konten_id;
  const isRutin = task.kategori !== "PROJECT" && !isKonten;
  const isMoved = !!task.moved_at;
  const myRoles = raciRoles(task, myAnggotaId);
  const canDef = (isSpv || myRoles.includes("A")) && !isKonten;
  const canWork = isSpv || myRoles.includes("R");
  const raciExclude = [task.penerima_tugas_id, task.pemberi_id].filter(Boolean);
  const sel = {
    tipe: (
      <td className="p-2">{isKonten ? <span className="whitespace-nowrap text-[11px] font-semibold text-emerald-900">{KONTEN_JENIS[task.konten_jenis] || "Konten"}</span> : <CellSelectSimple value={task.kategori} options={TIPES.map((t) => ({ id: t, nama: t }))} onChange={(v) => onSaveCell(task.id, { kategori: v })} testId={`row-tipe-${task.id}`} />}</td>
    ),
    status: (
      <td className="p-2">
        {isKonten ? <KontenStatus t={task} /> : isRutin ? (
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-purple-100 px-2.5 py-1 text-[11px] font-semibold text-purple-800">
            <Repeat size={10} /> On Tracker
          </span>
        ) : (task.list_id && !listMap[task.list_id]) || ["MENUNGGU_REVIEW", "REVISI", "TERKENDALA"].includes(task.status) ? (
          // List milik divisi lain (delegasi) → tampilkan status sebagai badge statis
          <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_COLORS[task.status] || STATUS_COLORS.BELUM_MULAI}`} data-testid={`row-status-${task.id}`}>
            {STATUS_LABELS[task.status] || task.status}
          </span>
        ) : (
          !canWork ? (
            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_COLORS[task.status] || STATUS_COLORS.BELUM_MULAI}`}>{STATUS_LABELS[task.status] || task.status}</span>
          ) :
          <CellSelectWithAdd value={task.list_id} options={lists} onChange={(v) => onSaveCell(task.id, { list_id: v })}
            onAddInline={async (nama) => { await createTaskList({ nama, divisi_id: currentDivisiId }); refreshLists(); }} testId={`row-list-${task.id}`} placeholder="—" />
        )}
      </td>
    ),
    r: (
      <td className="p-2">
        <PersonSelect compact value={task.penerima_tugas_id} anggotaAll={anggotaAll} divisiList={divisiList} disabled={!canDef}
          onChange={(v) => onSaveCell(task.id, { penerima_tugas_id: v })} placeholder="—" testId={`row-raci-r-${task.id}`} />
      </td>
    ),
    a: (
      <td className="p-2">
        <PersonSelect compact value={task.pemberi_id} anggotaAll={anggotaAll} divisiList={divisiList} disabled={!canDef}
          onChange={(v) => onSaveCell(task.id, { pemberi_id: v })} placeholder="—" testId={`row-raci-a-${task.id}`} />
      </td>
    ),
    c: (
      <td className="p-2">
        <PeopleSelect compact value={task.consulted_ids || []} anggotaAll={anggotaAll} divisiList={divisiList} exclude={raciExclude} disabled={!canDef}
          onChange={(v) => onSaveCell(task.id, { consulted_ids: v })} placeholder="+ C" testId={`row-raci-c-${task.id}`} />
      </td>
    ),
    i: (
      <td className="p-2">
        <PeopleSelect compact value={task.informed_ids || []} anggotaAll={anggotaAll} divisiList={divisiList} exclude={[...raciExclude, ...(task.consulted_ids || [])]} disabled={!canDef}
          onChange={(v) => onSaveCell(task.id, { informed_ids: v })} placeholder="+ I" testId={`row-raci-i-${task.id}`} />
      </td>
    ),
    prioritas: (
      <td className="p-2">
        <PrioritasCell task={task} disabled={!canDef} onSaveCell={onSaveCell} />
      </td>
    ),
    mulai: (
      <td className="p-2">
        <input type="date" defaultValue={task.tanggal_mulai || ""}
          onBlur={(e) => e.target.value !== (task.tanggal_mulai || "") && onSaveCell(task.id, { tanggal_mulai: e.target.value || null })}
          className={`w-full rounded border-transparent bg-transparent px-2 py-1 text-xs hover:border-emerald-200 focus:border-emerald-400 focus:text-emerald-900 focus:outline-none ${task.tanggal_mulai ? "text-emerald-900" : "text-emerald-800/25"}`}
          data-testid={`row-mulai-${task.id}`} />
      </td>
    ),
    deadline: (
      <td className="p-2">
        <input type="date" defaultValue={task.deadline || ""} disabled={!canDef}
          onBlur={(e) => e.target.value !== (task.deadline || "") && onSaveCell(task.id, { deadline: e.target.value || null })}
          className={`w-full rounded border-transparent bg-transparent px-2 py-1 text-xs hover:border-emerald-200 focus:border-emerald-400 focus:text-emerald-900 focus:outline-none ${task.deadline ? "text-emerald-900" : "text-emerald-800/25"}`}
          data-testid={`row-deadline-${task.id}`} />
        {task.deadline && (
          <input type="time" defaultValue={task.deadline_jam || ""} disabled={!canDef} key={`${task.id}-${task.deadline_jam || ""}`}
            onBlur={(e) => e.target.value !== (task.deadline_jam || "") && onSaveCell(task.id, { deadline_jam: e.target.value || "" })}
            className="w-full rounded border-transparent bg-transparent px-2 py-0.5 text-[11px] text-emerald-800/80 hover:border-emerald-200 focus:border-emerald-400 focus:outline-none"
            data-testid={`row-deadline-jam-${task.id}`} />
        )}
      </td>
    ),
    hasil: (
      <td className="max-w-[220px] p-2" data-testid={`row-hasil-${task.id}`}>
        {task.hasil_link ? (
          <a href={task.hasil_link} target="_blank" rel="noopener noreferrer" data-testid={`row-hasil-link-${task.id}`}
            className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-200">
            Link ↗
          </a>
        ) : null}
        {task.hasil_catatan ? (
          <p className="mt-1 line-clamp-2 break-words text-[10px] text-emerald-800/70">{task.hasil_catatan}</p>
        ) : null}
        {!task.hasil_link && !task.hasil_catatan && <span className="text-xs text-emerald-800/30">—</span>}
        {task.status === "MENUNGGU_REVIEW" && canDef && onSetujui && (
          <button onClick={() => onSetujui(task.id)} data-testid={`row-setujui-${task.id}`}
            className="mt-1 block rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-800">Setujui</button>
        )}
      </td>
    ),
  };

  return (
    <tr ref={setNodeRef} style={style}
      className={`group border-t border-emerald-50 transition hover:bg-emerald-50/40 ${selected ? "bg-amber-50/60" : ""} ${isMoved ? "border-l-4 border-l-red-400" : ""}`}
      data-testid={`task-row-${task.id}`}>
      <td className="p-3">
        <div className="flex items-center gap-1">
          <button {...attributes} {...listeners} className="cursor-grab text-emerald-700/40 hover:text-emerald-700 active:cursor-grabbing" data-testid={`row-drag-${task.id}`}><GripVertical size={14} /></button>
          <button onClick={onToggleSelect} data-testid={`row-check-${task.id}`}
            className={`flex h-5 w-5 items-center justify-center rounded transition ${
              selected ? "bg-emerald-900 text-white" : anySelected ? "border border-emerald-400 bg-white" : "text-xs text-emerald-900/60 hover:border hover:border-emerald-400 hover:bg-white"
            }`}>{selected ? <Check size={12} /> : (anySelected ? "" : idx)}</button>
        </div>
      </td>

      <td className="max-w-[300px] p-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <button onClick={() => onEdit(task)} className="block w-full truncate text-left font-medium text-emerald-950 hover:text-emerald-700 hover:underline" data-testid={`row-nama-${task.id}`}>{task.nama}</button>
            {(isMoved || myRoles.length > 0 || task.brief_link || task.status === "REVISI" || task.pengajuan_pindah || task.update_baru) && (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <UpdateBadge u={task.update_baru} />
                {task.pengajuan_pindah && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800" title={`Diajukan pindah ke ${task.pengajuan_pindah.ke_nama}`}>PINDAH?</span>}
                {isMoved && <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[9px] font-bold text-red-700">BARU</span>}
                {task.status === "REVISI" && (
                  <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[9px] font-bold text-white" data-testid={`row-revisi-${task.id}`}
                    title={task.revisi_catatan || ""}>REVISI{task.revisi_count > 1 ? ` #${task.revisi_count}` : ""}</span>
                )}
                {myRoles.length > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-[9px] text-emerald-800/60" data-testid={`row-peran-${task.id}`}>Anda: {myRoles.map((r) => <RoleTag key={r} role={r} />)}</span>
                )}
                {task.brief_link && (
                  <a href={task.brief_link} target="_blank" rel="noopener noreferrer" data-testid={`row-brief-${task.id}`}
                    className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800 hover:bg-emerald-200">Brief ↗</a>
                )}
              </div>
            )}
          </div>
          <div className="shrink-0 opacity-0 group-hover:opacity-100">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="rounded p-1 text-emerald-700 hover:bg-emerald-100" data-testid={`row-menu-${task.id}`}><MoreVertical size={13} /></button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onEdit(task)}><Pencil size={12} /> Ubah</DropdownMenuItem>
                <DropdownMenuItem onClick={() => onMove(task)}><ArrowRightLeft size={12} /> Pindahkan</DropdownMenuItem>
                {arsipMode ? <DropdownMenuItem onClick={() => onUnarchive(task.id)}><ArchiveRestore size={12} /> Kembalikan</DropdownMenuItem>
                  : <DropdownMenuItem onClick={() => onArchive(task.id)}><Archive size={12} /> Arsipkan</DropdownMenuItem>}
                <DropdownMenuItem onClick={() => onDelete(task.id)} className="text-red-600 focus:text-red-700"><Trash2 size={12} /> Hapus</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </td>

      {urutan.map((k) => <Fragment key={k}>{sel[k]}</Fragment>)}
    </tr>
  );
}

function CellSelectSimple({ value, options, onChange, testId }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="w-full rounded px-2 py-1 text-left text-xs text-emerald-900 hover:bg-emerald-50" data-testid={testId}>
          {cur?.nama || "—"}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-40 p-1" align="start">
        {options.map((o) => (
          <button key={o.id} onClick={() => { onChange(o.id); setOpen(false); }}
            className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-emerald-50">
            <span className="flex-1">{o.nama}</span>
            {value === o.id && <Check size={12} className="text-emerald-700" />}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

function CellSelectWithAdd({ value, options, onChange, onAddInline, testId, placeholder }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [nama, setNama] = useState("");
  const cur = options.find((o) => o.id === value);
  const submit = async () => {
    if (!nama.trim()) return;
    await onAddInline(nama.trim());
    setNama(""); setAdding(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="w-full rounded px-2 py-1 text-left text-xs text-emerald-900 hover:bg-emerald-50" data-testid={testId}>
          {cur ? (
            <span className="inline-flex items-center gap-1">
              {cur.warna && <span className="h-2 w-2 rounded-full" style={{ background: cur.warna }} />}{cur.nama}
            </span>
          ) : <span className="text-emerald-800/40">{placeholder || "—"}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-52 p-1" align="start">
        <button onClick={() => { onChange(null); setOpen(false); }} className="flex w-full items-center rounded px-2 py-1 text-left text-xs italic text-emerald-700/70 hover:bg-emerald-50">Kosongkan</button>
        <div className="max-h-48 overflow-auto">
          {options.map((o) => (
            <button key={o.id} onClick={() => { onChange(o.id); setOpen(false); }}
              className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-emerald-50">
              {o.warna && <span className="h-2.5 w-2.5 rounded-full" style={{ background: o.warna }} />}
              <span className="flex-1">{o.nama}</span>
              {value === o.id && <Check size={12} className="text-emerald-700" />}
            </button>
          ))}
        </div>
        <div className="mt-1 border-t border-emerald-100 pt-1">
          {adding ? (
            <div className="flex gap-1 p-1">
              <Input autoFocus className="h-6 text-xs" value={nama} onChange={(e) => setNama(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()} placeholder="Nama baru..." />
              <button onClick={submit} className="rounded bg-emerald-700 px-1.5 text-white hover:bg-emerald-800"><Check size={11} /></button>
              <button onClick={() => setAdding(false)} className="rounded px-1.5 text-slate-500 hover:bg-slate-50"><X size={11} /></button>
            </div>
          ) : (
            <button onClick={() => setAdding(true)} className="flex w-full items-center gap-1 rounded px-2 py-1 text-left text-xs text-emerald-700 hover:bg-emerald-50">
              <Plus size={11} /> Buat baru
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const PRIO_CELL = { TINGGI: "bg-red-100 text-red-700", SEDANG: "bg-amber-100 text-amber-800", RENDAH: "bg-slate-100 text-slate-600" };
function PrioritasCell({ task, disabled, onSaveCell }) {
  const v = task.prioritas || "";
  return (
    <select value={v} disabled={disabled} onChange={(e) => onSaveCell(task.id, { prioritas: e.target.value })} data-testid={`row-prioritas-${task.id}`}
      aria-label="Prioritas" className={`w-full rounded-full border-0 px-2 py-1 text-[11px] font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-400 disabled:cursor-default ${PRIO_CELL[v] || "bg-transparent text-emerald-800/40"}`}>
      <option value="">—</option>
      <option value="TINGGI">Tinggi</option>
      <option value="SEDANG">Sedang</option>
      <option value="RENDAH">Rendah</option>
    </select>
  );
}

function LabelCell({ task, labels, labelMap, onSaveCell, onAddInline }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [nama, setNama] = useState("");
  const submit = async () => { if (!nama.trim()) return; await onAddInline(nama.trim()); setNama(""); setAdding(false); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="flex min-h-[28px] w-full flex-wrap items-center gap-1 rounded px-2 py-1 text-left hover:bg-emerald-50" data-testid={`row-label-${task.id}`}>
          {(task.label_ids || []).length === 0 ? <span className="text-xs text-emerald-800/40">+ Label</span>
            : (task.label_ids || []).map((id) => {
                const lb = labelMap[id]; if (!lb) return null;
                return <span key={id} className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-white" style={{ background: lb.warna }}>{lb.nama}</span>;
              })}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-1" align="start">
        <div className="max-h-48 space-y-0.5 overflow-auto">
          {labels.map((l) => {
            const active = (task.label_ids || []).includes(l.id);
            return (
              <button key={l.id}
                onClick={() => {
                  const cur = task.label_ids || [];
                  onSaveCell(task.id, { label_ids: active ? cur.filter((x) => x !== l.id) : [...cur, l.id] });
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-emerald-50">
                <span className="h-3 w-3 rounded" style={{ background: l.warna }} />
                <span className="flex-1">{l.nama}</span>
                {active && <Check size={12} className="text-emerald-700" />}
              </button>
            );
          })}
          {labels.length === 0 && <p className="px-2 py-1 text-[10px] italic text-emerald-800/50">Belum ada label.</p>}
        </div>
        <div className="mt-1 border-t border-emerald-100 pt-1">
          {adding ? (
            <div className="flex gap-1 p-1">
              <Input autoFocus className="h-6 text-xs" value={nama} onChange={(e) => setNama(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()} placeholder="Label baru..." />
              <button onClick={submit} className="rounded bg-emerald-700 px-1.5 text-white hover:bg-emerald-800"><Check size={11} /></button>
              <button onClick={() => setAdding(false)} className="rounded px-1.5 text-slate-500 hover:bg-slate-50"><X size={11} /></button>
            </div>
          ) : (
            <button onClick={() => setAdding(true)} className="flex w-full items-center gap-1 rounded px-2 py-1 text-left text-xs text-emerald-700 hover:bg-emerald-50">
              <Plus size={11} /> Buat label baru
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
