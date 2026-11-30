"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Check, ChevronDown, Lock, LockOpen, Minus, MoreHorizontal, Package, PackageOpen, PackagePlus, Pencil, Plus, Printer, ScanBarcode, Tag, Trash2, TriangleAlert, X } from "lucide-react";
import Swal from "@/lib/swal";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Thumb } from "../../inventario/LineEditor";
import { ProductName } from "@/components/ProductName";
import { boxColor, boxTitle, boxUnits, clampSelection, distribution, distributionText, type SrBox } from "./boxes";
import { boxPrintUrl } from "./box-print";
import { EditSheet, IconBtn, MoveSheet, PrintSheet, SaveSheet, SheetFrame, SmallBtn, errText, newKey, type useRequestBoxes } from "./BoxesBoard";
import { ScanToBox } from "./ScanToBox";
import type { SrDetail, SrItem } from "./types";

/**
 * Productos y cajas de un pedido interno en UN SOLO lugar (pedido del usuario 29/11/2026: «lista de empaque y
 * cajas en una sola pestaña»). Arriba, el panel de cajas (cuadritos de colores, imprimir, avisos, escanear a caja);
 * abajo, la lista de siempre. Con «Crear caja» la misma lista se vuelve selección (con cantidad por producto) y
 * cada cuadrito abre su caja con todo: contenido, mover, sacar, datos, cerrar, imprimir, «llegó esta caja».
 * Las reglas son las de 20261348: arma cajas quien despacha antes de enviar; quien recibe marca las que llegan.
 */

const swal = { background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6" };
export const BOX_ORANGE = "#ea580c";

type Sheet =
  | { kind: "box"; id: string }
  | { kind: "save" }
  | { kind: "edit"; id: string }
  | { kind: "move"; id: string; itemId: string }
  | { kind: "print"; boxIds: string[] };

export function useProductBoxes(request: SrDetail["request"] | null, items: SrItem[], boxes: ReturnType<typeof useRequestBoxes>) {
  const list = useMemo(() => boxes.data?.boxes ?? [], [boxes.data]);
  const canEdit = Boolean(boxes.data?.can_edit);
  const canReceive = Boolean(boxes.data?.can_receive);
  const dist = useMemo(() => distribution(items.map((i) => ({ id: i.id, toSend: i.qty_approved ?? i.qty_requested })), list), [items, list]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const [picking, setPickingState] = useState(false);
  const [sel, setSel] = useState<Record<string, number>>({});
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  // La selección se limpia sola: si otra persona ya empacó algo, no se pasa de lo que queda.
  const selection = useMemo(() => (canEdit ? clampSelection(sel, dist.unboxed) : {}), [sel, dist.unboxed, canEdit]);
  const free = (id: string) => dist.unboxed.get(id) ?? 0;
  const selCount = Object.keys(selection).length;
  const selUnits = Object.values(selection).reduce((s, q) => s + q, 0);
  const pending = items.filter((i) => free(i.id) > 0);

  async function call(fn: string, args: Record<string, unknown>, okText?: string) {
    // Botones bloqueados mientras guarda; si igual llega un doble toque, la llave evita repetirlo en la base.
    if (busy) return null;
    setBusy(true);
    try {
      const { data: res, error: e } = await supabaseBrowser().rpc(fn, args);
      if (e) { void Swal.fire({ ...swal, icon: "error", title: "No se pudo", text: errText(e) }); return null; }
      await boxes.reload();
      if (okText) void Swal.fire({ ...swal, toast: true, position: "top", timer: 1800, showConfirmButton: false, icon: "success", title: okText });
      return (res ?? {}) as Record<string, unknown>;
    } finally {
      setBusy(false);
    }
  }

  const setPicking = (on: boolean) => { setPickingState(on); if (!on) setSel({}); };

  async function saveTo(boxId: string | null, extra?: { name: string; color: string | null; notes: string; fragile: boolean }) {
    if (!request) return;
    const payload = Object.entries(selection).map(([item_id, qty]) => ({ item_id, qty }));
    if (!payload.length) return;
    const units = payload.reduce((s, x) => s + x.qty, 0);
    const res = await call("erp_sr_box_put", { p_request: request.id, p_box: boxId, p_items: payload, p_new: boxId ? null : extra ?? {}, p_key: newKey() });
    if (!res) return;
    setPicking(false);
    setSheet(null);
    const n = Number(res.number ?? 0);
    const r = await Swal.fire({
      ...swal, icon: "success", title: boxId ? `📦 Agregado a la Caja ${n}` : `📦 Caja ${n} creada`, text: `${payload.length} ref. · ${units} und. ¿La imprimes?`,
      showDenyButton: true, showCancelButton: true, confirmButtonText: "🏷️ Adhesivo", denyButtonText: "🖨️ Carta", cancelButtonText: "Después", denyButtonColor: "#475569",
    });
    if (n && (r.isConfirmed || r.isDenied)) printBox(n, r.isConfirmed ? "guia" : "carta");
  }

  function printBox(number: number, formato: "guia" | "carta") {
    if (!request) return;
    window.open(boxPrintUrl(request.id, { que: formato === "guia" ? "etiquetas" : "cajas", formato, cajas: [number] }), "_blank", "noopener");
  }

  async function takeOut(b: SrBox, itemId: string, have: number) {
    const it = itemById.get(itemId);
    let qty = have;
    if (have > 1) {
      const r = await Swal.fire({ ...swal, title: `Sacar de la ${boxTitle(b)}`, text: `${it?.name ?? "Producto"}: hay ${have}. ¿Cuántas sacas? Vuelven a «sin caja».`, input: "number", inputValue: String(have),
        inputAttributes: { min: "1", max: String(have), step: "1" }, showCancelButton: true, confirmButtonText: "Sacar", cancelButtonText: "Cancelar",
        inputValidator: (v) => (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= have ? null : `Entre 1 y ${have}`) });
      if (!r.isConfirmed) return;
      qty = Number(r.value);
    }
    await call("erp_sr_box_take", { p_box: b.id, p_items: [{ item_id: itemId, qty }], p_key: newKey() }, "Volvió a «sin caja»");
  }
  async function emptyBox(b: SrBox) {
    const r = await Swal.fire({ ...swal, icon: "question", title: `¿Vaciar la ${boxTitle(b)}?`, text: `Sus ${boxUnits(b)} und. vuelven a «sin caja». No se pierde nada del pedido.`, showCancelButton: true, confirmButtonText: "Vaciar", cancelButtonText: "Cancelar" });
    if (r.isConfirmed) await call("erp_sr_box_take", { p_box: b.id, p_items: null, p_key: newKey() }, "Caja vacía");
  }
  async function deleteBox(b: SrBox) {
    const r = await Swal.fire({ ...swal, icon: "warning", title: `¿Borrar la ${boxTitle(b)}?`, text: "Está vacía. Las demás cajas conservan su número.", showCancelButton: true, confirmButtonText: "Borrar", cancelButtonText: "Cancelar", confirmButtonColor: "#dc2626" });
    if (r.isConfirmed && (await call("erp_sr_box_delete", { p_box: b.id }, "Caja borrada"))) setSheet(null);
  }
  async function receiveBox(b: SrBox, on: boolean) {
    if (on) {
      const r = await Swal.fire({ ...swal, icon: "question", title: `¿Llegó la ${boxTitle(b)}?`, html: `<p style="font-size:13px">${b.items.length} ref. · ${boxUnits(b)} und.${b.seal ? ` · sello <b>${b.seal}</b>` : ""}.<br/>Revisa que esté cerrada y su contenido. Los productos que queden completos se chulean solos. El inventario entra al confirmar el recibido, como siempre.</p>`,
        showCancelButton: true, confirmButtonText: "Sí, llegó", cancelButtonText: "Cancelar", confirmButtonColor: "#16a34a" });
      if (!r.isConfirmed) return;
    }
    await call("erp_sr_box_receive", { p_box: b.id, p_on: on }, on ? `📥 ${boxTitle(b)} recibida` : "Desmarcada");
  }
  async function closeBox(b: SrBox, close: boolean) {
    if (!close) {
      const r = await Swal.fire({ ...swal, icon: "question", title: `¿Abrir otra vez la ${boxTitle(b)}?`, text: "Queda en el chat quién la abrió.", showCancelButton: true, confirmButtonText: "Abrir", cancelButtonText: "Cancelar" });
      if (!r.isConfirmed) return;
    }
    await call("erp_sr_box_close", { p_box: b.id, p_close: close }, close ? `🔒 ${boxTitle(b)} cerrada` : `🔓 ${boxTitle(b)} abierta`);
  }

  return {
    request, list, canEdit, canReceive, origin: boxes.data?.origin, error: boxes.error, ready: Boolean(boxes.data), dist, itemById,
    picking, setPicking, selection, selCount, selUnits, pending, free,
    toggle: (id: string) => setSel((cur) => { const n = { ...cur }; if (n[id]) delete n[id]; else if (free(id) > 0) n[id] = free(id); return n; }),
    setQty: (id: string, q: number) => setSel((cur) => ({ ...cur, [id]: Math.max(1, Math.min(free(id) || 1, Math.floor(q) || 1)) })),
    selectIds: (ids: string[]) => setSel(() => Object.fromEntries(ids.filter((id) => free(id) > 0).map((id) => [id, free(id)]))),
    clear: () => setSel({}),
    sheet, setSheet, busy, call, reload: boxes.reload,
    openBox: (id: string) => setSheet({ kind: "box", id }),
    saveTo, printBox, takeOut, emptyBox, deleteBox, receiveBox, closeBox,
  };
}
export type ProductBoxesCtl = ReturnType<typeof useProductBoxes>;

// ------------------------------------------------------------------ panel de cajas (arriba de la lista)

export function BoxesPanel({ ctl, shown }: { ctl: ProductBoxesCtl; shown: SrItem[] }) {
  const [scan, setScan] = useState(false);
  if (ctl.error) return <p className="rounded-2xl border p-3 text-xs" style={{ borderColor: "#f59e0b", color: "#d97706" }}>⚠️ {ctl.error}</p>;
  if (!ctl.ready || !ctl.request) return null;
  const { list, dist, canEdit, canReceive } = ctl;
  if (!list.length && !canEdit) return null;
  const t = dist.totals;
  const pct = t.unitsToSend ? Math.round((t.unitsBoxed / t.unitsToSend) * 100) : 0;
  const received = list.filter((b) => b.received_at).length;
  const nextNumber = (list.reduce((m, b) => Math.max(m, b.number), 0) || 0) + 1;
  const shownFree = shown.filter((i) => ctl.free(i.id) > 0);
  const allShown = shownFree.length > 0 && shownFree.every((i) => ctl.selection[i.id]);

  return (
    <section className="overflow-hidden rounded-2xl border" style={{ borderColor: ctl.picking ? BOX_ORANGE : "var(--t-card-border)", background: "var(--t-card-bg)" }}>
      {/* Resumen */}
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <Package size={17} style={{ color: BOX_ORANGE }} />
        <p className="min-w-0 flex-1 truncate text-[13px] font-black">
          {list.length ? <>{list.length} caja{list.length === 1 ? "" : "s"} <span className="font-bold" style={{ color: "var(--t-muted)" }}>· <span className="tabular-nums">{t.unitsBoxed}</span>/{t.unitsToSend} und.</span></> : "Cajas"}
        </p>
        {list.length || t.unitsToSend ? (
          <button type="button" onClick={() => ctl.setSheet({ kind: "print", boxIds: [] })} className="inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold" style={{ borderColor: "var(--t-card-border)" }}>
            <Printer size={13} /> Imprimir
          </button>
        ) : null}
      </div>
      {list.length ? (
        <div className="mx-3 mt-2 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--t-card-border)" }}>
          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${BOX_ORANGE}, #22c55e)` }} />
        </div>
      ) : null}

      {/* Cuadritos de las cajas */}
      <div className="flex gap-2 overflow-x-auto px-3 py-2.5 [scrollbar-width:none]">
        {list.map((b) => (
          <button key={b.id} type="button" onClick={() => ctl.openBox(b.id)} title={`${boxTitle(b)}: ${b.items.length} ref. · ${boxUnits(b)} und.`}
            className="relative flex w-[86px] shrink-0 flex-col items-center gap-1 rounded-2xl border px-1.5 pb-1.5 pt-2 text-center transition active:scale-95"
            style={{ borderColor: `color-mix(in oklab, ${boxColor(b)} 50%, var(--t-card-border))`, background: `color-mix(in oklab, ${boxColor(b)} 8%, transparent)` }}>
            <span className="grid h-10 w-10 place-items-center rounded-xl text-white shadow" style={{ background: boxColor(b) }}>
              <span className="leading-none"><Package size={15} className="mx-auto" /><span className="block text-[11px] font-black">{b.number}</span></span>
            </span>
            <span className="w-full truncate text-[11px] font-black">{b.name ?? `Caja ${b.number}`}</span>
            <span className="text-[10px] font-semibold tabular-nums" style={{ color: "var(--t-muted)" }}>{boxUnits(b)} und.</span>
            <span className="absolute right-1 top-1 flex gap-0.5 text-[10px]">
              {b.received_at ? <span title="Llegó">📥</span> : null}
              {b.status === "closed" ? <Lock size={11} /> : null}
              {b.fragile ? <span title="Frágil">⚠️</span> : null}
            </span>
          </button>
        ))}
        {canEdit && !ctl.picking ? (
          <button type="button" onClick={() => ctl.setPicking(true)} disabled={!ctl.pending.length}
            className="flex w-[86px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed p-1.5 text-[11px] font-black disabled:opacity-40"
            style={{ borderColor: BOX_ORANGE, color: BOX_ORANGE }}>
            <PackagePlus size={22} />
            {list.length ? "Otra caja" : "Crear caja"}
          </button>
        ) : null}
      </div>

      {/* Avisos */}
      <div className="space-y-1.5 px-3 pb-2.5 empty:hidden">
        {ctl.picking ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl px-2.5 py-2 text-[11px]" style={{ background: "color-mix(in oklab, #ea580c 10%, transparent)" }}>
            <span className="min-w-0 flex-1 font-bold" style={{ color: BOX_ORANGE }}>Toca los productos de la lista que van en la Caja {nextNumber}. Puedes cambiar cuántas van.</span>
            {shownFree.length ? (
              <button type="button" onClick={() => (allShown ? ctl.clear() : ctl.selectIds(shownFree.map((i) => i.id)))} className="rounded-full border px-2.5 py-1 font-bold" style={{ borderColor: BOX_ORANGE, color: BOX_ORANGE }}>
                {allShown ? "Ninguno" : `Todos (${shownFree.length})`}
              </button>
            ) : null}
          </div>
        ) : !list.length ? (
          <p className="text-[11px]" style={{ color: "var(--t-muted)" }}>Toca «Crear caja», elige los productos de la lista y guárdalos juntos para imprimir su adhesivo.</p>
        ) : (
          <p className="text-[11px]" style={{ color: "var(--t-muted)" }}>
            {t.unitsUnboxed === 0 ? `✅ Todo está en cajas.${t.open ? ` Faltan por cerrar ${t.open}.` : " Todas cerradas."}` : `Sin caja: ${t.refsUnboxed} ref. · ${t.unitsUnboxed} und.`} Toca una caja para ver su contenido.
          </p>
        )}
        {dist.over.length ? (
          <p className="flex items-start gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold" style={{ background: "color-mix(in oklab, #f59e0b 14%, transparent)", color: "#d97706" }}>
            <TriangleAlert size={14} className="mt-px shrink-0" />
            <span>Hay más en cajas que lo que se envía: {dist.over.map((o) => `${ctl.itemById.get(o.id)?.name ?? "Producto"} (${o.boxed} en cajas, se envían ${o.toSend})`).join(" · ")}. Saca lo que sobra o sube «Enviar».</span>
          </p>
        ) : null}
        {list.length && (received || canReceive) ? (
          <p className="text-[12px] font-bold" style={{ color: "#16a34a" }}>📥 Llegaron {received} de {list.length} cajas{canReceive ? " · toca cada caja y marca «Llegó»" : ""}</p>
        ) : null}
        {list.length && !canEdit && !canReceive ? <p className="text-[11px] font-semibold" style={{ color: "var(--t-muted)" }}>👀 Las cajas las arma quien despacha{ctl.origin === "transfer" ? " mientras el traslado va en camino" : ", antes de enviar"}.</p> : null}
        {canEdit && ctl.pending.length && !ctl.picking ? (
          scan ? (
            <div className="pt-1">
              <ScanToBox requestId={ctl.request.id} items={[...ctl.itemById.values()]} boxes={list} unboxed={dist.unboxed} reload={ctl.reload} />
              <button type="button" onClick={() => setScan(false)} className="mt-1 w-full text-center text-[11px] font-bold" style={{ color: "var(--t-muted)" }}>Ocultar escáner</button>
            </div>
          ) : (
            <button type="button" onClick={() => setScan(true)} className="inline-flex items-center gap-1.5 text-[11px] font-bold" style={{ color: "var(--t-accent)" }}>
              <ScanBarcode size={14} /> Empacar escaneando (lector o cámara)
            </button>
          )
        ) : null}
      </div>
      <BoxesSheets ctl={ctl} />
    </section>
  );
}

// ------------------------------------------------------------------ en cada fila de la lista

/** Casilla naranja (reemplaza el círculo de chulear mientras se arma una caja). */
export function PickMark({ ctl, itemId, name }: { ctl: ProductBoxesCtl; itemId: string; name: string }) {
  const on = Boolean(ctl.selection[itemId]);
  const left = ctl.free(itemId);
  return (
    <button type="button" disabled={left <= 0} onClick={(e) => { e.stopPropagation(); ctl.toggle(itemId); }}
      aria-label={left <= 0 ? `${name} ya está en cajas` : on ? `Quitar ${name} de la caja` : `Poner ${name} en la caja`} aria-pressed={on}
      className="-m-1.5 grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-full p-1.5 disabled:cursor-default sm:h-12 sm:w-12">
      <span className="grid h-8 w-8 place-items-center rounded-lg border-2 transition sm:h-9 sm:w-9"
        style={left <= 0 ? { borderColor: "var(--t-card-border)", opacity: 0.5 } : on ? { background: BOX_ORANGE, borderColor: BOX_ORANGE, color: "#fff" } : { borderColor: BOX_ORANGE }}>
        {left <= 0 ? <Package size={16} /> : on ? <Check size={20} strokeWidth={3} /> : null}
      </span>
    </button>
  );
}

/** Cuántas van a la caja (solo en el producto elegido). Por defecto, todo lo que le queda sin caja. */
export function PickQty({ ctl, itemId, name }: { ctl: ProductBoxesCtl; itemId: string; name: string }) {
  const q = ctl.selection[itemId];
  if (!q) return null;
  const left = ctl.free(itemId);
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <span className="hidden text-[10px] font-bold uppercase sm:inline" style={{ color: BOX_ORANGE }}>A la caja</span>
      <IconBtn label="Una menos" onClick={() => ctl.setQty(itemId, q - 1)} disabled={q <= 1}><Minus size={13} /></IconBtn>
      <input value={q} inputMode="numeric" aria-label={`Cuántas de ${name} van a la caja`} onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => ctl.setQty(itemId, Number(e.target.value.replace(/\D/g, "")) || 1)}
        className="h-8 w-11 rounded-lg border text-center text-sm font-black outline-none" style={{ borderColor: BOX_ORANGE, background: "var(--t-card-bg)", color: "var(--t-text)" }} />
      <IconBtn label="Una más" onClick={() => ctl.setQty(itemId, q + 1)} disabled={q >= left}><Plus size={13} /></IconBtn>
      <span className="text-[10px] font-semibold" style={{ color: "var(--t-muted)" }}>de {left}</span>
    </span>
  );
}

/** «📦 C1·15 · 5 sin caja» debajo del nombre: en qué caja va cada unidad. */
export function BoxChips({ ctl, itemId }: { ctl: ProductBoxesCtl; itemId: string }) {
  const parts = ctl.dist.perItem.get(itemId) ?? [];
  if (!parts.length) return null;
  const left = ctl.dist.unboxed.get(itemId) ?? 0;
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-1">
      {parts.map((p) => (
        <button key={p.box.id} type="button" onClick={(e) => { e.stopPropagation(); ctl.openBox(p.box.id); }}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-px text-[10px] font-black text-white" style={{ background: boxColor(p.box) }} title={`Abrir ${boxTitle(p.box)}`}>
          <Package size={10} /> C{p.box.number} · {p.qty}
        </button>
      ))}
      {left > 0 ? <span className="text-[10px] font-bold" style={{ color: "var(--t-muted)" }}>{left} sin caja</span> : null}
    </span>
  );
}

// ------------------------------------------------------------------ abajo: armar caja

/** Barra de abajo mientras se arma una caja. «Crear caja» directo; «⋯» para elegir otra caja, nombre, color o frágil. */
export function PickBar({ ctl }: { ctl: ProductBoxesCtl }) {
  const openBoxes = ctl.list.filter((b) => b.status === "open");
  return (
    <div className="pointer-events-auto mx-1 flex items-center gap-2 rounded-2xl border p-2 shadow-[0_14px_34px_-12px_rgba(0,0,0,.6)] backdrop-blur"
      style={{ borderColor: BOX_ORANGE, background: "color-mix(in oklab, var(--t-bg-base) 94%, transparent)" }}>
      <button type="button" onClick={() => ctl.setPicking(false)} disabled={ctl.busy} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border" style={{ borderColor: "var(--t-card-border)" }} aria-label="Cancelar">
        <X size={18} />
      </button>
      <p className="min-w-0 flex-1 text-xs font-black leading-tight">
        {ctl.selCount ? <>{ctl.selCount} producto{ctl.selCount === 1 ? "" : "s"}<span className="block text-[11px] font-bold" style={{ color: "var(--t-muted)" }}>{ctl.selUnits} und.</span></> : <span style={{ color: "var(--t-muted)" }}>Toca productos de la lista</span>}
      </p>
      <button type="button" onClick={() => ctl.setSheet({ kind: "save" })} disabled={ctl.busy || !ctl.selCount} title={openBoxes.length ? "Agregar a una caja que ya existe, o ponerle nombre, color y frágil" : "Nombre, color, observaciones y frágil"}
        aria-label="Más opciones de la caja" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border disabled:opacity-40" style={{ borderColor: BOX_ORANGE, color: BOX_ORANGE }}>
        <MoreHorizontal size={18} />
      </button>
      <button type="button" onClick={() => void ctl.saveTo(null)} disabled={ctl.busy || !ctl.selCount}
        className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-4 text-sm font-black text-white disabled:opacity-50" style={{ background: BOX_ORANGE }}>
        <PackagePlus size={16} /> Crear caja
      </button>
    </div>
  );
}

/** Botón redondo naranja (abajo, junto a las flechas): empezar a armar una caja. */
export function PickFab({ ctl }: { ctl: ProductBoxesCtl }) {
  if (!ctl.canEdit || ctl.picking || !ctl.ready) return null;
  return (
    <button type="button" onClick={() => ctl.setPicking(true)} disabled={!ctl.pending.length} title="Crear una caja con productos de la lista" aria-label="Crear caja"
      className="pointer-events-auto grid h-11 w-11 shrink-0 place-items-center rounded-full text-white shadow-lg transition hover:-translate-y-0.5 disabled:opacity-40" style={{ background: BOX_ORANGE }}>
      <PackagePlus size={19} />
    </button>
  );
}

// ------------------------------------------------------------------ hojas

function BoxesSheets({ ctl }: { ctl: ProductBoxesCtl }) {
  const s = ctl.sheet;
  if (!s || !ctl.request) return null;
  const close = () => ctl.setSheet(null);
  const back = (id: string) => ctl.setSheet({ kind: "box", id });
  if (s.kind === "box") {
    const b = ctl.list.find((x) => x.id === s.id);
    return b ? <BoxSheet ctl={ctl} box={b} onClose={close} /> : null;
  }
  if (s.kind === "save") {
    return <SaveSheet boxes={ctl.list} selection={ctl.selection} itemById={ctl.itemById} busy={ctl.busy} onClose={close} onSave={(boxId, extra) => void ctl.saveTo(boxId, extra)} />;
  }
  if (s.kind === "edit") {
    const b = ctl.list.find((x) => x.id === s.id);
    return b ? (
      <EditSheet box={b} busy={ctl.busy} onClose={() => back(b.id)}
        onSave={async (patch) => { if (await ctl.call("erp_sr_box_update", { p_box: b.id, p_patch: patch }, "Caja actualizada")) back(b.id); }} />
    ) : null;
  }
  if (s.kind === "move") {
    const b = ctl.list.find((x) => x.id === s.id);
    if (!b) return null;
    const have = b.items.find((x) => x.item_id === s.itemId)?.qty ?? 0;
    return (
      <MoveSheet from={b} item={ctl.itemById.get(s.itemId) ?? null} have={have} boxes={ctl.list.filter((x) => x.id !== b.id && x.status === "open")} busy={ctl.busy} onClose={() => back(b.id)}
        onMove={async (to, qty) => { if (await ctl.call("erp_sr_box_move", { p_from: b.id, p_to: to, p_items: [{ item_id: s.itemId, qty }], p_key: newKey() }, "Movido")) back(b.id); }} />
    );
  }
  return <PrintSheet request={ctl.request} boxes={ctl.list} preset={s.boxIds} hasUnboxed={ctl.dist.totals.unitsUnboxed > 0} onClose={close} />;
}

/** Una caja con todo lo que se le puede hacer (lo que antes estaba en la pestaña «Cajas»). */
function BoxSheet({ ctl, box: b, onClose }: { ctl: ProductBoxesCtl; box: SrBox; onClose: () => void }) {
  const [more, setMore] = useState(false);
  const router = useRouter();
  const color = boxColor(b);
  const { canEdit, canReceive, busy } = ctl;
  return (
    <SheetFrame title={`📦 ${boxTitle(b)}`} onClose={onClose}
      footer={
        <div className="grid gap-2">
          {canReceive ? (b.received_at
            ? <button type="button" onClick={() => void ctl.receiveBox(b, false)} disabled={busy} className="h-11 rounded-xl border text-sm font-bold disabled:opacity-50" style={{ borderColor: "var(--t-card-border)" }}>↩️ Desmarcar «llegó»</button>
            : <button type="button" onClick={() => void ctl.receiveBox(b, true)} disabled={busy} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl text-base font-black text-white disabled:opacity-50" style={{ background: "#16a34a" }}><Check size={18} /> Llegó esta caja</button>) : null}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => ctl.printBox(b.number, "guia")} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-black text-white" style={{ background: BOX_ORANGE }}><Tag size={16} /> Adhesivo</button>
            <button type="button" onClick={() => ctl.printBox(b.number, "carta")} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border text-sm font-black" style={{ borderColor: "var(--t-card-border)" }}><Printer size={16} /> Carta</button>
          </div>
        </div>
      }>
      {/* Encabezado de la caja */}
      <div className="flex items-center gap-3">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-white shadow" style={{ background: color }}>
          <span className="leading-none"><Package size={20} className="mx-auto" /><span className="block text-sm font-black">{b.number}</span></span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap gap-1">
            {b.status === "closed" ? <span className="inline-flex items-center gap-0.5 rounded-full px-2 py-px text-[10px] font-bold" style={{ background: "color-mix(in oklab, #22c55e 18%, transparent)", color: "#16a34a" }}><Lock size={10} /> Cerrada</span>
              : <span className="rounded-full px-2 py-px text-[10px] font-bold" style={{ background: "color-mix(in oklab, #f59e0b 18%, transparent)", color: "#d97706" }}>Abierta</span>}
            {b.fragile ? <span className="rounded-full px-2 py-px text-[10px] font-bold" style={{ background: "color-mix(in oklab, #ef4444 16%, transparent)", color: "#dc2626" }}>⚠️ Frágil</span> : null}
            {b.received_at ? <span className="rounded-full px-2 py-px text-[10px] font-bold text-white" style={{ background: "#16a34a" }}>📥 Llegó · {b.received_by_name ?? ""}</span> : null}
          </div>
          <p className="mt-1 text-[12px]" style={{ color: "var(--t-muted)" }}>
            {b.items.length} ref. · <b style={{ color: "var(--t-text)" }}>{boxUnits(b)} und.</b>{b.seal ? ` · sello ${b.seal}` : ""}{b.weight_kg != null ? ` · ${String(b.weight_kg).replace(".", ",")} kg` : ""}
          </p>
          <p className="text-[11px]" style={{ color: "var(--t-muted)" }}>{b.status === "closed" ? `Cerró ${b.closed_by_name ?? "—"}` : `Armó ${b.created_by_name ?? "—"}`}{b.dims ? ` · 📐 ${b.dims}` : ""}</p>
        </div>
      </div>
      {b.notes ? <p className="mt-2 rounded-xl px-3 py-2 text-xs" style={{ background: "var(--t-card-bg)" }}>📝 {b.notes}</p> : null}

      {/* Contenido */}
      <p className="mt-3 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>Contenido</p>
      <div className="mt-1 space-y-1.5">
        {!b.items.length ? <p className="py-3 text-center text-xs" style={{ color: "var(--t-muted)" }}>Caja vacía.</p> : null}
        {b.items.map((x) => {
          const it = ctl.itemById.get(x.item_id);
          if (!it) return null;
          return (
            <div key={x.item_id} className="flex items-center gap-2 rounded-xl border p-1.5" style={{ borderColor: "var(--t-card-border)" }}>
              <Thumb src={it.image_url} size={38} />
              <span className="min-w-0 flex-1">
                <ProductName name={it.name} className="text-[12px] font-bold leading-snug" expandable={false} />
                <span className="block truncate text-[10px]" style={{ color: "var(--t-muted)" }}>{it.sku ?? "Sin código"} · {distributionText(ctl.dist.perItem.get(it.id) ?? [], ctl.dist.unboxed.get(it.id) ?? 0)}</span>
              </span>
              <span className="text-base font-black tabular-nums">{x.qty}</span>
              {canEdit && b.status === "open" ? (
                <span className="flex shrink-0 gap-1">
                  <IconBtn label="Mover a otra caja" onClick={() => ctl.setSheet({ kind: "move", id: b.id, itemId: x.item_id })} disabled={busy}><ArrowRightLeft size={14} /></IconBtn>
                  <IconBtn label="Sacar (vuelve a «sin caja»)" onClick={() => void ctl.takeOut(b, x.item_id, x.qty)} disabled={busy}><Minus size={14} /></IconBtn>
                </span>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Acciones de quien arma */}
      {canEdit ? (
        <div className="mt-3">
          <div className="flex flex-wrap gap-1.5">
            {b.status === "open"
              ? <SmallBtn onClick={() => void ctl.closeBox(b, true)} disabled={busy || !b.items.length}><Lock size={13} /> Cerrar caja</SmallBtn>
              : <SmallBtn onClick={() => void ctl.closeBox(b, false)} disabled={busy}><LockOpen size={13} /> Volver a abrir</SmallBtn>}
            <SmallBtn onClick={() => ctl.setSheet({ kind: "edit", id: b.id })} disabled={busy}><Pencil size={13} /> Nombre, color y datos</SmallBtn>
            <button type="button" onClick={() => setMore((v) => !v)} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-bold" style={{ borderColor: "var(--t-card-border)" }}>
              Más <ChevronDown size={12} style={{ transform: more ? "rotate(180deg)" : undefined }} />
            </button>
          </div>
          {more ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <SmallBtn onClick={() => ctl.setSheet({ kind: "print", boxIds: [b.id] })}><Printer size={13} /> Otros formatos</SmallBtn>
              {b.items.length && ctl.request ? <SmallBtn onClick={() => router.push(`/dashboard/etiquetas?pedido=${ctl.request!.id}&caja=${b.number}`)}><Tag size={13} /> Etiquetas de sus productos</SmallBtn> : null}
              {b.status === "open" && b.items.length ? <SmallBtn onClick={() => void ctl.emptyBox(b)} disabled={busy}><PackageOpen size={13} /> Vaciar</SmallBtn> : null}
              {!b.items.length ? <SmallBtn danger onClick={() => void ctl.deleteBox(b)} disabled={busy}><Trash2 size={13} /> Borrar</SmallBtn> : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-1.5">
          <SmallBtn onClick={() => ctl.setSheet({ kind: "print", boxIds: [b.id] })}><Printer size={13} /> Otros formatos</SmallBtn>
          {b.items.length && ctl.request ? <SmallBtn onClick={() => router.push(`/dashboard/etiquetas?pedido=${ctl.request!.id}&caja=${b.number}`)}><Tag size={13} /> Etiquetas de sus productos</SmallBtn> : null}
        </div>
      )}
    </SheetFrame>
  );
}
