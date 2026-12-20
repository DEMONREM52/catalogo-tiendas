"use client";

import { useState, type CSSProperties } from "react";
import { AnimatePresence, m as motion } from "framer-motion";
import { ChevronDown, Lock, Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { ZoomableThumb } from "@/components/ui/ZoomableImage";
import { OtherPointsStock } from "./OtherPointsStock";
import { cleanPct, withDiscount } from "./discount";
import type { ApprovalState, FloorInfo } from "./usePriceFloors";

export type CartLine = {
  productId: string;
  name: string;
  qty: number;
  price: number;
  priceLevel: number;
  note: string;
  /** El precio lo cambió el vendedor a mano (no lo pisa el cambio de lista). */
  manual?: boolean;
  image?: string | null;
  stock?: number | null;
  /** Precios 1 a 5 de este producto en el punto. */
  levels: number[];
};

export type LineStatus = "list" | "discount" | "approved" | "pending" | "blocked" | "unknown";

const money = (n: number) => `$${Math.round(Number(n || 0)).toLocaleString("es-CO")}`;
/** Campo «desnudo» (anula el estilo global de inputs). */
const bare: CSSProperties = { border: "none", background: "transparent", boxShadow: "none", minHeight: 0, padding: 0, borderRadius: 0, outline: "none" };

/** Semáforo de una línea: 🟢 precio de lista · 🟡 con descuento permitido · 🔴 necesita autorización. */
export function lineStatus(line: CartLine, floors: FloorInfo | null, approval?: ApprovalState): LineStatus {
  const list = line.levels[line.priceLevel - 1] ?? line.price;
  if (line.price >= list) return "list";
  if (!floors) return "unknown";
  if (floors.free) return "discount";
  const floor = floors.floors[line.productId]?.floor;
  if (floor === undefined) return "unknown";
  if (line.price >= floor) return "discount";
  if (approval?.status === "approved" && line.price >= approval.price) return "approved";
  if (approval?.status === "pending" && line.price >= approval.price) return "pending";
  return "blocked";
}

const STATUS: Record<LineStatus, { dot: string; label: string; color: string }> = {
  list: { dot: "🟢", label: "Precio de lista", color: "#22c55e" },
  discount: { dot: "🟡", label: "Con descuento", color: "#f59e0b" },
  approved: { dot: "✅", label: "Autorizado", color: "#22c55e" },
  pending: { dot: "⏳", label: "Esperando autorización", color: "#38bdf8" },
  blocked: { dot: "🔴", label: "Necesita autorización", color: "#ef4444" },
  unknown: { dot: "⚪", label: "Precio editado", color: "var(--t-muted)" },
};

const FLOOR_NAME: Record<string, string> = { mother: "🏠 precio madre", margin: "📈 mínimo con ganancia", cost: "⚖️ mínimo", list: "lista", free: "" };

/**
 * Lleva el cursor a la cantidad o al precio de un producto del carrito (flujo con Enter:
 * producto → cantidad → precio → buscar otro). Espera a que la línea aparezca en pantalla.
 */
export function focusPosField(productId: string, field: "qty" | "price", tries = 8) {
  window.setTimeout(() => {
    const el = document.querySelector<HTMLInputElement>(`[data-pos-${field}="${CSS.escape(productId)}"]`);
    if (!el) { if (tries > 0) focusPosField(productId, field, tries - 1); return; }
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    el.focus({ preventScroll: true });
    el.select();
  }, 40);
}

function QtyStepper({ qty, max, onChange, productId, onEnter, onEscape }: {
  qty: number; max?: number | null; onChange: (n: number) => void; productId: string; onEnter: () => void; onEscape?: () => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const over = max !== null && max !== undefined && qty > max;
  return (
    <div className="flex items-center rounded-full border" style={{ borderColor: over ? "rgba(239,68,68,.6)" : "var(--t-card-border)" }}>
      <button type="button" aria-label="Quitar uno" onClick={() => onChange(Math.max(1, qty - 1))} className="no-tap-expand grid h-8 w-8 place-items-center rounded-full transition hover:bg-white/10 active:scale-90 pointer-coarse:h-11 pointer-coarse:w-11">
        <Minus size={14} />
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label="Cantidad"
        data-pos-qty={productId}
        value={typed ?? String(qty)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          // Enter: pasa al precio. Esc: vuelve a buscar.
          if (e.key === "Enter") { e.preventDefault(); onEnter(); }
          else if (e.key === "Escape") { e.preventDefault(); onEscape?.(); }
        }}
        onChange={(e) => {
          const t = e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 5);
          setTyped(t);
          if (t && Number(t) > 0) onChange(Number(t));
        }}
        onBlur={() => setTyped(null)}
        className="w-10 text-center text-sm font-black tabular-nums pointer-coarse:w-12 pointer-coarse:text-base"
        style={bare}
      />
      <button type="button" aria-label="Agregar uno" onClick={() => onChange(qty + 1)} className="no-tap-expand grid h-8 w-8 place-items-center rounded-full transition hover:bg-white/10 active:scale-90 pointer-coarse:h-11 pointer-coarse:w-11">
        <Plus size={14} />
      </button>
    </div>
  );
}

/** Precio que se escribe directo en la línea: «$ 138.000». */
function InlinePrice({ value, onChange, label, tone, productId, onEnter }: {
  value: number; onChange: (n: number) => void; label: string; tone: string; productId: string; onEnter?: () => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? `$ ${Math.round(value).toLocaleString("es-CO")}`;
  return (
    <label className="inline-flex cursor-text items-center gap-1 rounded-full border px-2.5 py-1 transition focus-within:ring-2" style={{ borderColor: tone, ["--tw-ring-color" as string]: "color-mix(in oklab, var(--t-accent) 35%, transparent)" }} title="Toca para cambiar el precio">
      <Pencil size={11} className="shrink-0 opacity-70" />
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        data-pos-price={productId}
        value={shown}
        onFocus={(e) => { setTyped(String(Math.round(value))); window.setTimeout(() => e.target.select(), 0); }}
        onChange={(e) => {
          const d = e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 11);
          setTyped(d ? Number(d).toLocaleString("es-CO") : "");
          onChange(d ? Number(d) : 0);
        }}
        onKeyDown={(e) => {
          // Enter: listo este producto, vuelve a buscar el siguiente.
          if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); (e.target as HTMLInputElement).blur(); onEnter?.(); }
        }}
        onBlur={() => setTyped(null)}
        className="w-[88px] text-[13px] font-black tabular-nums"
        style={bare}
      />
      <span className="text-[10px]" style={{ color: "var(--t-muted)" }}>c/u</span>
    </label>
  );
}

/** «−__ %»: el vendedor escribe su propio porcentaje (hasta 99,9 %, con un decimal). Se aplica mientras escribe. */
function CustomPct({ list, floor, limited, name, onPrice }: {
  list: number; floor?: number; limited: boolean; name: string; onPrice: (p: number) => void;
}) {
  const [typed, setTyped] = useState("");
  const d = Number(typed.replace(",", "."));
  const v = typed && d > 0 && d < 100 ? withDiscount(list, d) : null;
  const locked = v !== null && limited && floor !== undefined && v < floor;
  return (
    <label className="inline-flex cursor-text items-center gap-0.5 rounded-full border px-2 py-0.5 font-bold transition focus-within:ring-2"
      style={{ borderColor: locked ? "rgba(239,68,68,.45)" : "var(--t-card-border)", ["--tw-ring-color" as string]: "color-mix(in oklab, var(--t-accent) 35%, transparent)" }}
      title={locked ? "Queda por debajo de tu límite: necesitará autorización" : "Escribe el porcentaje de descuento"}>
      {locked ? "🔒 " : ""}−
      <input
        type="text"
        inputMode="decimal"
        aria-label={`Otro porcentaje de descuento para ${name}`}
        placeholder="Otro"
        value={typed}
        onChange={(e) => {
          const { t, n } = cleanPct(e.target.value);
          setTyped(t);
          if (n !== null) onPrice(withDiscount(list, n));
        }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); } }}
        className="w-8 text-center text-[11px] font-bold tabular-nums placeholder:font-semibold"
        style={bare}
      />
      %
      {v !== null ? <span className="ml-1 font-semibold tabular-nums" style={{ color: "var(--t-muted)" }}>= {money(v)}</span> : null}
    </label>
  );
}

const QUICK = [5, 10, 15];

/**
 * «🏷️ Descuento a toda la venta» (en Detalles de la venta): el mismo % sale del precio de lista de todos los productos
 * del documento, también de los que se agreguen después. Se aplica mientras se escribe; vaciar la casilla lo quita.
 */
export function SaleDiscount({ pct, onChange, saved, blocked }: {
  pct: number | null; onChange: (d: number | null) => void;
  /** Cuánto baja la venta frente a la lista. */
  saved: number;
  /** Productos que quedan por debajo del límite del vendedor. */
  blocked: number;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const custom = pct !== null && !QUICK.includes(pct);
  const shown = typed ?? (custom ? pct.toLocaleString("es-CO") : "");
  const on = (d: number): CSSProperties => (pct === d ? { background: "var(--t-accent)", color: "#fff", borderColor: "transparent" } : { borderColor: "var(--t-card-border)" });
  return (
    <div className="rounded-xl border p-3" style={{ borderColor: pct ? "rgba(245,158,11,.55)" : "var(--t-card-border)", background: pct ? "rgba(245,158,11,.07)" : undefined }}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">🏷️ Descuento a toda la venta</p>
        {pct ? <button type="button" onClick={() => { setTyped(null); onChange(null); }} className="text-xs font-semibold underline" style={{ color: "var(--t-muted)" }}>Quitar</button> : null}
      </div>
      <p className="mt-0.5 text-[11px]" style={{ color: "var(--t-muted)" }}>
        El mismo porcentaje sale del precio de lista de todos los productos de esta venta (redondeado a $100), también de los que agregues después.
        Si luego cambias uno a mano, ese se queda como lo dejes. Al terminar la venta se quita solo.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        {QUICK.map((d) => (
          <button key={d} type="button" onClick={() => { setTyped(null); onChange(pct === d ? null : d); }} aria-pressed={pct === d}
            className="rounded-full border px-3 py-1 font-bold transition" style={on(d)}>
            −{d} %
          </button>
        ))}
        <label className="inline-flex cursor-text items-center gap-0.5 rounded-full border px-3 py-1 font-bold transition focus-within:ring-2"
          style={{ borderColor: custom ? "var(--t-accent)" : "var(--t-card-border)", ["--tw-ring-color" as string]: "color-mix(in oklab, var(--t-accent) 35%, transparent)" }}>
          −
          <input
            type="text"
            inputMode="decimal"
            aria-label="Otro porcentaje de descuento para toda la venta"
            placeholder="Otro"
            value={shown}
            onFocus={(e) => { setTyped(shown); window.setTimeout(() => e.target.select(), 0); }}
            onChange={(e) => {
              const { t, n } = cleanPct(e.target.value);
              setTyped(t);
              if (n !== null) onChange(n);
              else if (!t) onChange(null);
            }}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); } }}
            onBlur={() => setTyped(null)}
            className="w-10 text-center text-xs font-bold tabular-nums placeholder:font-semibold"
            style={bare}
          />
          %
        </label>
      </div>
      {pct ? (
        <p className="mt-2 text-xs font-semibold" style={{ color: "#f59e0b" }}>
          Esta venta va con −{pct.toLocaleString("es-CO")} %{saved > 0 ? ` · el cliente ahorra ${money(saved)}` : ""}.
        </p>
      ) : null}
      {blocked ? (
        <p className="mt-1 text-xs font-semibold text-red-400">
          🔒 {blocked === 1 ? "1 producto queda" : `${blocked} productos quedan`} por debajo de tu límite: pide la autorización en {blocked === 1 ? "él" : "cada uno"} o baja el porcentaje.
        </p>
      ) : null}
    </div>
  );
}

function Line({ line, floors, approval, onQty, onPrice, onLevel, onRemove, onRequest, flash, onNext, storeId }: {
  line: CartLine; floors: FloorInfo | null; approval?: ApprovalState; storeId?: string | null;
  onQty: (n: number) => void; onPrice: (p: number) => void; onLevel: (l: number) => void; onRemove: () => void; onRequest: (note: string) => Promise<void>;
  /** Aviso corto sobre la línea (ej. «Ya tenías 2 · ahora 3»). */
  flash?: string | null;
  onNext?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const status = lineStatus(line, floors, approval);
  const st = STATUS[status];
  const list = line.levels[line.priceLevel - 1] ?? line.price;
  const floor = floors?.free ? 0 : floors?.floors[line.productId]?.floor;
  const pct = list > 0 && line.price < list ? Math.round(((list - line.price) / list) * 1000) / 10 : 0;
  const floorName = FLOOR_NAME[floors?.mode ?? "list"] ?? "Mínimo";
  const canLower = Boolean(floors && !floors.free && floor !== undefined && floor < list);
  const pctOff = (v: number) => (list > 0 ? Math.round(((list - v) / list) * 1000) / 10 : 0);

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: -8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 40, transition: { duration: 0.18 } }}
      transition={{ type: "spring", stiffness: 420, damping: 34 }}
      className="overflow-hidden rounded-2xl border"
      style={{
        borderColor: flash ? "var(--t-accent)" : status === "blocked" ? "rgba(239,68,68,.55)" : "var(--t-card-border)",
        background: "color-mix(in oklab, var(--t-card-bg) 94%, transparent)",
        boxShadow: flash ? "0 0 0 3px color-mix(in oklab, var(--t-accent) 30%, transparent)" : undefined,
      }}
    >
      <div className="flex gap-2.5 p-2.5">
        <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border text-xl" style={{ borderColor: "var(--t-card-border)" }}>
          {line.image ? <ZoomableThumb src={line.image} alt={line.name} className="block h-full w-full" imgClassName="h-full w-full object-cover" /> : "🛍️"}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <p className="line-clamp-2 min-w-0 flex-1 text-[13px] font-bold leading-tight">{line.name}</p>
            <button type="button" onClick={onRemove} aria-label={`Quitar ${line.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-red-400 transition hover:bg-red-500/15 pointer-coarse:h-10 pointer-coarse:w-10">
              <Trash2 size={14} />
            </button>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
            <InlinePrice value={line.price} onChange={onPrice} label={`Precio de ${line.name}`} productId={line.productId} onEnter={onNext}
              tone={status === "blocked" ? "rgba(239,68,68,.7)" : status === "discount" ? "rgba(245,158,11,.6)" : "var(--t-card-border)"} />
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex items-center gap-0.5 rounded-full px-2 py-1 font-bold" style={{ color: st.color, background: `color-mix(in oklab, ${st.color} 14%, transparent)` }}>
              {st.dot} {st.label}{pct > 0 ? ` −${pct.toLocaleString("es-CO")} %` : ""} <ChevronDown size={11} className={`transition ${open ? "rotate-180" : ""}`} />
            </button>
          </div>
          {canLower ? (
            <p className="mt-0.5 text-[10px]" style={{ color: "var(--t-muted)" }}><Lock size={9} className="mr-0.5 inline" />Puedes dejarlo hasta {floorName} <b style={{ color: "var(--t-text)" }}>{money(floor!)}</b> (−{pctOff(floor!).toLocaleString("es-CO")} %)</p>
          ) : floors && !floors.free && floor !== undefined ? (
            <p className="mt-0.5 text-[10px]" style={{ color: "var(--t-muted)" }}>
              <Lock size={9} className="mr-0.5 inline" />
              {floors.source === "default" ? "Sin descuento: tu punto aún no tiene límite configurado (lo define la madre)." : "Tu límite no deja bajar este precio (sí puedes subirlo)."}
            </p>
          ) : null}
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <QtyStepper qty={line.qty} max={line.stock} onChange={onQty} productId={line.productId}
              onEnter={() => focusPosField(line.productId, "price")} onEscape={onNext} />
            <motion.b key={line.qty * line.price} initial={{ scale: 1.15 }} animate={{ scale: 1 }} className="text-base font-black tabular-nums">{money(line.qty * line.price)}</motion.b>
          </div>
          {flash ? (
            <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mt-1 text-[11px] font-bold" style={{ color: "var(--t-accent)" }}>
              {flash}
            </motion.p>
          ) : null}
          {line.stock !== null && line.stock !== undefined && line.qty > line.stock ? (
            <>
              <p className="mt-1 text-[11px] font-semibold text-red-400">Solo hay {line.stock} en este punto.</p>
              {storeId ? <OtherPointsStock storeId={storeId} productId={line.productId} name={line.name} /> : null}
            </>
          ) : null}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {open || status === "blocked" ? (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="border-t px-2.5 pb-2.5 pt-2" style={{ borderColor: "var(--t-card-border)" }}>
            {storeId && !(line.stock !== null && line.stock !== undefined && line.qty > line.stock) ? (
              <div className="mb-2"><OtherPointsStock storeId={storeId} productId={line.productId} name={line.name} compact /></div>
            ) : null}
            <div className="flex flex-wrap gap-1 text-[11px]">
              {line.levels.map((p, i) => (
                <button key={i} type="button" onClick={() => onLevel(i + 1)} className="rounded-full border px-2 py-1 text-[11px] font-bold tabular-nums transition"
                  style={line.priceLevel === i + 1 && !line.manual ? { background: "var(--t-accent)", color: "#fff", borderColor: "transparent" } : { borderColor: "var(--t-card-border)" }}>
                  P{i + 1} · {money(p)}
                </button>
              ))}
            </div>
            {canLower ? (
              <div className="mt-2.5 rounded-xl border p-2.5" style={{ borderColor: "var(--t-card-border)" }}>
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span>Ajusta el precio</span>
                  <span className="tabular-nums" style={{ color: line.price < list ? "#f59e0b" : "#22c55e" }}>{money(line.price)}{line.price < list ? ` · −${pctOff(line.price).toLocaleString("es-CO")} %` : ""}</span>
                </div>
                <input
                  type="range"
                  aria-label={`Precio de ${line.name} entre el mínimo y la lista`}
                  min={floor}
                  max={list}
                  step={100}
                  value={Math.min(list, Math.max(floor!, line.price))}
                  onChange={(e) => onPrice(Number(e.target.value))}
                  className="mt-2 w-full cursor-pointer"
                  style={{ border: "none", background: "transparent", boxShadow: "none", minHeight: 0, padding: 0, accentColor: "var(--t-accent)" }}
                />
                <div className="mt-1 flex justify-between gap-2 text-[11px]">
                  <button type="button" onClick={() => onPrice(floor!)} className="rounded-full border px-2.5 py-1 font-bold" style={{ borderColor: "var(--t-card-border)" }}>{floorName} {money(floor!)}</button>
                  <button type="button" onClick={() => onPrice(list)} className="rounded-full border px-2.5 py-1 font-bold" style={{ borderColor: "var(--t-card-border)" }}>Lista {money(list)}</button>
                </div>
              </div>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
              <span style={{ color: "var(--t-muted)" }}>Descuento rápido:</span>
              <div className="flex flex-wrap gap-1">
                {[5, 10, 15].map((d) => {
                  const v = withDiscount(list, d);
                  const locked = Boolean(floors && !floors.free && floor !== undefined && v < floor);
                  return (
                    <button key={d} type="button" onClick={() => onPrice(v)} title={locked ? "Queda por debajo de tu límite: necesitará autorización" : money(v)}
                      className="rounded-full border px-2.5 py-1 text-[11px] font-bold" style={{ borderColor: locked ? "rgba(239,68,68,.45)" : "var(--t-card-border)", opacity: locked ? 0.75 : 1 }}>
                      {locked ? "🔒 " : ""}−{d}%
                    </button>
                  );
                })}
                {/* key: si cambia la lista de precios, la casilla se limpia. */}
                <CustomPct key={list} list={list} floor={floor} limited={Boolean(floors && !floors.free)} name={line.name} onPrice={onPrice} />
              </div>
            </div>
            {floors?.free ? (
              <p className="mt-1.5 text-[11px]" style={{ color: "var(--t-muted)" }}>🔓 Tienes permiso para vender a cualquier precio.</p>
            ) : null}

            {status === "blocked" ? (
              <div className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5">
                <p className="text-xs font-semibold">🔴 Este precio está por debajo de tu límite. Pide autorización o súbelo.</p>
                {approval?.status === "rejected" ? <p className="mt-1 text-[11px] text-red-300">❌ {approval.by ?? "Rechazada"}: {approval.note ?? "sin motivo"}</p> : null}
                {approval?.status === "expired" ? <p className="mt-1 text-[11px] text-amber-300">⌛ La solicitud venció. Pídela otra vez.</p> : null}
                <div className="mt-2 flex gap-2 text-xs">
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Motivo (opcional): cliente frecuente…" className="min-w-0 flex-1 rounded-xl border px-2.5 text-xs" style={{ borderColor: "var(--t-card-border)", background: "var(--t-card-bg)", minHeight: 34, padding: "0 10px", fontSize: 12 }} />
                  <button type="button" disabled={asking} onClick={async () => { setAsking(true); try { await onRequest(note); } finally { setAsking(false); } }}
                    className="shrink-0 rounded-xl px-3 text-xs font-black text-white disabled:opacity-60" style={{ background: "linear-gradient(135deg,#ef4444,#f59e0b)", minHeight: 34 }}>
                    {asking ? "Enviando…" : "🔓 Pedir autorización"}
                  </button>
                </div>
              </div>
            ) : status === "pending" ? (
              <p className="mt-2 flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 p-2.5 text-xs font-semibold">
                <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1.6, ease: "linear" }}>⏳</motion.span>
                Esperando que un encargado apruebe {money(approval!.price)}… (le llegó el aviso con sonido)
              </p>
            ) : status === "approved" ? (
              <p className="mt-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs font-semibold">✅ Autorizado por {approval?.by ?? "el encargado"}. Vale para esta venta.</p>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.li>
  );
}

export function PosCartLines({ lines, floors, approvals, onQty, onPrice, onLevel, onRemove, onRequest, flash, onNext, storeId }: {
  lines: CartLine[]; floors: FloorInfo | null; approvals: Record<string, ApprovalState>;
  /** Para consultar existencias en otros puntos desde la línea. */
  storeId?: string | null;
  onQty: (id: string, n: number) => void; onPrice: (id: string, p: number) => void; onLevel: (id: string, l: number) => void;
  onRemove: (id: string) => void; onRequest: (id: string, note: string) => Promise<void>;
  /** Producto recién agregado y su aviso (se resalta un momento). */
  flash?: { id: string; text: string } | null;
  /** Terminar con este producto y volver a buscar otro. */
  onNext?: () => void;
}) {
  if (!lines.length) {
    return (
      <div className="mt-3 grid place-items-center rounded-2xl border border-dashed px-4 py-8 text-center" style={{ borderColor: "var(--t-card-border)" }}>
        <motion.span animate={{ y: [0, -4, 0] }} transition={{ repeat: Infinity, duration: 2.2 }} className="text-4xl">🛒</motion.span>
        <p className="mt-2 text-sm font-bold">El carrito está vacío</p>
        <p className="text-xs" style={{ color: "var(--t-muted)" }}>Toca un producto o escanea su código para empezar.</p>
      </div>
    );
  }
  return (
    <ul className="mt-3 max-h-[46vh] space-y-2 overflow-y-auto pr-1 [scrollbar-width:thin]">
      <AnimatePresence initial={false}>
        {lines.map((l) => (
          <Line key={l.productId} line={l} floors={floors} approval={approvals[l.productId]}
            onQty={(n) => onQty(l.productId, n)} onPrice={(p) => onPrice(l.productId, p)} onLevel={(lv) => onLevel(l.productId, lv)}
            onRemove={() => onRemove(l.productId)} onRequest={(note) => onRequest(l.productId, note)}
            flash={flash?.id === l.productId ? flash.text : null} onNext={onNext} storeId={storeId} />
        ))}
      </AnimatePresence>
    </ul>
  );
}
