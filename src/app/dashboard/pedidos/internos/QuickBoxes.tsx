"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, Package, PackagePlus, Printer, Tag, Trash2, X } from "lucide-react";
import Swal from "@/lib/swal";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Thumb } from "../../inventario/LineEditor";
import { boxColor, boxUnits, distribution, type SrBox } from "./boxes";
import { boxPrintUrl } from "./box-print";
import { errText, newKey, type useRequestBoxes } from "./BoxesBoard";
import type { SrDetail, SrItem } from "./types";

const swal = { background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6" };
const ORANGE = "#ea580c";

/**
 * Cajas rápidas dentro de la «Lista de empaque» (pedido del usuario 29/11/2026): se eligen productos en la
 * misma lista, se toca «Crear caja» y la caja queda arriba como un cuadrito («Caja 1»), lista para imprimir
 * en carta o en el adhesivo de guía. Usa las mismas cajas de 20261348 (solo quien despacha, antes de enviar).
 * Cada producto elegido entra con TODO lo que le queda sin caja; para repartir uno en varias cajas está «📦 Cajas».
 */
export function useQuickBoxes(items: SrItem[], boxes: ReturnType<typeof useRequestBoxes>) {
  const list = useMemo(() => boxes.data?.boxes ?? [], [boxes.data]);
  const canEdit = Boolean(boxes.data?.can_edit);
  const dist = useMemo(() => distribution(items.map((i) => ({ id: i.id, toSend: i.qty_approved ?? i.qty_requested })), list), [items, list]);
  const [picking, setPickingState] = useState(false);
  const [sel, setSel] = useState<Set<string>>(() => new Set());
  // Si otra persona ya metió algo en caja mientras se elegía, sale solo de la selección.
  const selected = useMemo(() => new Set([...sel].filter((id) => (dist.unboxed.get(id) ?? 0) > 0)), [sel, dist]);
  const free = (id: string) => dist.unboxed.get(id) ?? 0;
  const units = [...selected].reduce((s, id) => s + free(id), 0);
  const pending = items.filter((i) => free(i.id) > 0);
  return {
    list, canEdit, dist, picking, selected, units, pending,
    free,
    setPicking: (on: boolean) => { setPickingState(on); if (!on) setSel(new Set()); },
    toggle: (id: string) => setSel((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else if (free(id) > 0) n.add(id); return n; }),
    selectAll: () => setSel(new Set(pending.map((i) => i.id))),
    clear: () => setSel(new Set()),
    reload: boxes.reload,
  };
}
export type QuickBoxes = ReturnType<typeof useQuickBoxes>;

/** Botón de elegir en cada fila (reemplaza el círculo de chulear mientras se arma una caja). */
export function QuickPickMark({ qb, itemId, name }: { qb: QuickBoxes; itemId: string; name: string }) {
  const on = qb.selected.has(itemId);
  const left = qb.free(itemId);
  return (
    <button type="button" disabled={left <= 0} onClick={(e) => { e.stopPropagation(); qb.toggle(itemId); }}
      aria-label={left <= 0 ? `${name} ya está en cajas` : on ? `Quitar ${name} de la caja` : `Poner ${name} en la caja`} aria-pressed={on}
      className="-m-1.5 grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-full p-1.5 disabled:cursor-default sm:h-12 sm:w-12">
      <span className="grid h-8 w-8 place-items-center rounded-lg border-2 transition sm:h-9 sm:w-9"
        style={left <= 0 ? { borderColor: "var(--t-card-border)", opacity: 0.5 } : on ? { background: ORANGE, borderColor: ORANGE, color: "#fff" } : { borderColor: ORANGE }}>
        {left <= 0 ? <Package size={16} /> : on ? <Check size={20} strokeWidth={3} /> : null}
      </span>
    </button>
  );
}

/** Los cuadritos de las cajas, arriba de la lista, y el botón para empezar a armar una. */
export function QuickBoxStrip({ request, items, thumbs, qb, onOpenBoxes }: {
  request: SrDetail["request"];
  items: SrItem[];
  thumbs: Record<string, string | null>;
  qb: QuickBoxes;
  /** Abre la vista «📦 Cajas» en esa caja (repartir, mover, cerrar con sello…). */
  onOpenBoxes: (boxId: string) => void;
}) {
  const [open, setOpen] = useState<SrBox | null>(null);
  if (!qb.list.length && !qb.canEdit) return null;
  const current = open ? qb.list.find((b) => b.id === open.id) ?? null : null;
  return (
    <div className="rounded-2xl border p-2" style={{ borderColor: qb.picking ? ORANGE : "var(--t-card-border)", background: "var(--t-card-bg)" }}>
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {qb.list.map((b) => (
          <button key={b.id} type="button" onClick={() => setOpen(b)} title={`Caja ${b.number}: ${b.items.length} ref. · ${boxUnits(b)} und.`}
            className="flex shrink-0 items-center gap-1.5 rounded-xl border py-1 pl-1 pr-2.5 text-left" style={{ borderColor: "var(--t-card-border)" }}>
            <span className="grid h-9 w-9 place-items-center rounded-lg text-white" style={{ background: boxColor(b) }}><Package size={18} /></span>
            <span className="leading-tight">
              <span className="block text-xs font-black">Caja {b.number}{b.status === "closed" ? " 🔒" : ""}</span>
              <span className="block text-[10px] font-semibold tabular-nums" style={{ color: "var(--t-muted)" }}>{b.items.length} ref. · {boxUnits(b)} und.</span>
            </span>
          </button>
        ))}
        {qb.canEdit && !qb.picking ? (
          <button type="button" onClick={() => qb.setPicking(true)} disabled={!qb.pending.length}
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border-2 border-dashed px-3 text-xs font-black disabled:opacity-40" style={{ borderColor: ORANGE, color: ORANGE }}>
            <PackagePlus size={16} /> {qb.list.length ? "Otra caja" : "Crear caja"}
          </button>
        ) : null}
        {qb.list.length > 1 && !qb.picking ? (
          <button type="button" onClick={() => window.open(boxPrintUrl(request.id, { que: "etiquetas", formato: "guia" }), "_blank", "noopener")}
            className="flex h-11 shrink-0 items-center gap-1 rounded-xl border px-3 text-xs font-bold" style={{ borderColor: "var(--t-card-border)" }} title="Un adhesivo por caja">
            <Tag size={14} /> Adhesivos de todas
          </button>
        ) : null}
      </div>
      {qb.picking ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 px-1 text-[11px]">
          <span className="font-bold" style={{ color: ORANGE }}>Toca los productos que van en la Caja {(qb.list.reduce((m, b) => Math.max(m, b.number), 0) || 0) + 1}.</span>
          <button type="button" onClick={() => (qb.selected.size === qb.pending.length ? qb.clear() : qb.selectAll())} className="rounded-full border px-2 py-0.5 font-bold" style={{ borderColor: "var(--t-card-border)" }}>
            {qb.selected.size === qb.pending.length ? "Ninguno" : `Todos los que faltan (${qb.pending.length})`}
          </button>
        </div>
      ) : !qb.list.length ? (
        <p className="mt-1 px-1 text-[11px]" style={{ color: "var(--t-muted)" }}>Elige productos de la lista y guárdalos en una caja para imprimir su adhesivo.</p>
      ) : null}
      {current ? <BoxSheet request={request} box={current} items={items} thumbs={thumbs} qb={qb} onClose={() => setOpen(null)} onOpenBoxes={(id) => { setOpen(null); onOpenBoxes(id); }} /> : null}
    </div>
  );
}

/** Barra de abajo mientras se arma una caja: cuántos van y «Crear caja». */
export function QuickBoxBar({ request, qb }: { request: SrDetail["request"]; qb: QuickBoxes }) {
  const [busy, setBusy] = useState(false);
  async function create() {
    if (busy || !qb.selected.size) return;
    setBusy(true);
    try {
      const payload = [...qb.selected].map((item_id) => ({ item_id, qty: qb.free(item_id) }));
      const { data, error } = await supabaseBrowser().rpc("erp_sr_box_put", { p_request: request.id, p_box: null, p_items: payload, p_new: {}, p_key: newKey() });
      if (error) { void Swal.fire({ ...swal, icon: "error", title: "No se pudo crear la caja", text: errText(error) }); return; }
      const res = data as { number?: number; refs?: number; units?: number };
      await qb.reload();
      qb.setPicking(false);
      const r = await Swal.fire({
        ...swal, icon: "success", title: `📦 Caja ${res.number} creada`, text: `${res.refs ?? payload.length} ref. · ${res.units ?? 0} und. ¿La imprimes?`,
        showDenyButton: true, showCancelButton: true, confirmButtonText: "🏷️ Adhesivo", denyButtonText: "🖨️ Carta", cancelButtonText: "Después", denyButtonColor: "#475569",
      });
      if (res.number && (r.isConfirmed || r.isDenied)) {
        window.open(boxPrintUrl(request.id, { que: r.isConfirmed ? "etiquetas" : "cajas", formato: r.isConfirmed ? "guia" : "carta", cajas: [res.number] }), "_blank", "noopener");
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="pointer-events-auto mx-1 flex items-center gap-2 rounded-2xl border p-2 shadow-xl backdrop-blur" style={{ borderColor: ORANGE, background: "color-mix(in oklab, var(--t-bg-base) 92%, transparent)" }}>
      <button type="button" onClick={() => qb.setPicking(false)} disabled={busy} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border" style={{ borderColor: "var(--t-card-border)" }} aria-label="Cancelar">
        <X size={18} />
      </button>
      <p className="min-w-0 flex-1 text-xs font-bold leading-tight">
        {qb.selected.size ? <><span className="tabular-nums">{qb.selected.size}</span> producto{qb.selected.size === 1 ? "" : "s"} · <span className="tabular-nums">{qb.units}</span> und.</> : "Toca los productos de la lista"}
      </p>
      <button type="button" onClick={() => void create()} disabled={busy || !qb.selected.size}
        className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-black text-white disabled:opacity-50" style={{ background: ORANGE }}>
        {busy ? <Loader2 size={16} className="animate-spin" /> : <PackagePlus size={16} />} Crear caja
      </button>
    </div>
  );
}

/** Botón redondo naranja (abajo): empezar o dejar de armar una caja. */
export function QuickBoxFab({ qb }: { qb: QuickBoxes }) {
  if (!qb.canEdit || qb.picking) return null;
  return (
    <button type="button" onClick={() => qb.setPicking(true)} disabled={!qb.pending.length} title="Crear una caja con productos de la lista" aria-label="Crear caja"
      className="pointer-events-auto grid h-11 w-11 shrink-0 place-items-center rounded-full text-white shadow-lg transition hover:-translate-y-0.5 disabled:opacity-40" style={{ background: ORANGE }}>
      <PackagePlus size={19} />
    </button>
  );
}

function BoxSheet({ request, box, items, thumbs, qb, onClose, onOpenBoxes }: {
  request: SrDetail["request"]; box: SrBox; items: SrItem[]; thumbs: Record<string, string | null>; qb: QuickBoxes; onClose: () => void; onOpenBoxes: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const byId = new Map(items.map((i) => [i.id, i]));
  const print = (formato: "carta" | "guia") => window.open(boxPrintUrl(request.id, { que: formato === "guia" ? "etiquetas" : "cajas", formato, cajas: [box.number] }), "_blank", "noopener");
  async function undo() {
    const r = await Swal.fire({ ...swal, icon: "question", title: `¿Deshacer la Caja ${box.number}?`, text: `Sus ${boxUnits(box)} und. vuelven a «sin caja». No se pierde nada del pedido.`, showCancelButton: true, confirmButtonText: "Deshacer", cancelButtonText: "Cancelar", confirmButtonColor: "#dc2626" });
    if (!r.isConfirmed) return;
    setBusy(true);
    try {
      const sb = supabaseBrowser();
      if (box.items.length) {
        const t = await sb.rpc("erp_sr_box_take", { p_box: box.id, p_items: null, p_key: newKey() });
        if (t.error) { void Swal.fire({ ...swal, icon: "error", title: "No se pudo", text: errText(t.error) }); return; }
      }
      const d = await sb.rpc("erp_sr_box_delete", { p_box: box.id });
      if (d.error) { void Swal.fire({ ...swal, icon: "error", title: "No se pudo borrar", text: errText(d.error) }); return; }
      await qb.reload();
      onClose();
    } finally {
      setBusy(false);
    }
  }
  return createPortal(
    <div className="fixed inset-0 z-130 flex items-end justify-center bg-black/50 p-2 sm:items-center" onClick={onClose}>
      <div className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border shadow-2xl" style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)" }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b p-3" style={{ borderColor: "var(--t-card-border)" }}>
          <span className="grid h-10 w-10 place-items-center rounded-xl text-white" style={{ background: boxColor(box) }}><Package size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-black">Caja {box.number}{box.name ? ` · ${box.name}` : ""}{box.status === "closed" ? " 🔒" : ""}</p>
            <p className="text-[11px]" style={{ color: "var(--t-muted)" }}>{box.items.length} ref. · {boxUnits(box)} und. · armó {box.created_by_name ?? "—"}</p>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full border" style={{ borderColor: "var(--t-card-border)" }} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
          {box.items.map((x) => {
            const it = byId.get(x.item_id);
            return (
              <li key={x.item_id} className="flex items-center gap-2 rounded-xl border p-1.5" style={{ borderColor: "var(--t-card-border)" }}>
                <Thumb src={it ? thumbs[it.product_id] ?? it.image_url : null} size={36} />
                <span className="min-w-0 flex-1 truncate text-xs font-bold">{it?.name ?? "Producto"}{it?.sku ? <span className="ml-1 font-mono font-normal" style={{ color: "var(--t-muted)" }}>{it.sku}</span> : null}</span>
                <span className="shrink-0 text-sm font-black tabular-nums">{x.qty}</span>
              </li>
            );
          })}
          {!box.items.length ? <li className="text-center text-xs" style={{ color: "var(--t-muted)" }}>Caja vacía.</li> : null}
        </ul>
        <div className="grid gap-2 border-t p-3" style={{ borderColor: "var(--t-card-border)" }}>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => print("guia")} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-black text-white" style={{ background: ORANGE }}><Tag size={16} /> Adhesivo</button>
            <button type="button" onClick={() => print("carta")} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border text-sm font-black" style={{ borderColor: "var(--t-card-border)" }}><Printer size={16} /> Carta</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onOpenBoxes(box.id)} className="flex-1 rounded-xl border px-3 py-2 text-xs font-bold" style={{ borderColor: "var(--t-card-border)" }}>Más opciones (repartir, sello, cerrar)</button>
            {qb.canEdit && box.status === "open" ? (
              <button type="button" onClick={() => void undo()} disabled={busy} className="inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold text-red-500 disabled:opacity-50" style={{ borderColor: "color-mix(in oklab, #ef4444 40%, transparent)" }}>
                {busy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />} Deshacer caja
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
