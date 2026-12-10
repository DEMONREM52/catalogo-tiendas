"use client";

/**
 * La tabla de líneas del ingreso de factura y del conteo (cantidad, costo, IVA, % venta, bodega destino).
 * Va aparte de LineEditor.tsx para que las pantallas que solo usan el buscador o las miniaturas (Pedidos,
 * Etiquetas, Traslados…) no carguen todo el editor.
 */

import { useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, m as motion } from "framer-motion";
import { supabaseBrowser } from "@/lib/supabase/client";
import Swal from "@/lib/swal";
import { MoneyInput } from "../MoneyInput";
import { errorMessage, inputClass, inputStyle, money, toast, type ProductHit, type Warehouse } from "./shared";
import { basisCost, priceFromMarkup, uniformMarkup, type PurchasePricing } from "./purchase-pricing";
import { PctInput } from "./PctInput";
import { afterLineDisc, clampPct, generalFactor, netUnitCost, purchaseTotals, type GeneralDiscount } from "./purchase-discount";
import { reinsert, undoToast } from "@/lib/ui/undo";
import type { PickerCategory } from "../products/CategoryPicker";
import {
  ProductPicker, ProductSearchModal, Thumb, activateProducts, costChangePct, isManualInactive, lineFromHit, loadLastCosts, pctText, useThumbs,
  type LastCost, type Line,
} from "./LineEditor";

// El mismo editor rápido del Radar (se carga solo al abrirlo: trae el editor de texto).
const QuickEdit = dynamic(() => import("../products/radar/QuickEdit").then((m) => m.QuickEdit), { ssr: false });

/**
 * Celda numérica tipo Excel: al entrar se selecciona todo y lo que escribes
 * reemplaza el valor. Enter pasa a la siguiente celda; ↑ ↓ cambian de fila.
 */
function CellNumber({
  value,
  onValue,
  min = 0,
  max,
  decimals = false,
  inputRef,
  onKeyDown,
  className,
  ariaLabel,
  suffix,
}: {
  value: number;
  onValue: (v: number) => void;
  min?: number;
  max?: number;
  decimals?: boolean;
  inputRef?: (el: HTMLInputElement | null) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void;
  className?: string;
  ariaLabel: string;
  suffix?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        inputMode={decimals ? "decimal" : "numeric"}
        autoComplete="off"
        aria-label={ariaLabel}
        className={`${inputClass} text-right font-semibold tabular-nums ${suffix ? "pr-7" : ""} ${className ?? ""}`}
        // El espacio del sufijo va en el estilo (la clase de padding base le ganaba y el «%» quedaba encima del número).
        style={suffix ? { ...inputStyle, paddingRight: 30 } : inputStyle}
        value={shown}
        onFocus={(e) => {
          setDraft(String(value));
          const el = e.currentTarget;
          requestAnimationFrame(() => el.select());
        }}
        onMouseUp={(e) => e.preventDefault()}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          const raw = decimals ? e.target.value.replace(",", ".").replace(/[^\d.]/g, "") : e.target.value.replace(/\D/g, "");
          const clean = decimals ? raw.replace(/(\..*)\./g, "$1") : raw;
          setDraft(clean);
          let n = clean === "" || clean === "." ? 0 : Number(clean);
          if (!Number.isFinite(n)) n = 0;
          if (!decimals) n = Math.floor(n);
          if (max !== undefined) n = Math.min(max, n);
          onValue(Math.max(min, n));
        }}
        onKeyDown={onKeyDown}
      />
      {suffix ? <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs" style={{ color: "var(--t-muted)" }}>{suffix}</span> : null}
    </div>
  );
}

/** Celda «% venta»: el % para los 5 precios y, en vivo, a cómo queda el precio de venta frente al de hoy. */
function MarkupCell({ line, pricing, inputRef, onKeyDown, onValue }: {
  line: Line; pricing: PurchasePricing; inputRef: (el: HTMLInputElement | null) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void; onValue: (v: number | null) => void;
}) {
  const info = pricing.info[line.product_id];
  const current = uniformMarkup(info);
  const [draft, setDraft] = useState<string | null>(null);
  // Precio de venta escrito a mano: mientras se escribe no se toca nada; al salir o con Enter se calcula el %.
  const [priceDraft, setPriceDraft] = useState<string | null>(null);
  const [priceNote, setPriceNote] = useState<string | null>(null);
  const shown = draft ?? (line.markup === null || line.markup === undefined ? "" : String(line.markup).replace(".", ","));
  const pct = line.markup ?? current;
  // El precio sale del mismo costo que usará la base al guardar (en una factura vieja puede ser el de una más nueva).
  const { cost: base, fromOther } = basisCost(line.unit_cost, info, pricing);
  const sale = pct !== null && pct !== undefined ? priceFromMarkup(base, pct, pricing.step, pricing.dir) : 0;
  const today = info?.prices?.[2] ?? 0;
  const changed = line.markup !== null && line.markup !== undefined;
  const fmt = (n: number) => (n > 0 ? Math.round(n).toLocaleString("es-CO") : "");

  function applyPrice() {
    if (priceDraft === null) return;
    const price = Number(priceDraft.replace(/\D/g, ""));
    setPriceDraft(null);
    if (!price || !(base > 0)) return setPriceNote(null);
    if (price < base) return setPriceNote(`${money(price)} es menor que el costo (${money(base)}): no se cambió.`);
    // % = (precio ÷ costo − 1) × 100, con 2 decimales.
    const next = Math.min(1000, Math.round((price / base - 1) * 10000) / 100);
    const real = priceFromMarkup(base, next, pricing.step, pricing.dir);
    setPriceNote(real !== price ? `Queda en ${money(real)} por el redondeo de la tienda.` : null);
    setDraft(null);
    onValue(next);
  }

  return (
    <div>
      <PctInput
        inputRef={inputRef}
        value={shown}
        highlight={changed}
        placeholder={current !== null ? String(current).replace(".", ",") : "—"}
        ariaLabel={`% de ganancia de ${line.name}`}
        title="% de ganancia para los 5 precios. Se guarda en el producto al registrar la factura. Vacío = no cambia."
        onChange={(raw) => {
          setDraft(raw);
          setPriceDraft(null);
          setPriceNote(null);
          if (!raw.trim()) return onValue(null);
          const v = Number(raw.replace(",", "."));
          if (Number.isFinite(v)) onValue(Math.min(1000, Math.max(0, Math.round(v * 100) / 100)));
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={onKeyDown}
      />
      <label className="mt-1 flex h-9 items-center overflow-hidden rounded-xl border focus-within:ring-2"
        title="O escribe el precio de venta (P3) y al dar Enter calculamos el %"
        style={{ borderColor: priceDraft !== null ? "color-mix(in oklab, var(--t-accent) 60%, transparent)" : "var(--t-card-border)", background: "color-mix(in oklab, var(--t-card-bg) 92%, transparent)", ["--tw-ring-color" as string]: "color-mix(in oklab, var(--t-accent) 45%, transparent)" }}>
        <span className="shrink-0 select-none pl-2.5 text-xs font-bold" style={{ color: "var(--t-muted)" }} aria-hidden>$</span>
        <input
          type="text"
          inputMode="numeric"
          className="h-full w-full min-w-0 flex-1 text-right text-sm font-bold tabular-nums"
          style={{ color: changed ? "var(--t-accent)" : "var(--t-text)", padding: "0 10px 0 4px", background: "transparent", border: "none", boxShadow: "none", minHeight: 0, borderRadius: 0, outline: "none" }}
          value={priceDraft ?? fmt(sale)}
          placeholder={line.unit_cost > 0 ? "Precio venta" : "Falta costo"}
          disabled={!(line.unit_cost > 0)}
          aria-label={`Precio de venta de ${line.name}`}
          onFocus={(e) => { setPriceDraft(e.currentTarget.value.replace(/\D/g, "")); const el = e.currentTarget; requestAnimationFrame(() => el.select()); }}
          onChange={(e) => setPriceDraft(e.target.value.replace(/\D/g, "").slice(0, 12))}
          onBlur={applyPrice}
          onKeyDown={(e) => { if (e.key === "Enter") applyPrice(); onKeyDown(e); }}
        />
      </label>
      <div className="mt-0.5 text-right text-[11px] leading-tight tabular-nums">
        {priceDraft !== null ? <span className="block" style={{ color: "var(--t-muted)" }}>Enter para calcular el %</span> : null}
        {priceNote ? <span className="block" style={{ color: "#f59e0b" }}>{priceNote}</span> : null}
        {fromOther ? <span className="block" style={{ color: "var(--t-muted)" }} title="Con «último costo», el precio se calcula con la factura más reciente del producto">% sobre {money(base)} (factura más nueva)</span> : null}
        {sale > 0 ? (
          today > 0 && today !== sale ? (
            <span className="block" style={{ color: sale > today ? "#10b981" : "#ef4444" }}>{sale > today ? "▲" : "▼"} hoy {money(today)}</span>
          ) : today > 0 ? <span className="block" style={{ color: "var(--t-muted)" }}>= hoy</span> : null
        ) : <span style={{ color: "var(--t-muted)" }}>{line.unit_cost > 0 ? "sin % todavía" : "falta el costo"}</span>}
      </div>
    </div>
  );
}

/** Comentario sutil del producto: «(“…”)»; un clic para escribirlo o editarlo. */
function LineNote({ value, onChange, name }: { value: string; onChange: (v: string) => void; name: string }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <input
        autoFocus
        maxLength={200}
        defaultValue={value}
        placeholder="COMENTARIO (OPCIONAL)"
        aria-label={`Comentario de ${name}`}
        className="mt-1 w-full rounded-lg border bg-transparent px-2 py-1 text-[11px] uppercase tracking-wide outline-none"
        style={{ borderColor: "var(--t-card-border)", color: "var(--t-text)" }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            if (e.key === "Enter") onChange(e.currentTarget.value.toUpperCase().trim());
            setEditing(false);
          }
        }}
        onBlur={(e) => {
          onChange(e.currentTarget.value.toUpperCase().trim());
          setEditing(false);
        }}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className="mt-0.5 block max-w-full truncate text-left text-[11px] uppercase tracking-wide transition hover:opacity-100"
      style={{ color: "var(--t-muted)", opacity: value ? 0.95 : 0.6 }}
      title={value ? "Editar comentario" : "Agregar un comentario a este producto"}
    >
      {value ? `(“${value}”)` : "+ comentario"}
    </button>
  );
}

/** «Cód. proveedor» de la línea: cómo llama el proveedor a este producto (ej. 88130 para el 529). */
function SupplierCode({ value, known, onChange, name }: { value?: string; known?: string; onChange: (v: string) => void; name: string }) {
  const [editing, setEditing] = useState(false);
  const shown = value ?? known ?? "";
  if (editing) {
    return (
      <input
        autoFocus
        maxLength={60}
        defaultValue={shown}
        placeholder="CÓDIGO DEL PROVEEDOR"
        aria-label={`Código del proveedor para ${name}`}
        className="mt-1 w-full rounded-lg border bg-transparent px-2 py-1 text-[11px] uppercase tracking-wide outline-none"
        style={{ borderColor: "var(--t-card-border)", color: "var(--t-text)" }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            if (e.key === "Enter") onChange(e.currentTarget.value.toUpperCase().trim());
            setEditing(false);
          }
        }}
        onBlur={(e) => {
          onChange(e.currentTarget.value.toUpperCase().trim());
          setEditing(false);
        }}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className="mt-0.5 block max-w-full truncate text-left text-[11px] uppercase tracking-wide transition hover:opacity-100"
      style={{ color: shown ? "var(--t-text)" : "var(--t-muted)", opacity: shown ? 0.9 : 0.6 }}
      title={shown ? "Código con que este proveedor llama al producto: el buscador lo encuentra por él" : "Anota cómo llama el proveedor a este producto: la próxima vez lo encuentras con ese código"}
    >
      {shown ? `🏷️ cód. proveedor: ${shown}` : "+ cód. proveedor"}
    </button>
  );
}

/** Debajo del costo: «▲ 18 % vs $25.000». En rojo si pasa del % de aviso. */
function CostChange({ cost, last, alertPct }: { cost: number; last?: LastCost; alertPct: number }) {
  if (!last) return <span className="mt-0.5 block text-right text-[10px]" style={{ color: "var(--t-muted)" }} title="Este producto no tiene compras registradas">primera compra</span>;
  const pct = costChangePct(cost, last);
  if (pct === null) return null;
  const when = last.at ? new Date(last.at).toLocaleDateString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
  const title = `Última compra: ${money(last.unit_cost)}${last.number ? ` · ingreso #${last.number}` : ""}${last.supplier ? ` · ${last.supplier}` : ""}${when ? ` · ${when}` : ""}`;
  if (Math.abs(pct) < 0.5) return <span className="mt-0.5 block text-right text-[10px]" style={{ color: "var(--t-muted)" }} title={title}>= última compra</span>;
  const big = Math.abs(pct) > alertPct;
  const color = big ? "#e5484d" : pct > 0 ? "#d97706" : "#10b981";
  return (
    <span className="mt-0.5 block text-right text-[10px] tabular-nums" style={{ color, fontWeight: big ? 800 : 600 }} title={title}>
      {pct > 0 ? "▲" : "▼"} {pctText(pct)} vs {money(last.unit_cost)}{big ? " ⚠️" : ""}
    </span>
  );
}

/**
 * Cómo se acomodan las líneas según el ANCHO DE LA LISTA (container queries), no el de la pantalla: con el menú
 * lateral abierto la tarjeta es mucho más angosta que la ventana y las 8 columnas se montaban unas sobre otras.
 *   · Angosta (celular): tarjeta con los campos de a dos.
 *   · Mediana: arriba el producto, el total y la ✕; abajo los campos en una fila, cada uno con su título.
 *   · Ancha: una fila tipo Excel con encabezado.
 * Áreas: p producto · w bodega destino · q cantidad · c costo · e descuento · t IVA · m % venta · s total · b en bodega · d diferencia · x quitar.
 * Las clases van completas (Tailwind solo genera las que lee escritas tal cual).
 */
const LINE_LAYOUT = {
  // Ingreso con «% venta».
  price: {
    row: "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] [grid-template-areas:'p_p_x'_'w_w_w'_'q_c_c'_'t_m_m'_'s_s_s'] @min-[640px]:grid-cols-[minmax(130px,1.3fr)_minmax(76px,0.8fr)_minmax(112px,1.1fr)_minmax(68px,0.6fr)_minmax(120px,1.2fr)_auto] @min-[640px]:[grid-template-areas:'p_p_p_p_s_x'_'w_q_c_t_m_m'] @min-[1100px]:grid-cols-[minmax(220px,2.2fr)_minmax(140px,1fr)_92px_136px_76px_150px_116px_36px] @min-[1100px]:[grid-template-areas:'p_w_q_c_t_m_s_x'] @min-[1100px]:gap-y-0",
    head: "hidden @min-[1100px]:grid @min-[1100px]:grid-cols-[minmax(220px,2.2fr)_minmax(140px,1fr)_92px_136px_76px_150px_116px_36px]",
    wideHide: "@min-[1100px]:hidden",
    showIndex: "hidden @min-[640px]:block",
    total: "flex items-baseline justify-between gap-2 @min-[640px]:block @min-[640px]:text-right @min-[1100px]:pt-2.5",
    remove: "@min-[1100px]:pt-1",
  },
  // Ingreso con «% venta» y «Desc.» (descuento por producto encendido).
  priceDisc: {
    row: "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] [grid-template-areas:'p_p_x'_'w_w_w'_'q_c_c'_'e_t_t'_'m_m_m'_'s_s_s'] @min-[640px]:grid-cols-[minmax(112px,1.2fr)_minmax(64px,0.7fr)_minmax(104px,1fr)_minmax(64px,0.6fr)_minmax(60px,0.6fr)_minmax(112px,1.2fr)_auto] @min-[640px]:[grid-template-areas:'p_p_p_p_p_s_x'_'w_q_c_e_t_m_m'] @min-[1180px]:grid-cols-[minmax(220px,2.2fr)_minmax(140px,1fr)_92px_136px_84px_76px_150px_116px_36px] @min-[1180px]:[grid-template-areas:'p_w_q_c_e_t_m_s_x'] @min-[1180px]:gap-y-0",
    head: "hidden @min-[1180px]:grid @min-[1180px]:grid-cols-[minmax(220px,2.2fr)_minmax(140px,1fr)_92px_136px_84px_76px_150px_116px_36px]",
    wideHide: "@min-[1180px]:hidden",
    showIndex: "hidden @min-[640px]:block",
    total: "flex items-baseline justify-between gap-2 @min-[640px]:block @min-[640px]:text-right @min-[1180px]:pt-2.5",
    remove: "@min-[1180px]:pt-1",
  },
  // Ingreso sin «% venta» (sin permiso de precios).
  purchase: {
    row: "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] [grid-template-areas:'p_p_x'_'w_w_w'_'q_c_c'_'t_s_s'] @min-[640px]:grid-cols-[minmax(140px,1.4fr)_minmax(76px,0.8fr)_minmax(112px,1.1fr)_minmax(68px,0.6fr)_auto] @min-[640px]:[grid-template-areas:'p_p_s_s_x'_'w_q_c_t_t'] @min-[940px]:grid-cols-[minmax(220px,2.4fr)_minmax(140px,1.1fr)_92px_136px_76px_116px_36px] @min-[940px]:[grid-template-areas:'p_w_q_c_t_s_x'] @min-[940px]:gap-y-0",
    head: "hidden @min-[940px]:grid @min-[940px]:grid-cols-[minmax(220px,2.4fr)_minmax(140px,1.1fr)_92px_136px_76px_116px_36px]",
    wideHide: "@min-[940px]:hidden",
    showIndex: "hidden @min-[640px]:block",
    total: "text-right @min-[940px]:pt-2.5",
    remove: "@min-[940px]:pt-1",
  },
  // Ingreso sin «% venta» y con «Desc.».
  purchaseDisc: {
    row: "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] [grid-template-areas:'p_p_x'_'w_w_w'_'q_c_c'_'e_t_t'_'s_s_s'] @min-[640px]:grid-cols-[minmax(130px,1.3fr)_minmax(70px,0.7fr)_minmax(108px,1fr)_minmax(64px,0.6fr)_minmax(64px,0.6fr)_auto] @min-[640px]:[grid-template-areas:'p_p_p_s_s_x'_'w_q_c_e_t_t'] @min-[1020px]:grid-cols-[minmax(220px,2.4fr)_minmax(140px,1.1fr)_92px_136px_84px_76px_116px_36px] @min-[1020px]:[grid-template-areas:'p_w_q_c_e_t_s_x'] @min-[1020px]:gap-y-0",
    head: "hidden @min-[1020px]:grid @min-[1020px]:grid-cols-[minmax(220px,2.4fr)_minmax(140px,1.1fr)_92px_136px_84px_76px_116px_36px]",
    wideHide: "@min-[1020px]:hidden",
    showIndex: "hidden @min-[640px]:block",
    total: "text-right @min-[1020px]:pt-2.5",
    remove: "@min-[1020px]:pt-1",
  },
  // Conteo / ajuste.
  adjust: {
    row: "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] [grid-template-areas:'p_p_p_x'_'q_b_d_d'] @min-[620px]:grid-cols-[minmax(0,2.4fr)_96px_120px_96px_36px] @min-[620px]:[grid-template-areas:'p_q_b_d_x'] @min-[620px]:gap-y-0",
    head: "hidden @min-[620px]:grid @min-[620px]:grid-cols-[minmax(0,2.4fr)_96px_120px_96px_36px]",
    wideHide: "@min-[620px]:hidden",
    showIndex: "hidden @min-[620px]:block",
    total: "text-right @min-[620px]:pt-2.5",
    remove: "@min-[620px]:pt-1",
  },
} as const;

export type LineEditorHandle = { openPicker: () => void };

type ActiveState = { active: boolean; auto: boolean };

/** Si los productos de la lista están activos. Solo se consulta lo que no se sabe (lo elegido en el buscador ya lo trae). */
function useActiveStatus(storeId: string, ids: string[], enabled: boolean) {
  const [map, setMap] = useState<Record<string, ActiveState>>({});
  const missing = enabled ? [...new Set(ids)].filter((id) => !(id in map)).sort().join(",") : "";
  useEffect(() => {
    if (!missing) return;
    let alive = true;
    void (async () => {
      const list = missing.split(",");
      const next: Record<string, ActiveState> = {};
      for (let i = 0; i < list.length; i += 150) {
        const { data, error } = await supabaseBrowser().from("products").select("id,active,auto_inactive").eq("store_id", storeId).in("id", list.slice(i, i + 150));
        if (error) return;
        for (const r of (data ?? []) as Array<{ id: string; active: boolean | null; auto_inactive: boolean | null }>) {
          next[r.id] = { active: r.active !== false, auto: Boolean(r.auto_inactive) };
        }
      }
      // Lo que no volvió (borrado o sin acceso) se da por activo para no preguntar en bucle.
      for (const id of list) next[id] ??= { active: true, auto: false };
      if (alive) setMap((cur) => ({ ...cur, ...next }));
    })();
    return () => { alive = false; };
  }, [missing, storeId]);
  return [map, setMap] as const;
}

type Col = "qty" | "cost" | "disc" | "tax" | "markup";

export function LineEditor({
  storeId,
  lines,
  onChange,
  mode,
  warehouseId,
  warehouses,
  lineExtra,
  editorRef,
  pricing,
  onCreateProduct,
  canEditProducts,
  supplierId,
  editingPurchaseId,
  discount,
  showDisc = false,
}: {
  /** Ingresos: descuento a toda la factura (baja el costo real de cada producto). */
  discount?: GeneralDiscount | null;
  /** Ingresos: casilla «Desc. %» en cada producto. */
  showDisc?: boolean;
  /** Ingresos: proveedor elegido (para mostrar los códigos que ya se le conocen). */
  supplierId?: string | null;
  /** Ingresos: al editar uno, se compara el costo con la compra anterior a esa. */
  editingPurchaseId?: string | null;
  /** Crear un producto nuevo desde la búsqueda (solo en ingresos). */
  onCreateProduct?: (name: string) => void;
  /** Puede activar/inactivar (permiso de Productos). En ingresos también abre el editor rápido de cada producto. */
  canEditProducts?: boolean;
  storeId: string;
  /** Si viene, cada producto tiene su «% venta» (solo en ingresos y con permiso de precios). */
  pricing?: PurchasePricing | null;
  lineExtra?: (line: Line) => ReactNode;
  lines: Line[];
  onChange: (lines: Line[]) => void;
  mode: "purchase" | "adjust";
  /** Adjust: bodega contada. Purchase: bodega sugerida para productos nuevos. */
  warehouseId: string;
  warehouses?: Warehouse[];
  /** Permite abrir la ventana de "Agregar producto" desde fuera (p. ej. una barra fija). */
  editorRef?: Ref<LineEditorHandle>;
}) {
  const isPurchase = mode === "purchase";
  const lineThumbs = useThumbs(lines.map((l) => l.product_id));
  const searchRef = useRef<HTMLInputElement>(null);
  const cells = useRef(new Map<string, HTMLInputElement>());
  const pendingFocus = useRef<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [flashId, setFlashId] = useState<string | null>(null);
  const addedQty = Object.fromEntries(lines.map((l) => [l.product_id, l.qty]));
  const withPrice = isPurchase && Boolean(pricing);
  const withDisc = isPurchase && showDisc;
  const cols: Col[] = isPurchase ? ["qty", "cost", ...(withDisc ? ["disc" as const] : []), "tax", ...(withPrice ? ["markup" as const] : [])] : ["qty"];
  // Costo real de cada producto: con su descuento y el de toda la factura (es el que entra al inventario).
  const factor = isPurchase ? generalFactor(lines, discount) : 1;

  useImperativeHandle(editorRef, () => ({ openPicker: () => setModalOpen(true) }), []);

  // También se agregan productos inactivos (ingresos: «volvió a llegar»; conteo: está en la bodega) y se pueden activar aquí mismo.
  const [status, setStatus] = useActiveStatus(storeId, lines.map((l) => l.product_id), true);
  const [activating, setActivating] = useState<string | null>(null);
  const manualOff = lines.filter((l) => status[l.product_id] && !status[l.product_id].active && !status[l.product_id].auto);
  const autoOff = isPurchase ? lines.filter((l) => status[l.product_id] && !status[l.product_id].active && status[l.product_id].auto) : [];
  async function activate(ids: string[], key: string) {
    setActivating(key);
    const { done, error } = await activateProducts(storeId, ids);
    setActivating(null);
    if (done.length) setStatus((cur) => ({ ...cur, ...Object.fromEntries(done.map((id) => [id, { active: true, auto: false }])) }));
    if (error && !done.length) return void toast("No se pudo activar", "error", error);
    // Una sola ventanita a la vez: si faltaron algunos, se avisa eso (sin «Deshacer»).
    if (error) return void toast(`Se activaron ${done.length} de ${ids.length}`, "warning", error);
    const one = done.length === 1 ? latest.current.find((l) => l.product_id === done[0])?.name : null;
    undoToast(one ? `✅ Activaste «${one}»: ya se vende y sale en los catálogos` : `✅ Activaste ${done.length} productos: ya se venden y salen en los catálogos`, async () => {
      const back = await activateProducts(storeId, done, false);
      if (back.done.length) setStatus((cur) => ({ ...cur, ...Object.fromEntries(back.done.map((id) => [id, { active: false, auto: false }])) }));
    }, 6000);
  }

  // Códigos que ya se le conocen a este proveedor (producto → código), para mostrarlos en cada línea.
  const [knownCodes, setKnownCodes] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!isPurchase || !supplierId) { const t = window.setTimeout(() => setKnownCodes({}), 0); return () => window.clearTimeout(t); }
    let alive = true;
    void supabaseBrowser().rpc("erp_supplier_codes", { p_store: storeId, p_supplier: supplierId }).then(({ data }) => {
      const d = data as { ok?: boolean; items?: Array<{ product_id: string; code: string }> } | null;
      if (!alive) return;
      setKnownCodes(d?.ok ? Object.fromEntries((d.items ?? []).map((r) => [r.product_id, r.code])) : {});
    });
    return () => { alive = false; };
  }, [isPurchase, supplierId, storeId]);

  // Costo de la última compra de cada producto (para «▲ 18 % vs $25.000»).
  const [lastCosts, setLastCosts] = useState<{ alertPct: number; canConfig: boolean; items: Record<string, LastCost>; asked: Set<string> }>({ alertPct: 20, canConfig: false, items: {}, asked: new Set() });
  const costKey = isPurchase ? [...new Set(lines.map((l) => l.product_id))].filter((id) => !lastCosts.asked.has(id)).sort().join(",") : "";
  useEffect(() => {
    if (!costKey) return;
    let alive = true;
    const ids = costKey.split(",");
    void loadLastCosts(storeId, ids, editingPurchaseId).then((r) => {
      if (!alive) return;
      setLastCosts((cur) => ({
        alertPct: r?.alertPct ?? cur.alertPct, canConfig: r?.canConfig ?? cur.canConfig,
        items: { ...cur.items, ...(r?.items ?? {}) }, asked: new Set([...cur.asked, ...ids]),
      }));
    });
    return () => { alive = false; };
  }, [costKey, storeId, editingPurchaseId]);
  const showCostChange = isPurchase && lastCosts.asked.size > 0;
  async function configAlert() {
    const r = await Swal.fire({
      title: "Aviso de cambio de costo", input: "number", inputValue: String(lastCosts.alertPct),
      inputAttributes: { min: "1", max: "500", step: "1" },
      text: "Si el costo sube o baja más que este % frente a la última compra, se marca en rojo y al registrar se pide confirmar.",
      showCancelButton: true, confirmButtonText: "Guardar", cancelButtonText: "Cancelar",
      background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6",
    });
    if (!r.isConfirmed) return;
    const { data, error } = await supabaseBrowser().rpc("erp_purchase_settings_set", { p_store: storeId, p_cost_alert_pct: Number(r.value) });
    const d = data as { ok?: boolean; alert_pct?: number; message?: string } | null;
    if (error || !d?.ok) return void toast("No se guardó", "error", d?.message ?? (error ? errorMessage(error) : undefined));
    setLastCosts((cur) => ({ ...cur, alertPct: Number(d.alert_pct) }));
    void toast(`Listo: avisa desde ${Number(d.alert_pct)} %`);
  }

  /** Desde el editor rápido: activo ↔ inactivo, de una vez y con «Deshacer». */
  async function toggleOne(id: string) {
    if (status[id] && !status[id].active) return void activate([id], id);
    setActivating(id);
    const { done, error } = await activateProducts(storeId, [id], false);
    setActivating(null);
    if (!done.length) return void toast("No se pudo inactivar", "error", error ?? undefined);
    setStatus((cur) => ({ ...cur, [id]: { active: false, auto: false } }));
    const name = lines.find((l) => l.product_id === id)?.name ?? "el producto";
    undoToast(`🙈 Inactivaste «${name}»: las unidades entran igual, pero no se vende ni sale en los catálogos`, async () => {
      const back = await activateProducts(storeId, [id]);
      if (back.done.length) setStatus((cur) => ({ ...cur, [id]: { active: true, auto: false } }));
    }, 6000);
  }

  // Editor rápido (foto, nombre, código de barras, categorías, descripción) sin salir del ingreso.
  const [quickId, setQuickId] = useState<string | null>(null);
  const [cats, setCats] = useState<PickerCategory[] | null>(null);
  const [thumbFix, setThumbFix] = useState<Record<string, string | null>>({});
  async function openQuick(id: string) {
    setQuickId(id);
    if (cats) return;
    const { data } = await supabaseBrowser().from("product_categories").select("id,name,active").eq("store_id", storeId).order("name");
    setCats(((data ?? []) as Array<{ id: string; name: string; active: boolean | null }>).filter((c) => c.active !== false).map(({ id: cid, name }) => ({ id: cid, name })));
  }
  async function afterQuickSave(id: string) {
    const { data } = await supabaseBrowser().from("products").select("name,sku,image_url").eq("id", id).eq("store_id", storeId).maybeSingle();
    if (!data) return;
    const row = data as { name: string; sku: string | null; image_url: string | null };
    setThumbFix((cur) => ({ ...cur, [id]: row.image_url }));
    onChange(latest.current.map((l) => (l.product_id === id ? { ...l, name: row.name, sku: row.sku } : l)));
  }

  function cellRef(productId: string, col: Col) {
    return (el: HTMLInputElement | null) => {
      const key = `${productId}:${col}`;
      if (el) cells.current.set(key, el);
      else cells.current.delete(key);
    };
  }

  function focusCell(productId: string, col: Col) {
    const el = cells.current.get(`${productId}:${col}`);
    if (!el) return false;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    return true;
  }

  // Tras agregar un producto, el cursor queda listo en su cantidad.
  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    if (focusCell(id, "qty")) {
      pendingFocus.current = null;
      setFlashId(id);
      const timer = window.setTimeout(() => setFlashId((cur) => (cur === id ? null : cur)), 1400);
      return () => window.clearTimeout(timer);
    }
  }, [lines]);

  // Producto nuevo: se agrega una línea. Si ya estaba, NO se suma nada: se lleva el cursor a su cantidad
  // (resaltada) para que la cambies tú. En el conteo (ajuste) se pregunta cuántas más encontraste y se suman:
  // así se cuenta en desorden, por donde vayas, sin unir las cantidades a mano.
  function addHit(hit: ProductHit) {
    const exists = lines.some((l) => l.product_id === hit.id);
    if (exists && !isPurchase) return void addMoreCounted(hit);
    if (typeof hit.active === "boolean") {
      setStatus((cur) => ({ ...cur, [hit.id]: { active: hit.active !== false, auto: Boolean(hit.auto_inactive) } }));
    }
    // Conteo: si está inactivo a mano, se avisa y se ofrece activarlo antes de contarlo.
    if (!exists && !isPurchase && isManualInactive(hit)) return void addInactiveCounted(hit);
    pendingFocus.current = hit.id;
    if (isPurchase && typeof hit.active === "boolean") {
      setStatus((cur) => ({ ...cur, [hit.id]: { active: hit.active !== false, auto: Boolean(hit.auto_inactive) } }));
    }
    if (!exists) {
      onChange([...lines, lineFromHit(hit, mode, warehouseId)]);
      return;
    }
    if (focusCell(hit.id, "qty")) {
      pendingFocus.current = null;
      cells.current.get(`${hit.id}:qty`)?.select();
      setFlashId(hit.id);
      window.setTimeout(() => setFlashId((cur) => (cur === hit.id ? null : cur)), 1400);
    }
  }

  function flashQty(id: string, select = false) {
    if (!focusCell(id, "qty")) return;
    if (select) cells.current.get(`${id}:qty`)?.select();
    setFlashId(id);
    window.setTimeout(() => setFlashId((cur) => (cur === id ? null : cur)), 1400);
  }

  /** Conteo: el producto está inactivo → ¿activarlo y contarlo, o contarlo así? */
  async function addInactiveCounted(hit: ProductHit) {
    const name = hit.name.replace(/[<>&]/g, "");
    const r = await Swal.fire({
      icon: "warning",
      title: "Este producto está inactivo",
      html: `<b>${name}</b><br/>No se vende ni sale en los catálogos.${canEditProducts ? " ¿Quieres activarlo?" : "<br/><small>Para activarlo se necesita el permiso de Productos: pídeselo a quien lo tenga.</small>"}<br/><br/><small>Puedes contarlo igual: el conteo se ajusta aunque siga inactivo.</small>`,
      showConfirmButton: Boolean(canEditProducts), showDenyButton: true, showCancelButton: true,
      confirmButtonText: "✅ Activar y contar", denyButtonText: canEditProducts ? "Contar sin activar" : "Contarlo igual", cancelButtonText: "Cancelar",
      background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#10b981", denyButtonColor: "#64748b",
    });
    if (!r.isConfirmed && !r.isDenied) return;
    if (latest.current.some((l) => l.product_id === hit.id)) return flashQty(hit.id, true);
    pendingFocus.current = hit.id;
    onChange([...latest.current, lineFromHit(hit, mode, warehouseId)]);
    if (r.isConfirmed) void activate([hit.id], hit.id);
  }

  /** Conteo: el producto ya está → «¿cuántas más encontraste?» y se suman a lo contado. */
  async function addMoreCounted(hit: ProductHit) {
    const line = latest.current.find((l) => l.product_id === hit.id);
    if (!line) return;
    const r = await Swal.fire({
      title: "Ya está en la lista",
      html: `<b>${hit.name.replace(/[<>&]/g, "")}</b><br/>Llevas <b>${line.qty}</b> contadas. ¿Cuántas más encontraste?`,
      input: "number", inputValue: "", inputPlaceholder: "Ej. 3",
      inputAttributes: { min: "0", step: "1", inputmode: "numeric" },
      showCancelButton: true, showDenyButton: true,
      confirmButtonText: "➕ Sumar", denyButtonText: "Cambiar el total", cancelButtonText: "Cancelar",
      background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#16a34a", denyButtonColor: "#8b5cf6",
      inputValidator: (v) => {
        const n = Number(v);
        return v === "" || !Number.isFinite(n) || n <= 0 || !Number.isInteger(n) ? "Escribe cuántas más (un número entero mayor que 0)." : null;
      },
    });
    if (r.isDenied) return flashQty(hit.id, true);
    if (!r.isConfirmed) return;
    const more = Number(r.value);
    const cur = latest.current.find((l) => l.product_id === hit.id);
    if (!cur) return;
    const next = cur.qty + more;
    onChange(latest.current.map((l) => (l.product_id === hit.id ? { ...l, qty: next } : l)));
    void toast(`Sumaste ${more}: «${hit.name}» ahora tiene ${next}`);
    window.setTimeout(() => flashQty(hit.id), 60);
  }

  function patch(index: number, change: Partial<Line>) {
    onChange(lines.map((line, i) => (i === index ? { ...line, ...change } : line)));
  }

  // Quitar no pregunta: se puede deshacer unos segundos (vuelve a su lugar con lo que tenía).
  const latest = useRef(lines);
  useEffect(() => { latest.current = lines; }, [lines]);
  function remove(index: number) {
    const gone = lines[index];
    onChange(lines.filter((_, i) => i !== index));
    if (gone) undoToast(`Quitaste «${gone.name}»`, () => {
      if (latest.current.some((l) => l.product_id === gone.product_id)) return;
      onChange(reinsert(latest.current, gone, index));
    });
  }

  function onCellKey(index: number, col: Col) {
    return (e: KeyboardEvent<HTMLElement>) => {
      const line = lines[index];
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const target = lines[index + (e.key === "ArrowDown" ? 1 : -1)];
        if (target) {
          e.preventDefault();
          focusCell(target.product_id, col);
        }
        return;
      }
      if (e.key !== "Enter") return;
      e.preventDefault();
      const nextCol = cols[cols.indexOf(col) + 1];
      if (nextCol) {
        focusCell(line.product_id, nextCol);
        return;
      }
      const nextLine = lines[index + 1];
      if (nextLine) focusCell(nextLine.product_id, cols[0]);
      else setModalOpen(true);
    };
  }

  const sums = purchaseTotals(lines, discount);
  const activeWarehouses = (warehouses ?? []).filter((w) => w.active);
  const L = withPrice ? (withDisc ? LINE_LAYOUT.priceDisc : LINE_LAYOUT.price) : isPurchase ? (withDisc ? LINE_LAYOUT.purchaseDisc : LINE_LAYOUT.purchase) : LINE_LAYOUT.adjust;
  const label = `mb-1 block text-[11px] font-semibold uppercase tracking-wide ${L.wideHide}`;

  return (
    <div className="space-y-3">
      <ProductPicker
        storeId={storeId}
        warehouseId={isPurchase ? null : warehouseId}
        addedQty={addedQty}
        addedHint={isPurchase ? undefined : "Elegir para sumar más"}
        includeInactive
        inputRef={searchRef}
        placeholder={lines.length ? "🔎 Buscar otro producto (nombre, SKU o código de barras)…" : "🔎 Busca el primer producto: nombre, SKU o código de barras…"}
        onPick={addHit}
      />

      {lines.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--t-muted)" }}>
          Busca y elige un producto: el cursor pasa directo a la <b>cantidad</b>. Escribe y presiona <b>Enter</b> para seguir con el costo, el IVA y el siguiente producto.
        </p>
      ) : (
        <div className="space-y-2">
          {manualOff.length ? (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border p-3 text-sm"
              style={{ borderColor: "color-mix(in oklab, #e5484d 40%, var(--t-card-border))", background: "color-mix(in oklab, #e5484d 7%, transparent)" }}>
              <span className="text-lg" aria-hidden>🙈</span>
              <span className="min-w-0 flex-1">
                <b>{manualOff.length === 1 ? `«${manualOff[0].name}» está inactivo` : `${manualOff.length} productos de ${isPurchase ? "esta factura" : "este conteo"} están inactivos`}.</b>{" "}
                <span style={{ color: "var(--t-muted)" }}>
                  {isPurchase ? "Las unidades entran igual al inventario" : "El conteo se ajusta igual"}, pero no se {manualOff.length === 1 ? "vende ni sale" : "venden ni salen"} en los catálogos hasta que {manualOff.length === 1 ? "lo actives" : "los actives"}.
                  {canEditProducts ? "" : " Pídele a alguien con permiso de Productos que los active."}
                </span>
              </span>
              {canEditProducts ? (
                <button type="button" disabled={Boolean(activating)} onClick={() => void activate(manualOff.map((l) => l.product_id), "all")}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-black text-white disabled:opacity-60"
                  style={{ background: "linear-gradient(135deg,#10b981,#0ea5e9)" }}>
                  {activating === "all" ? "Activando…" : manualOff.length === 1 ? "✅ Activarlo" : `✅ Activar los ${manualOff.length}`}
                </button>
              ) : null}
            </div>
          ) : null}
          {autoOff.length ? (
            <p className="rounded-2xl border px-3 py-2 text-xs" style={{ borderColor: "color-mix(in oklab, #0ea5e9 35%, var(--t-card-border))", color: "var(--t-muted)" }}>
              💤 {autoOff.length === 1 ? `«${autoOff[0].name}» se apagó solo` : `${autoOff.length} productos se apagaron solos`} por quedarse sin unidades: <b style={{ color: "var(--t-text)" }}>se {autoOff.length === 1 ? "activa" : "activan"} solos al registrar el ingreso</b>.
            </p>
          ) : null}
          {showCostChange ? (
            <p className="flex flex-wrap items-center justify-end gap-2 text-[11px]" style={{ color: "var(--t-muted)" }}>
              Debajo de cada costo: cuánto cambió frente a la última compra. En rojo ⚠️ si pasa del {lastCosts.alertPct} % (se confirma al registrar).
              {lastCosts.canConfig ? (
                <button type="button" onClick={() => void configAlert()} className="rounded-full border px-2 py-0.5 font-bold" style={{ borderColor: "var(--t-card-border)", color: "var(--t-text)" }}>
                  ⚙️ Cambiar %
                </button>
              ) : null}
            </p>
          ) : null}
          {/* @container: las líneas se acomodan al ancho de esta lista (LINE_LAYOUT). */}
          <div className="@container space-y-2">
          <div
            className={`gap-x-3 rounded-xl px-3 py-2 text-[11px] font-semibold uppercase tracking-wide ${L.head}`}
            style={{ color: "var(--t-muted)", background: "color-mix(in oklab, var(--t-card-bg) 60%, transparent)" }}
          >
            <span className="pl-7">Producto</span>
            {isPurchase ? <span>Bodega destino</span> : null}
            <span className="text-right">{isPurchase ? "Cantidad" : "Contado"}</span>
            {isPurchase ? <span className="text-right">Costo unit.</span> : <span className="text-right">En bodega</span>}
            {withDisc ? <span className="text-right" title="% de descuento del proveedor en este producto">Desc.</span> : null}
            {isPurchase ? <span className="text-right">IVA</span> : null}
            {withPrice ? <span className="text-right" title="% de ganancia para los 5 precios">% venta</span> : null}
            <span className="text-right">{isPurchase ? "Total" : "Diferencia"}</span>
            <span />
          </div>
          <AnimatePresence initial={false}>
            {lines.map((line, index) => {
              const diff = line.qty - line.current;
              const flash = flashId === line.product_id;
              const net = isPurchase ? netUnitCost(line, factor) : line.unit_cost;
              const discounted = isPurchase && line.unit_cost > 0 && Math.abs(net - line.unit_cost) >= 0.005;
              return (
                <motion.div
                  key={line.product_id}
                  layout="position"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: 24, transition: { duration: 0.15 } }}
                  className={`grid items-start gap-x-3 gap-y-2.5 rounded-2xl border p-3 transition-colors duration-500 ${L.row}`}
                  style={{
                    borderColor: flash ? "color-mix(in oklab, #22c55e 55%, transparent)" : "var(--t-card-border)",
                    background: flash ? "color-mix(in oklab, #22c55e 10%, transparent)" : "color-mix(in oklab, var(--t-card-bg) 55%, transparent)",
                  }}
                >
                  <div className="flex min-w-0 items-start gap-2 [grid-area:p]">
                    <span className={`${L.showIndex} w-5 shrink-0 pt-3 text-center text-xs tabular-nums`} style={{ color: "var(--t-muted)" }}>{index + 1}</span>
                    <Thumb src={line.product_id in thumbFix ? thumbFix[line.product_id] : lineThumbs[line.product_id]} size={44} zoom alt={line.name} />
                    <div className="min-w-0 flex-1">
                      {canEditProducts ? (
                        <button type="button" onClick={() => void openQuick(line.product_id)}
                          className="block w-full text-left text-sm font-semibold leading-snug decoration-dotted underline-offset-4 hover:text-brand hover:underline"
                          title={`${line.name} · Toca para editar rápido (foto, nombre, código de barras, categorías y descripción)`}>
                          <span className="line-clamp-2 wrap-anywhere">{line.name}</span>
                        </button>
                      ) : <div className="line-clamp-2 text-sm font-semibold leading-snug wrap-anywhere" title={line.name}>{line.name}</div>}
                      {line.sku ? <div className="truncate text-xs" style={{ color: "var(--t-muted)" }}>{line.sku}</div> : null}
                      {status[line.product_id] && !status[line.product_id].active && (isPurchase || !status[line.product_id].auto) ? (
                        status[line.product_id].auto ? (
                          <div className="text-[11px] font-bold" style={{ color: "#0ea5e9" }} title="Se apagó solo al quedarse sin unidades">💤 Se activa solo al registrar</div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold" style={{ color: "#e5484d" }}>
                            🙈 Inactivo
                            {canEditProducts ? (
                              <button type="button" disabled={Boolean(activating)} onClick={() => void activate([line.product_id], line.product_id)}
                                className="rounded-full border px-2 py-px font-black disabled:opacity-60"
                                style={{ borderColor: "color-mix(in oklab, #10b981 45%, var(--t-card-border))", color: "#10b981" }}
                                title="Volver a vender y mostrar en los catálogos (se aplica ya)">
                                {activating === line.product_id ? "…" : "Activar"}
                              </button>
                            ) : null}
                          </div>
                        )
                      ) : null}
                      {isPurchase ? (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <LineNote value={line.note ?? ""} name={line.name} onChange={(v) => patch(index, { note: v })} />
                          {supplierId ? (
                            <SupplierCode value={line.supplier_code} known={knownCodes[line.product_id]} name={line.name}
                              onChange={(v) => patch(index, { supplier_code: v })} />
                          ) : null}
                          {canEditProducts ? (
                            <button type="button" onClick={() => void openQuick(line.product_id)}
                              className="mt-0.5 whitespace-nowrap text-[11px] font-bold uppercase tracking-wide transition hover:brightness-125" style={{ color: "var(--t-accent)" }}
                              title="Editor rápido: foto, nombre, código de barras, categorías, descripción y activo">
                              ⚡ Editar rápido
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                      {lineExtra ? lineExtra(line) : null}
                    </div>
                  </div>
                  {isPurchase ? (
                    <div className="min-w-0 [grid-area:w]">
                      <span className={label} style={{ color: "var(--t-muted)" }}>Bodega destino</span>
                      <select
                        className={inputClass}
                        style={inputStyle}
                        value={line.warehouse_id}
                        onChange={(e) => patch(index, { warehouse_id: e.target.value })}
                        aria-label={`Bodega destino de ${line.name}`}
                      >
                        {activeWarehouses.map((w) => (
                          <option key={w.id} value={w.id}>{w.kind === "point" ? "📍 " : "🏬 "}{w.name}</option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  <div className="min-w-0 [grid-area:q]">
                    <span className={label} style={{ color: "var(--t-muted)" }}>{isPurchase ? "Cantidad" : "Contado"}</span>
                    <CellNumber
                      ariaLabel={`Cantidad de ${line.name}`}
                      value={line.qty}
                      min={0}
                      max={1000000}
                      inputRef={cellRef(line.product_id, "qty")}
                      onKeyDown={onCellKey(index, "qty")}
                      onValue={(v) => patch(index, { qty: v })}
                    />
                  </div>
                  {isPurchase ? (
                    <div className="min-w-0 [grid-area:c]">
                      <span className={label} style={{ color: "var(--t-muted)" }}>Costo unit.</span>
                      <div onKeyDown={onCellKey(index, "cost")} ref={(el) => cellRef(line.product_id, "cost")(el?.querySelector("input") ?? null)}>
                        <MoneyInput
                          className={`${inputClass} text-right`}
                          style={inputStyle}
                          ariaLabel={`Costo unitario de ${line.name}`}
                          value={line.unit_cost}
                          onValueChange={(v) => patch(index, { unit_cost: v ?? 0 })}
                        />
                      </div>
                      {discounted ? (
                        <span className="mt-0.5 block text-right text-[10px] font-bold tabular-nums" style={{ color: "var(--t-accent)" }}
                          title="Con los descuentos: es el costo que entra al inventario y a la cuenta por pagar">
                          con desc. {money(net)}
                        </span>
                      ) : null}
                      {showCostChange && lastCosts.asked.has(line.product_id) ? (
                        <CostChange cost={net} last={lastCosts.items[line.product_id]} alertPct={lastCosts.alertPct} />
                      ) : null}
                    </div>
                  ) : (
                    <div className={`text-sm tabular-nums [grid-area:b] ${L.total}`}>
                      <span className={label} style={{ color: "var(--t-muted)" }}>En bodega</span>
                      {line.current}
                    </div>
                  )}
                  {withDisc ? (
                    <div className="min-w-0 [grid-area:e]">
                      <span className={label} style={{ color: "var(--t-muted)" }}>Desc.</span>
                      <CellNumber
                        ariaLabel={`Descuento de ${line.name}`}
                        value={line.disc ?? 0}
                        decimals
                        min={0}
                        max={100}
                        suffix="%"
                        inputRef={cellRef(line.product_id, "disc")}
                        onKeyDown={onCellKey(index, "disc")}
                        onValue={(v) => patch(index, { disc: clampPct(v) })}
                      />
                    </div>
                  ) : null}
                  {isPurchase ? (
                    <div className="min-w-0 [grid-area:t]">
                      <span className={label} style={{ color: "var(--t-muted)" }}>IVA</span>
                      <CellNumber
                        ariaLabel={`IVA de ${line.name}`}
                        value={line.tax_rate}
                        decimals
                        min={0}
                        max={100}
                        suffix="%"
                        inputRef={cellRef(line.product_id, "tax")}
                        onKeyDown={onCellKey(index, "tax")}
                        onValue={(v) => patch(index, { tax_rate: v })}
                      />
                    </div>
                  ) : null}
                  {withPrice && pricing ? (
                    <div className="min-w-0 [grid-area:m]">
                      <span className={label} style={{ color: "var(--t-muted)" }} title="% de ganancia para los 5 precios">% venta</span>
                      <MarkupCell
                        line={discounted ? { ...line, unit_cost: net } : line}
                        pricing={pricing}
                        inputRef={cellRef(line.product_id, "markup")}
                        onKeyDown={onCellKey(index, "markup")}
                        onValue={(v) => patch(index, { markup: v })}
                      />
                    </div>
                  ) : null}
                  {isPurchase ? (
                    <div className={`min-w-0 [grid-area:s] ${L.total}`}>
                      <span className={label} style={{ color: "var(--t-muted)" }}>Total</span>
                      {clampPct(line.disc) > 0 ? (
                        <span className="mr-1 whitespace-nowrap text-[11px] tabular-nums line-through @min-[640px]:mr-0 @min-[640px]:block" style={{ color: "var(--t-muted)" }}>
                          {money(line.qty * line.unit_cost * (1 + line.tax_rate / 100))}
                        </span>
                      ) : null}
                      <span className="whitespace-nowrap text-sm font-bold tabular-nums">{money(line.qty * afterLineDisc(line) * (1 + line.tax_rate / 100))}</span>
                    </div>
                  ) : (
                    <div className={`[grid-area:d] ${L.total}`} style={{ color: diff === 0 ? "var(--t-muted)" : diff > 0 ? "#10b981" : "#ef4444", fontWeight: 700 }}>
                      <span className={label} style={{ color: "var(--t-muted)" }}>Diferencia</span>
                      {diff > 0 ? `+${diff}` : diff}
                    </div>
                  )}
                  <div className={`flex justify-end [grid-area:x] ${L.remove}`}>
                    <button
                      type="button"
                      onClick={() => remove(index)}
                      className="grid h-8 w-8 place-items-center rounded-full border text-xs transition hover:brightness-125"
                      style={{ borderColor: "color-mix(in oklab, #ef4444 40%, transparent)", color: "#ef4444" }}
                      title="Quitar"
                      aria-label={`Quitar ${line.name}`}
                    >
                      ✕
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
          </div>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="group flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-3 text-sm font-semibold transition hover:-translate-y-0.5"
            style={{ borderColor: "color-mix(in oklab, var(--t-accent) 45%, var(--t-card-border))", color: "var(--t-accent)" }}
          >
            <span className="grid h-7 w-7 place-items-center rounded-full text-base transition group-hover:scale-110" style={{ background: "color-mix(in oklab, var(--t-accent) 16%, transparent)" }}>＋</span>
            Agregar otro producto
          </button>

          {isPurchase ? (
            <p className="text-right text-sm" style={{ color: "var(--t-muted)" }}>
              {lines.length} producto{lines.length === 1 ? "" : "s"} · {lines.reduce((s, l) => s + l.qty, 0)} und. · {sums.discount >= 0.5 ? <>Antes de descuentos {money(sums.gross)} · <b style={{ color: "#10b981" }}>Descuentos −{money(sums.discount)}</b> · </> : null}Total factura (con IVA){" "}
              <b className="text-base" style={{ color: "var(--t-text)" }}>{money(sums.total)}</b>
            </p>
          ) : null}
        </div>
      )}

      {quickId && cats ? (
        <QuickEdit storeId={storeId} productId={quickId} categories={cats}
          active={status[quickId]?.active ?? true} canToggle={Boolean(canEditProducts)} toggling={activating === quickId}
          onToggleActive={() => void toggleOne(quickId)}
          onClose={() => setQuickId(null)} onSaved={() => void afterQuickSave(quickId)}
          onOpenFull={() => window.open(`/dashboard/products/${quickId}`, `remhub-producto-${quickId}`)} />
      ) : null}

      <ProductSearchModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        storeId={storeId}
        warehouseId={isPurchase ? null : warehouseId}
        addedQty={addedQty}
        addedHint={isPurchase ? undefined : "Elegir para sumar más"}
        includeInactive
        title={isPurchase ? "Agregar producto a la factura" : "Agregar producto al conteo"}
        onPick={addHit}
        onCreate={isPurchase ? onCreateProduct : undefined}
      />
    </div>
  );
}
