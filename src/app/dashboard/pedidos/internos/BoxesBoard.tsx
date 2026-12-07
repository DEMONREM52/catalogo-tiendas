"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, Printer, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { STOCK_REQUESTS_CHANGED_EVENT, srError, type SrDetail, type SrItem } from "./types";
import { BOX_COLORS, boxColor, boxTitle, boxUnits, type SrBox, type SrBoxes } from "./boxes";
import { Thumb } from "../../inventario/LineEditor";

/** Naranja de las cajas (el mismo de ProductBoxes; aquí no se importa de allá para no dar la vuelta). */
const BOX_NEW = "#ea580c";

const MISSING = "Para usar cajas, ejecuta en Supabase la migración 20261348_cajas_pedidos.sql.";
/** Llave para no repetir un cambio (doble toque o reintento). randomUUID no existe fuera de https: se arma una v4. */
export function newKey(): string {
  const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (typeof c.randomUUID === "function") return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export const errText = (e: { message?: string } | null | undefined) => (e && /Could not find the function|schema cache|does not exist/i.test(e.message ?? "") ? MISSING : srError(e));

/** Cajas del pedido, en vivo (el aviso único del panel avisa cuando alguien cambia algo). */
export function useRequestBoxes(requestId: string | null) {
  const [state, setState] = useState<{ id: string; data: SrBoxes | null; error: string | null } | null>(null);
  const load = useCallback(async () => {
    if (!requestId) return;
    const { data, error } = await supabaseBrowser().rpc("erp_sr_boxes", { p_request: requestId });
    setState({ id: requestId, data: error ? null : (data as SrBoxes), error: error ? errText(error) : null });
  }, [requestId]);
  useEffect(() => {
    if (!requestId) return;
    const t = window.setTimeout(() => void load(), 0);
    const onChange = (e: Event) => {
      const id = (e as CustomEvent<string | null>).detail;
      if (!id || id === requestId) void load();
    };
    window.addEventListener(STOCK_REQUESTS_CHANGED_EVENT, onChange);
    return () => { window.clearTimeout(t); window.removeEventListener(STOCK_REQUESTS_CHANGED_EVENT, onChange); };
  }, [requestId, load]);
  const mine = state && state.id === requestId ? state : null;
  return { data: mine?.data ?? null, error: mine?.error ?? null, reload: load };
}

// ------------------------------------------------------------------ piezas

export function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={(e) => { e.stopPropagation(); onClick(); }}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border disabled:opacity-40" style={{ borderColor: "var(--t-card-border)", background: "var(--t-card-bg)" }}>
      {children}
    </button>
  );
}
export function SmallBtn({ onClick, disabled, danger, children }: { onClick: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-40"
      style={danger ? { borderColor: "color-mix(in oklab, #ef4444 45%, transparent)", color: "#ef4444" } : { borderColor: "var(--t-card-border)", background: "var(--t-bg-base)" }}>
      {children}
    </button>
  );
}

const subscribeNoop = () => () => {};
/** Hoja inferior en el celular, ventana centrada en el computador. */
export function SheetFrame({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-140 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Cerrar" className="absolute inset-0 cursor-default bg-black/55 backdrop-blur-[2px]" onClick={onClose} />
      <section className="relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[26px] border shadow-2xl sm:max-w-lg sm:rounded-[26px]"
        style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)", color: "var(--t-text)" }}>
        <header className="flex items-center justify-between gap-3 border-b px-4 py-3" style={{ borderColor: "var(--t-card-border)" }}>
          <h3 className="text-base font-black">{title}</h3>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full border" style={{ borderColor: "var(--t-card-border)" }} aria-label="Cerrar"><X size={16} /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>
        {footer ? <footer className="border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" style={{ borderColor: "var(--t-card-border)" }}>{footer}</footer> : null}
      </section>
    </div>,
    document.body,
  );
}

const fieldCls = "w-full rounded-xl border px-3 py-2 text-sm outline-none";
const fieldStyle = { borderColor: "var(--t-card-border)", background: "var(--t-card-bg)", color: "var(--t-text)" } as const;

function ColorPick({ value, onChange, auto }: { value: string | null; onChange: (c: string | null) => void; auto: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" onClick={() => onChange(null)} className="h-8 rounded-full border px-2.5 text-[11px] font-bold" style={value === null ? { borderColor: "var(--t-accent)", boxShadow: "0 0 0 2px var(--t-accent)" } : { borderColor: "var(--t-card-border)" }}>
        <span className="mr-1 inline-block h-3 w-3 rounded-full align-middle" style={{ background: auto }} />Automático
      </button>
      {BOX_COLORS.map((c) => (
        <button key={c} type="button" onClick={() => onChange(c)} aria-label={`Color ${c}`} className="h-8 w-8 rounded-full border-2" style={{ background: c, borderColor: value === c ? "var(--t-text)" : "transparent", boxShadow: value === c ? "0 0 0 2px var(--t-bg-base) inset" : undefined }} />
      ))}
      <input type="color" value={value ?? auto} onChange={(e) => onChange(e.target.value)} aria-label="Otro color" className="h-8 w-10 cursor-pointer rounded-lg border bg-transparent" style={{ borderColor: "var(--t-card-border)" }} />
    </div>
  );
}

/**
 * «Guardar en caja» (05/12/2026). Llega con lo chuleado (o lo elegido en la lista) y todo lo que le queda sin caja:
 * se cambia la cantidad de cada uno aquí mismo, y UN toque lo guarda en la caja nueva (abajo) o en una abierta.
 * Nombre, color y frágil son opcionales y van plegados.
 */
export function SaveSheet({ boxes, selection, itemById, busy, free, target, onQty, onRemove, onPickMore, onClose, onSave }: {
  boxes: SrBox[]; selection: Record<string, number>; itemById: Map<string, SrItem>; busy: boolean;
  free: (id: string) => number; target: string | null;
  onQty: (id: string, qty: number) => void; onRemove: (id: string) => void; onPickMore: () => void; onClose: () => void;
  onSave: (boxId: string | null, extra?: { name: string; color: string | null; notes: string; fragile: boolean }) => void;
}) {
  const open = boxes.filter((b) => b.status === "open");
  const nextNumber = (boxes.reduce((m, b) => Math.max(m, b.number), 0) || 0) + 1;
  const [more, setMore] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [fragile, setFragile] = useState(false);
  const entries = Object.entries(selection);
  const units = entries.reduce((s, [, q]) => s + q, 0);
  const auto = boxColor({ number: nextNumber, color: null });
  const tgt = target ? open.find((b) => b.id === target) ?? null : null;
  const others = open.filter((b) => b.id !== tgt?.id);
  const none = busy || !entries.length;
  return (
    <SheetFrame title="📦 Guardar en caja" onClose={onClose}
      footer={
        <div className="grid gap-2">
          {tgt ? (
            <button type="button" disabled={none} onClick={() => onSave(tgt.id)}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-base font-black text-white disabled:opacity-60" style={{ background: boxColor(tgt) }}>
              {busy ? "Guardando…" : `Agregar a la ${boxTitle(tgt)} · ${units} und.`}
            </button>
          ) : null}
          <button type="button" disabled={none} onClick={() => onSave(null, { name, color, notes, fragile })}
            className={`flex w-full items-center justify-center gap-2 rounded-2xl font-black disabled:opacity-60 ${tgt ? "h-11 border text-sm" : "h-12 text-base text-white"}`}
            style={tgt ? { borderColor: "var(--t-card-border)" } : { background: `linear-gradient(135deg, ${BOX_NEW}, color-mix(in oklab, ${BOX_NEW} 72%, #000))` }}>
            <Plus size={18} /> {busy && !tgt ? "Guardando…" : `Caja nueva (Caja ${nextNumber}) · ${units} und.`}
          </button>
        </div>
      }>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>Van {entries.length} producto{entries.length === 1 ? "" : "s"} · {units} und.</p>
        <button type="button" onClick={onPickMore} className="shrink-0 text-[12px] font-bold" style={{ color: "var(--t-accent)" }}>+ Elegir otros en la lista</button>
      </div>
      <ul className="mt-1.5 space-y-1.5">
        {entries.map(([id, q]) => {
          const it = itemById.get(id);
          const max = free(id);
          return (
            <li key={id} className="flex items-center gap-2 rounded-xl border p-1.5" style={{ borderColor: "var(--t-card-border)" }}>
              <Thumb src={it?.image_url ?? null} size={38} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 block text-[12px] font-bold leading-snug">{it?.name ?? "Producto"}</span>
                <span className="block text-[10px] font-semibold" style={{ color: "var(--t-muted)" }}>{q === max ? `Todas (${max})` : `${q} de ${max} sin caja`}</span>
              </span>
              <IconBtn label="Una menos" onClick={() => onQty(id, q - 1)} disabled={q <= 1}><Minus size={13} /></IconBtn>
              <input value={q} inputMode="numeric" aria-label={`Cuántas de ${it?.name ?? "este producto"} van a la caja`} onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => onQty(id, Number(e.target.value.replace(/\D/g, "")) || 1)}
                className="h-8 w-12 shrink-0 rounded-lg border text-center text-sm font-black outline-none" style={{ borderColor: BOX_NEW, background: "var(--t-card-bg)", color: "var(--t-text)" }} />
              <IconBtn label="Una más" onClick={() => onQty(id, q + 1)} disabled={q >= max}><Plus size={13} /></IconBtn>
              <IconBtn label={`Quitar ${it?.name ?? "producto"} (no va en esta caja)`} onClick={() => onRemove(id)}><X size={13} /></IconBtn>
            </li>
          );
        })}
        {!entries.length ? <li className="py-4 text-center text-xs" style={{ color: "var(--t-muted)" }}>Nada por guardar. Toca «Elegir otros en la lista».</li> : null}
      </ul>

      {others.length ? (
        <>
          <p className="mt-4 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>O agrégalos a una caja abierta</p>
          <div className="mt-1.5 grid gap-1.5">
            {others.map((b) => (
              <button key={b.id} type="button" disabled={none} onClick={() => onSave(b.id)}
                className="flex items-center gap-2 rounded-xl border p-2.5 text-left text-sm font-bold disabled:opacity-50" style={{ borderColor: `color-mix(in oklab, ${boxColor(b)} 45%, var(--t-card-border))` }}>
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-xs font-black text-white" style={{ background: boxColor(b) }}>{b.number}</span>
                <span className="min-w-0 flex-1 truncate">{boxTitle(b)}</span>
                <span className="shrink-0 text-[11px] font-semibold" style={{ color: "var(--t-muted)" }}>{b.items.length} ref. · {boxUnits(b)} und.</span>
                <Plus size={15} className="shrink-0" />
              </button>
            ))}
          </div>
        </>
      ) : null}

      <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} className="mt-4 text-left text-[12px] font-bold" style={{ color: "var(--t-accent)" }}>
        {more ? "▾" : "▸"} Nombre, color, observaciones o frágil de la caja nueva (opcional)
      </button>
      {more ? (
        <div className="mt-2 space-y-2">
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder="Nombre: ej. Frágiles, Ollas…" className={fieldCls} style={fieldStyle} />
          <ColorPick value={color} onChange={setColor} auto={auto} />
          <textarea value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 500))} placeholder="Observaciones" rows={2} className={fieldCls} style={fieldStyle} />
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={fragile} onChange={(e) => setFragile(e.target.checked)} /> ⚠️ Frágil</label>
        </div>
      ) : null}
    </SheetFrame>
  );
}

export function EditSheet({ box, busy, onClose, onSave }: { box: SrBox; busy: boolean; onClose: () => void; onSave: (patch: Record<string, unknown>) => void }) {
  const [name, setName] = useState(box.name ?? "");
  const [color, setColor] = useState<string | null>(box.color);
  const [notes, setNotes] = useState(box.notes ?? "");
  const [fragile, setFragile] = useState(box.fragile);
  const [weight, setWeight] = useState(box.weight_kg != null ? String(box.weight_kg) : "");
  const [dims, setDims] = useState(box.dims ?? "");
  const [seal, setSeal] = useState(box.seal ?? "");
  const weightOk = !weight.trim() || /^\d{1,5}([.,]\d{1,2})?$/.test(weight.trim());
  return (
    <SheetFrame title={`✏️ Caja ${box.number}`} onClose={onClose}
      footer={<button type="button" disabled={busy || !weightOk} onClick={() => onSave({ name, color, notes, fragile, weight_kg: weight.trim().replace(",", "."), dims, seal })}
        className="h-12 w-full rounded-2xl text-base font-black text-white disabled:opacity-60" style={{ background: "var(--t-accent)" }}>{busy ? "Guardando…" : "Guardar"}</button>}>
      <div className="space-y-2.5">
        <label className="block text-[11px] font-bold" style={{ color: "var(--t-muted)" }}>Nombre<input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder="Opcional" className={`${fieldCls} mt-0.5`} style={fieldStyle} /></label>
        <div className="text-[11px] font-bold" style={{ color: "var(--t-muted)" }}>Color<div className="mt-1"><ColorPick value={color} onChange={setColor} auto={boxColor({ number: box.number, color: null })} /></div></div>
        <label className="block text-[11px] font-bold" style={{ color: "var(--t-muted)" }}>Observaciones<textarea value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 500))} rows={2} className={`${fieldCls} mt-0.5`} style={fieldStyle} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-[11px] font-bold" style={{ color: weightOk ? "var(--t-muted)" : "#ef4444" }}>Peso (kg)<input value={weight} onChange={(e) => setWeight(e.target.value)} inputMode="decimal" placeholder="Ej. 4,5" className={`${fieldCls} mt-0.5`} style={fieldStyle} /></label>
          <label className="block text-[11px] font-bold" style={{ color: "var(--t-muted)" }}>Medidas<input value={dims} onChange={(e) => setDims(e.target.value.slice(0, 60))} placeholder="Ej. 40×30×30 cm" className={`${fieldCls} mt-0.5`} style={fieldStyle} /></label>
        </div>
        <label className="block text-[11px] font-bold" style={{ color: "var(--t-muted)" }}>Sello o precinto<input value={seal} onChange={(e) => setSeal(e.target.value.slice(0, 60))} placeholder="Opcional" className={`${fieldCls} mt-0.5`} style={fieldStyle} /></label>
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={fragile} onChange={(e) => setFragile(e.target.checked)} /> ⚠️ Frágil</label>
      </div>
    </SheetFrame>
  );
}

export function MoveSheet({ from, item, have, boxes, busy, onClose, onMove }: {
  from: SrBox; item: SrItem | null; have: number; boxes: SrBox[]; busy: boolean; onClose: () => void; onMove: (to: string | null, qty: number) => void;
}) {
  const [qty, setQty] = useState(have);
  const [to, setTo] = useState<string>(boxes[0]?.id ?? "new");
  const q = Math.max(1, Math.min(have, Math.floor(qty) || 1));
  return (
    <SheetFrame title="↔️ Mover a otra caja" onClose={onClose}
      footer={<button type="button" disabled={busy} onClick={() => onMove(to === "new" ? null : to, q)} className="h-12 w-full rounded-2xl text-base font-black text-white disabled:opacity-60" style={{ background: "var(--t-accent)" }}>{busy ? "Moviendo…" : `Mover ${q} und.`}</button>}>
      <p className="text-sm font-bold">{item?.name ?? "Producto"}</p>
      <p className="text-[11px]" style={{ color: "var(--t-muted)" }}>Hay {have} en la {boxTitle(from)}.</p>
      <div className="mt-3 flex items-center gap-2">
        <span className="text-[11px] font-bold" style={{ color: "var(--t-muted)" }}>Cuántas</span>
        <button type="button" onClick={() => setQty(q - 1)} disabled={q <= 1} className="grid h-9 w-9 place-items-center rounded-lg border disabled:opacity-40" style={{ borderColor: "var(--t-card-border)" }} aria-label="Una menos"><Minus size={14} /></button>
        <input value={q} inputMode="numeric" onChange={(e) => setQty(Number(e.target.value.replace(/\D/g, "")) || 1)} className="h-9 w-16 rounded-lg border text-center font-black" style={fieldStyle} aria-label="Cuántas mover" />
        <button type="button" onClick={() => setQty(q + 1)} disabled={q >= have} className="grid h-9 w-9 place-items-center rounded-lg border disabled:opacity-40" style={{ borderColor: "var(--t-card-border)" }} aria-label="Una más"><Plus size={14} /></button>
        <button type="button" onClick={() => setQty(have)} className="rounded-full border px-2.5 py-1 text-[11px] font-bold" style={{ borderColor: "var(--t-card-border)" }}>Todas</button>
      </div>
      <p className="mt-3 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>A la caja</p>
      <div className="mt-1 grid gap-1.5">
        {boxes.map((b) => (
          <button key={b.id} type="button" onClick={() => setTo(b.id)} className="flex items-center gap-2 rounded-xl border p-2 text-left text-sm font-bold" style={to === b.id ? { borderColor: "var(--t-accent)", background: "color-mix(in oklab, var(--t-accent) 10%, transparent)" } : { borderColor: "var(--t-card-border)" }}>
            <span className="grid h-7 w-7 place-items-center rounded-lg text-xs font-black text-white" style={{ background: boxColor(b) }}>{b.number}</span> {boxTitle(b)}
          </button>
        ))}
        <button type="button" onClick={() => setTo("new")} className="flex items-center gap-2 rounded-xl border p-2 text-left text-sm font-bold" style={to === "new" ? { borderColor: "var(--t-accent)", background: "color-mix(in oklab, var(--t-accent) 10%, transparent)" } : { borderColor: "var(--t-card-border)" }}>
          <span className="grid h-7 w-7 place-items-center rounded-lg border" style={{ borderColor: "var(--t-card-border)" }}><Plus size={14} /></span> Una caja nueva
        </button>
      </div>
    </SheetFrame>
  );
}

// ------------------------------------------------------------------ imprimir

export type BoxPrintWhat = "todo" | "cajas" | "sin-caja" | "consolidado" | "etiquetas";
const PRINT_PREFS = "remhub:cajas:imprimir";
type PrintPrefs = { formato: "carta" | "pos80" | "pos58" | "guia"; fotos: boolean; qr: boolean; pagina: boolean };
const DEFAULT_PREFS: PrintPrefs = { formato: "carta", fotos: true, qr: true, pagina: false };
function loadPrefs(): PrintPrefs {
  try { return { ...DEFAULT_PREFS, ...(JSON.parse(window.localStorage.getItem(PRINT_PREFS) ?? "{}") as Partial<PrintPrefs>) }; } catch { return DEFAULT_PREFS; }
}

export function PrintSheet({ request, boxes, preset, hasUnboxed, onClose }: { request: SrDetail["request"]; boxes: SrBox[]; preset: string[]; hasUnboxed: boolean; onClose: () => void }) {
  const [what, setWhat] = useState<BoxPrintWhat>(preset.length ? "cajas" : boxes.length ? "todo" : "sin-caja");
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(preset.length ? preset : boxes.map((b) => b.id)));
  const [prefs, setPrefs] = useState<PrintPrefs>(loadPrefs);
  const set = (p: Partial<PrintPrefs>) => setPrefs((cur) => { const n = { ...cur, ...p }; try { window.localStorage.setItem(PRINT_PREFS, JSON.stringify(n)); } catch { /* sin almacenamiento */ } return n; });
  const needsBoxes = what === "cajas" || what === "etiquetas";
  const options: Array<{ id: BoxPrintWhat; label: string; hint: string; off?: boolean }> = [
    { id: "todo", label: "Cajas y lo que falta", hint: "Cada caja con su contenido y, al final, lo que va sin caja.", off: !boxes.length && !hasUnboxed },
    { id: "cajas", label: "Solo cajas", hint: "Todas o las que elijas.", off: !boxes.length },
    { id: "sin-caja", label: "Lo que va sin caja", hint: "Lo que falta por empacar.", off: !hasUnboxed },
    { id: "consolidado", label: "Consolidado", hint: "Total por producto, sin importar la caja." },
    { id: "etiquetas", label: "Etiquetas de caja (QR)", hint: "Para pegar afuera: número, pedido, origen, destino y QR.", off: !boxes.length },
  ];
  function go() {
    const u = new URLSearchParams({ que: what, formato: prefs.formato, fotos: prefs.fotos ? "1" : "0", qr: prefs.qr ? "1" : "0", pagina: prefs.pagina ? "1" : "0", auto: "1" });
    if (needsBoxes && chosen.size !== boxes.length) u.set("cajas", boxes.filter((b) => chosen.has(b.id)).map((b) => b.number).join(","));
    window.open(`/documento/pedido-interno/${request.id}/cajas?${u.toString()}`, "_blank", "noopener");
    onClose();
  }
  const seg = (on: boolean) => (on ? { borderColor: "var(--t-accent)", background: "color-mix(in oklab, var(--t-accent) 12%, transparent)" } : { borderColor: "var(--t-card-border)" });
  return (
    <SheetFrame title={`🖨️ Imprimir · Pedido #${request.number}`} onClose={onClose}
      footer={<button type="button" onClick={go} disabled={needsBoxes && !chosen.size} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-base font-black text-white disabled:opacity-60" style={{ background: "var(--t-accent)" }}><Printer size={18} /> Abrir para imprimir</button>}>
      <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>¿Qué imprimes?</p>
      <div className="mt-1 grid gap-1.5">
        {options.map((o) => (
          <button key={o.id} type="button" disabled={o.off} onClick={() => setWhat(o.id)} className="rounded-xl border p-2.5 text-left disabled:opacity-40" style={seg(what === o.id)}>
            <span className="block text-sm font-bold">{o.label}</span><span className="block text-[11px]" style={{ color: "var(--t-muted)" }}>{o.hint}</span>
          </button>
        ))}
      </div>
      {needsBoxes && boxes.length ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {boxes.map((b) => {
            const on = chosen.has(b.id);
            return (
              <button key={b.id} type="button" onClick={() => setChosen((cur) => { const n = new Set(cur); if (n.has(b.id)) n.delete(b.id); else n.add(b.id); return n; })}
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold" style={seg(on)}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: boxColor(b) }} /> Caja {b.number}{on ? " ✓" : ""}
              </button>
            );
          })}
          <button type="button" onClick={() => setChosen(chosen.size === boxes.length ? new Set() : new Set(boxes.map((b) => b.id)))} className="rounded-full border px-2.5 py-1 text-[11px] font-bold" style={{ borderColor: "var(--t-card-border)" }}>
            {chosen.size === boxes.length ? "Ninguna" : "Todas"}
          </button>
        </div>
      ) : null}
      <p className="mt-4 text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>Papel</p>
      <div className="mt-1 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {([["carta", "Carta"], ["pos80", "Tirilla 80 mm"], ["pos58", "Tirilla 58 mm"], ["guia", "Adhesivo (guía)"]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => set({ formato: k })} className="rounded-xl border px-2 py-2 text-xs font-bold" style={seg(prefs.formato === k)}>{l}</button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-1.5 text-xs font-semibold">
        <label className="flex items-center gap-2"><input type="checkbox" checked={prefs.qr} onChange={(e) => set({ qr: e.target.checked })} /> QR de cada caja</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={prefs.fotos} onChange={(e) => set({ fotos: e.target.checked })} disabled={prefs.formato !== "carta"} /> Fotos (carta)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={prefs.pagina} onChange={(e) => set({ pagina: e.target.checked })} /> Una página por caja</label>
      </div>
      <p className="mt-3 text-[11px]" style={{ color: "var(--t-muted)" }}>{prefs.formato === "guia" ? "Adhesivo: una etiqueta por caja, de la medida que elijas en la hoja (10×15, 10×10 o la tuya); la letra se ajusta sola. " : ""}Se recuerda en este equipo. Sin costos ni precios: es un documento para mover mercancía.</p>
    </SheetFrame>
  );
}
