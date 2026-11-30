"use client";

import { useEffect, useId, useImperativeHandle, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { AnimatePresence, m as motion } from "framer-motion";
import { supabaseBrowser } from "@/lib/supabase/client";
import Swal from "@/lib/swal";
import { MoneyInput } from "../MoneyInput";
import { errorMessage, inputClass, inputStyle, money, toast, type ProductHit, type Warehouse } from "./shared";
import { basisCost, priceFromMarkup, uniformMarkup, type PurchasePricing } from "./purchase-pricing";
import { PctInput } from "./PctInput";
import { reinsert, undoToast } from "@/lib/ui/undo";
import { ZoomableThumb } from "@/components/ui/ZoomableImage";
import { searchDelay } from "@/lib/search-timing";
import { usePickKeys } from "@/lib/search-keys";
import { ScanButton } from "@/components/scan/ScanButton";
import { ProductPhotoButton } from "../PhotoSearchControls";
import type { FinderHit } from "@/components/product-finder/ProductFinder";
import type { PickerCategory } from "../products/CategoryPicker";
import { mapLimit } from "@/lib/net/map-limit";
import { exactCodeSearch, useCodeSearch } from "@/lib/products/code-search";
import { CodeToggle } from "@/components/products/CodeToggle";
import { scanBeep } from "@/lib/sounds/scan-beep";

// El mismo editor rápido del Radar (se carga solo al abrirlo: trae el editor de texto).
const QuickEdit = dynamic(() => import("../products/radar/QuickEdit").then((m) => m.QuickEdit), { ssr: false });

/**
 * erp_search_products. Con includeInactive también trae los inactivos a mano (ingresos; la base exige permiso de
 * Ingresos, Inventario o Productos). Si falta correr 20261324 se busca como antes, sin inactivos.
 */
export async function searchProductsRpc(args: { storeId: string; q: string; warehouseId?: string | null; inStockOnly?: boolean; limit?: number; includeInactive?: boolean }) {
  const sb = supabaseBrowser();
  const base = { p_store: args.storeId, p_q: args.q, p_warehouse: args.warehouseId ?? null, p_in_stock: Boolean(args.inStockOnly), p_limit: args.limit ?? 20 };
  if (args.includeInactive) {
    const res = await sb.rpc("erp_search_products", { ...base, p_include_inactive: true });
    if (!res.error || !/p_include_inactive|Could not find the function|schema cache/i.test(res.error.message ?? "")) return res;
  }
  return sb.rpc("erp_search_products", base);
}

/**
 * Pase y pase (casilla «Código»): los productos con ese código exacto, ya, sin esperar a que se deje de escribir.
 * Uno solo → se agrega; ninguno o varios → se avisa.
 */
export async function exactProductHits(storeId: string, code: string, opts: { warehouseId?: string | null; inStockOnly?: boolean; includeInactive?: boolean } = {}): Promise<ProductHit[]> {
  return exactCodeSearch(storeId, code, async (q) => {
    const { data, error: err } = await searchProductsRpc({ storeId, q, warehouseId: opts.warehouseId, inStockOnly: opts.inStockOnly, limit: 20, includeInactive: opts.includeInactive });
    if (err) throw err;
    return (data ?? []) as ProductHit[];
  });
}

/** Tanda de lo escaneado en el buscador (pedido interno): se junta con sus cantidades y se guarda de una vez. */
export type TandaLine = { id: string; name: string; sku?: string | null; qty: number };
export type TandaPanel = {
  lines: TandaLine[];
  onQty: (id: string, qty: number) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  confirmLabel: (products: number, units: number) => string;
  busy?: boolean;
  onConfirm: () => void;
};

/** El producto está inactivo a mano (no por falta de unidades). */
export const isManualInactive = (p: { active?: boolean | null; auto_inactive?: boolean | null }) => p.active === false && !p.auto_inactive;

/** Etiqueta para un producto inactivo en los resultados (nada si está activo). */
function InactiveTag({ hit }: { hit: ProductHit }) {
  if (hit.active !== false) return null;
  const auto = Boolean(hit.auto_inactive);
  return (
    <span className="ml-1.5 inline-block rounded-full px-1.5 py-px align-middle text-[10px] font-bold"
      title={auto ? "Se apagó solo al quedarse sin unidades: se vuelve a activar solo al entrarle unidades" : "Lo inactivaron a mano: no se vende ni sale en los catálogos"}
      style={auto ? { background: "color-mix(in oklab, #0ea5e9 16%, transparent)", color: "#0ea5e9" } : { background: "color-mix(in oklab, #e5484d 16%, transparent)", color: "#e5484d" }}>
      {auto ? "💤 Sin unidades" : "🙈 Inactivo"}
    </span>
  );
}

/**
 * Producto elegido con la búsqueda por foto → la misma fila que da el buscador (con existencias de la bodega).
 * null si no está disponible aquí (inactivo, o sin existencias cuando solo se aceptan con existencias).
 */
export async function productHitFromPhoto(storeId: string, hit: FinderHit, warehouseId?: string | null, inStockOnly?: boolean, includeInactive?: boolean): Promise<ProductHit | null> {
  for (const q of [hit.code, hit.name].filter((x): x is string => Boolean(x))) {
    const { data } = await searchProductsRpc({ storeId, q, warehouseId, inStockOnly, limit: 40, includeInactive });
    const row = ((data ?? []) as ProductHit[]).find((r) => r.id === hit.id);
    if (row) return row;
  }
  return null;
}

/** Botón 📷 de los buscadores de inventario: elige con foto y entrega la fila lista (o avisa por qué no). */
function InventoryPhotoButton({ storeId, warehouseId, inStockOnly, includeInactive, excludeIds, onPick, onMessage }: {
  storeId: string;
  warehouseId?: string | null;
  inStockOnly?: boolean;
  includeInactive?: boolean;
  excludeIds?: string[];
  onPick: (product: ProductHit) => void;
  onMessage: (text: string | null) => void;
}) {
  // data-rem-photo: REM la abre cuando se dice «foto».
  return (
    <span data-rem-photo className="contents">
      <ProductPhotoButton
        storeId={storeId}
        activeOnly={!includeInactive}
        pickLabel="Agregar"
        onPick={async (hit) => {
          onMessage(null);
          if (excludeIds?.includes(hit.id)) { onMessage(`«${hit.name}» ya está en la lista.`); return; }
          const row = await productHitFromPhoto(storeId, hit, warehouseId, inStockOnly, includeInactive);
          if (row) onPick(row);
          else onMessage(inStockOnly ? `«${hit.name}» no tiene existencias en esta bodega.` : `«${hit.name}» no está disponible aquí (puede estar inactivo).`);
        }}
      />
    </span>
  );
}

/** Trae las miniaturas de los productos indicados (una sola consulta por lote nuevo). */
export function useThumbs(ids: string[]) {
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const key = ids.join(",");
  useEffect(() => {
    const missing = key ? key.split(",").filter((id) => !(id in thumbs)) : [];
    if (!missing.length) return;
    let alive = true;
    void supabaseBrowser().from("products").select("id,image_url").in("id", missing).then(({ data }) => {
      if (!alive) return;
      const next: Record<string, string | null> = {};
      missing.forEach((id) => { next[id] = null; });
      (data ?? []).forEach((r: { id: string; image_url: string | null }) => { next[r.id] = r.image_url; });
      setThumbs((cur) => ({ ...cur, ...next }));
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return thumbs;
}

/** Foto pequeña del producto. Con `zoom` se amplía al tocarla (no usarlo dentro de otro botón). */
export function Thumb({ src, size = 40, zoom, alt = "" }: { src?: string | null; size?: number; zoom?: boolean; alt?: string }) {
  if (src && zoom) {
    return (
      <span style={{ width: size, height: size }} className="block shrink-0 overflow-hidden rounded-lg">
        <ZoomableThumb src={src} alt={alt || "Producto"} className="block h-full w-full" imgClassName="h-full w-full object-cover" />
      </span>
    );
  }
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" style={{ width: size, height: size }} className="shrink-0 rounded-lg object-cover" />
  ) : (
    <span style={{ width: size, height: size }} className="flex shrink-0 items-center justify-center rounded-lg text-lg" aria-hidden>📦</span>
  );
}

/** Búsqueda de productos en el servidor (inteligente: sin orden, sin tildes, con pedazos de palabras). */
export function useProductSearch({
  storeId,
  warehouseId,
  inStockOnly,
  query,
  enabled,
  limit = 15,
  includeInactive,
}: {
  storeId: string;
  warehouseId?: string | null;
  inStockOnly?: boolean;
  query: string;
  enabled: boolean;
  limit?: number;
  /** También los inactivos a mano (ingresos: «volvió a llegar»). */
  includeInactive?: boolean;
}) {
  const [hits, setHits] = useState<ProductHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cache = useRef(new Map<string, ProductHit[]>());
  // Enter: busca ya lo escrito, sin esperar a que se deje de escribir.
  const [now, setNow] = useState<string | null>(null);
  // Casilla «Código»: solo el código exacto (1598 no trae 15980).
  const [codeOnly] = useCodeSearch();

  useEffect(() => {
    if (!enabled) return;
    const key = `${storeId}|${warehouseId ?? ""}|${inStockOnly ? 1 : 0}|${limit}|${includeInactive ? 1 : 0}|${codeOnly ? "c" : ""}|${query.trim().toLowerCase()}`;
    let alive = true;
    const cached = cache.current.get(key);
    if (cached) {
      setHits(cached);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = window.setTimeout(async () => {
      const run = async (q: string) => {
        const { data, error: err } = await searchProductsRpc({ storeId, q, warehouseId, inStockOnly, limit, includeInactive });
        if (err) throw err;
        return (data ?? []) as ProductHit[];
      };
      let rows: ProductHit[];
      try {
        rows = codeOnly && query.trim() ? await exactCodeSearch(storeId, query, run) : await run(query);
      } catch (err) {
        if (!alive) return;
        setLoading(false);
        setError(errorMessage(err));
        return;
      }
      if (!alive) return;
      setLoading(false);
      setError(null);
      cache.current.set(key, rows);
      setHits(rows);
    }, now === query ? 0 : searchDelay(query));
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [enabled, query, now, storeId, warehouseId, inStockOnly, limit, includeInactive, codeOnly]);

  return { hits, loading, error, searchNow: () => setNow(query) };
}

/** Puntos que reciben (traslado): el buscador muestra precio por mayor y a cómo queda en cada uno, nunca el costo. */
export type PricePoint = { id: string; name: string };
type PickPrice = { p2: number; at: Array<{ name: string; price: number }> };

/** Precio por mayor de la madre (precio 2) y el del punto que recibe (20261332). Sin la migración: solo el de la madre. */
function usePickPrices(storeId: string, points: PricePoint[] | undefined, ids: string[]) {
  const [prices, setPrices] = useState<Map<string, PickPrice>>(() => new Map());
  const key = points?.length ? [...new Set(ids)].sort().join(",") : "";
  const pointsKey = (points ?? []).map((p) => `${p.id}:${p.name}`).join("|");
  useEffect(() => {
    if (!key) return;
    let alive = true;
    void (async () => {
      const sb = supabaseBrowser();
      const list = key.split(",");
      const pts = pointsKey.split("|").map((s) => { const i = s.indexOf(":"); return { id: s.slice(0, i), name: s.slice(i + 1) }; });
      const out = new Map<string, PickPrice>();
      let missing = false;
      // Un punto por consulta, varias a la vez (antes iban una tras otra).
      const res = await mapLimit(pts, 4, (pt) => sb.rpc("erp_transfer_pick_prices", { p_store: storeId, p_point: pt.id, p_ids: list }));
      for (const [i, one] of res.entries()) {
        const pt = pts[i];
        const data = one.ok && !one.value.error ? one.value.data : null;
        if (!Array.isArray(data)) { missing = true; break; }
        for (const r of data as Array<{ product_id: string; price_2: number; point_price_2: number }>) {
          const cur = out.get(r.product_id) ?? { p2: Number(r.price_2 ?? 0), at: [] };
          cur.at.push({ name: pt.name, price: Number(r.point_price_2 ?? 0) });
          out.set(r.product_id, cur);
        }
      }
      if (missing) {
        out.clear();
        const { data } = await sb.rpc("erp_product_list_prices", { p_ids: list });
        for (const r of (Array.isArray(data) ? data : []) as Array<{ product_id: string; price_2: number }>) out.set(r.product_id, { p2: Number(r.price_2 ?? 0), at: [] });
      }
      if (alive) setPrices((prev) => { const next = new Map(prev); out.forEach((v, k) => next.set(k, v)); return next; });
    })();
    return () => { alive = false; };
  }, [key, pointsKey, storeId]);
  return prices;
}

function HitRow({
  hit,
  thumb,
  active,
  flash,
  showWarehouse,
  added,
  addedHint,
  onPick,
  onHover,
  big,
  stockLabel,
  prices,
  hideCost,
}: {
  /** Con puntos que reciben: precio por mayor y del punto en vez del costo. */
  prices?: PickPrice;
  hideCost?: boolean;
  hit: ProductHit;
  thumb?: string | null;
  active: boolean;
  flash: boolean;
  showWarehouse: boolean;
  /** Texto propio para la existencia (ej. "Hay 5 allá"). */
  stockLabel?: (hit: ProductHit) => string;
  added?: number;
  /** Debajo de «Ya está en la lista» (por defecto «Elegir para cambiar»). */
  addedHint?: string;
  onPick: () => void;
  onHover: () => void;
  big?: boolean;
}) {
  const isAdded = added !== undefined && added !== null;
  // Lo que ya está en la lista se ve (en verde) en vez de esconderse: al elegirlo se va a su cantidad.
  const bg = flash
    ? "color-mix(in oklab, #22c55e 18%, transparent)"
    : active
      ? isAdded ? "color-mix(in oklab, #22c55e 20%, transparent)" : "color-mix(in oklab, var(--t-accent) 16%, transparent)"
      : isAdded ? "color-mix(in oklab, #22c55e 8%, transparent)" : "transparent";
  return (
    <button
      type="button"
      data-active={active || undefined}
      onClick={onPick}
      onMouseMove={onHover}
      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-sm transition-colors duration-150 ${big ? "py-2.5" : "py-2"}`}
      style={{ color: "var(--t-text)", background: bg }}
    >
      <Thumb src={thumb} size={big ? 52 : 44} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{hit.name}<InactiveTag hit={hit} /></span>
        <span className="block truncate text-xs" style={{ color: "var(--t-muted)" }}>
          {[hit.sku, hit.barcode].filter(Boolean).join(" · ") || "Sin código"}
          {hit.supplier_code ? ` · 🏷️ cód. proveedor ${hit.supplier_code}` : ""}
          {!hideCost && Number(hit.cost_price) > 0 ? ` · Costo ${money(hit.cost_price)}` : ""}
        </span>
        {prices ? (
          <span className="block truncate text-xs" style={{ color: "var(--t-muted)" }}>
            Por mayor <b style={{ color: "var(--t-text)" }}>{prices.p2 > 0 ? money(prices.p2) : "sin precio"}</b>
            {prices.at.map((a) => (
              <span key={a.name}> · En {a.name} <b style={{ color: "var(--t-accent)" }}>{a.price > 0 ? money(a.price) : "sin precio"}</b></span>
            ))}
          </span>
        ) : null}
      </span>
      <span className="shrink-0 text-right text-xs" style={{ color: "var(--t-muted)" }}>
        {stockLabel ? stockLabel(hit) : showWarehouse ? `Aquí: ${hit.wh_qty}` : `Stock: ${hit.stock}`}
        {isAdded ? (
          <span className="mt-0.5 block font-bold" style={{ color: "#22c55e" }}>
            ✓ Ya está en la lista: {added}
            <span className="block text-[10px] font-semibold opacity-80">{flash ? "Listo" : addedHint ?? "Elegir para cambiar"}</span>
          </span>
        ) : (
          <span className="mt-0.5 block font-bold" style={{ color: "var(--t-accent)" }}>+ Agregar</span>
        )}
      </span>
    </button>
  );
}

/** Buscador desplegable de productos: trae solo unas pocas coincidencias, nunca todo el catálogo. */
export function ProductPicker({
  storeId,
  warehouseId,
  inStockOnly,
  includeInactive,
  excludeIds,
  addedQty,
  addedHint,
  keepOpen,
  inputRef,
  placeholder = "Buscar por nombre, SKU o código de barras…",
  onPick,
  pricePoints,
}: {
  /** Traslado: muestra precio por mayor y a cómo queda en estos puntos, en vez del costo. */
  pricePoints?: PricePoint[];
  storeId: string;
  warehouseId?: string | null;
  inStockOnly?: boolean;
  /** También los inactivos a mano (salen marcados «🙈 Inactivo»). */
  includeInactive?: boolean;
  excludeIds?: string[];
  /** Productos ya agregados: se muestran con su cantidad en vez de ocultarse. */
  addedQty?: Record<string, number>;
  addedHint?: string;
  /** Mantiene la lista abierta tras elegir, para agregar varios productos seguidos. */
  keepOpen?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  placeholder?: string;
  onPick: (product: ProductHit) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const { hits, loading, error, searchNow } = useProductSearch({ storeId, warehouseId, inStockOnly, query, enabled: open, includeInactive });

  useEffect(() => {
    function onDown(event: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const visible = hits.filter((h) => !excludeIds?.includes(h.id));
  const thumbs = useThumbs(open ? visible.map((h) => h.id) : []);
  const prices = usePickPrices(storeId, pricePoints, open ? visible.map((h) => h.id) : []);

  function pick(hit: ProductHit) {
    onPick(hit);
    setQuery("");
    if (keepOpen) {
      setFlash(hit.id);
      window.setTimeout(() => setFlash((cur) => (cur === hit.id ? null : cur)), 900);
      inputRef?.current?.focus();
    } else {
      setOpen(false);
    }
  }

  // Escribir o pistolear solo busca; se elige con clic o con ↓/↑ y Enter.
  const keys = usePickKeys(visible.length, (i) => pick(visible[i]), { onSearch: () => { setOpen(true); searchNow(); }, onEscape: () => setOpen(false) });

  useEffect(() => {
    listRef.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" });
  }, [keys.active]);

  return (
    <div ref={boxRef} className="relative">
      <div className="flex gap-2">
        <input
          ref={inputRef}
          className={`${inputClass} min-w-0 flex-1`}
          style={inputStyle}
          placeholder={placeholder}
          value={query}
          data-product-search
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            keys.reset();
            setOpen(true);
          }}
          onKeyDown={keys.onKeyDown}
        />
        <CodeToggle onChange={() => { setOpen(true); inputRef?.current?.focus(); }} />
        <ScanButton onCode={(c) => { setQuery(c); keys.reset(); setOpen(true); inputRef?.current?.focus(); }} />
        <InventoryPhotoButton storeId={storeId} warehouseId={warehouseId} inStockOnly={inStockOnly} includeInactive={includeInactive} excludeIds={excludeIds} onMessage={setPhotoMsg} onPick={pick} />
      </div>
      {photoMsg ? <p className="mt-1 text-xs font-semibold" style={{ color: "#d97706" }}>⚠️ {photoMsg}</p> : null}
      {open ? (
        <div
          ref={listRef}
          id={listId}
          className="absolute left-0 right-0 z-50 mt-1 max-h-80 overflow-y-auto rounded-2xl border p-1 shadow-2xl"
          style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)" }}
        >
          <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-1.5 text-[11px]" style={{ color: "var(--t-muted)" }}>
            <span>{keepOpen ? "Toca para agregar · puedes elegir varios seguidos" : "Enter busca · ↑↓ y Enter para elegir"}</span>
            {keepOpen ? (
              <button type="button" onClick={() => setOpen(false)} className="rounded-full border px-2 py-0.5 font-semibold" style={{ borderColor: "var(--t-card-border)" }}>
                Listo
              </button>
            ) : null}
          </div>
          {error ? <p className="p-3 text-sm" style={{ color: "#ef4444" }}>{error}</p> : null}
          {!error && loading && visible.length === 0 ? <p className="p-3 text-sm" style={{ color: "var(--t-muted)" }}>Buscando…</p> : null}
          {!error && !loading && visible.length === 0 ? <p className="p-3 text-sm" style={{ color: "var(--t-muted)" }}>Sin resultados. Prueba con otra palabra o un pedazo del nombre.</p> : null}
          {visible.map((hit, i) => (
            <HitRow
              key={hit.id}
              hit={hit}
              thumb={thumbs[hit.id]}
              active={i === keys.active}
              flash={flash === hit.id}
              showWarehouse={Boolean(warehouseId)}
              added={addedQty?.[hit.id]}
              addedHint={addedHint}
              hideCost={Boolean(pricePoints)}
              prices={pricePoints ? prices.get(hit.id) : undefined}
              onPick={() => pick(hit)}
              onHover={() => keys.hover(i)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Ventana flotante para buscar y agregar un producto sin subir hasta el buscador. */
export function ProductSearchModal({
  open,
  onClose,
  storeId,
  warehouseId,
  inStockOnly,
  includeInactive,
  excludeIds,
  addedQty,
  addedHint,
  title = "Agregar producto",
  onPick,
  stockLabel,
  onCreate,
  pricePoints,
  onScanAdd,
  tanda,
}: {
  /**
   * Pase y pase (pedido del usuario 30/11/2026): con la casilla «Código» encendida, un código leído (Enter del lector
   * o la cámara) agrega solo el producto y la ventana sigue abierta para el siguiente. Devuelve un aviso si no se pudo.
   */
  onScanAdd?: (hit: ProductHit) => string | null;
  /** Con tanda: lo leído (y lo que se toque) se junta arriba con sus cantidades y se guarda con un solo botón. */
  tanda?: TandaPanel;
  /** Traslado: muestra precio por mayor y a cómo queda en estos puntos, en vez del costo. */
  pricePoints?: PricePoint[];
  /** También los inactivos a mano (salen marcados «🙈 Inactivo»). */
  includeInactive?: boolean;
  /** Si viene, se ofrece crear un producto nuevo (con lo que se escribió como nombre). */
  onCreate?: (name: string) => void;
  open: boolean;
  onClose: () => void;
  storeId: string;
  warehouseId?: string | null;
  inStockOnly?: boolean;
  excludeIds?: string[];
  addedQty?: Record<string, number>;
  addedHint?: string;
  title?: string;
  onPick: (product: ProductHit) => void;
  stockLabel?: (hit: ProductHit) => string;
}) {
  const [query, setQuery] = useState("");
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Solo en el navegador (el portal necesita document.body).
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const { hits, loading, error, searchNow } = useProductSearch({ storeId, warehouseId, inStockOnly, query, enabled: open, limit: 20, includeInactive });
  const visible = hits.filter((h) => !excludeIds?.includes(h.id));
  const thumbs = useThumbs(open ? visible.map((h) => h.id) : []);
  const prices = usePickPrices(storeId, pricePoints, open ? visible.map((h) => h.id) : []);

  // Pase y pase: con «Código» encendido, Enter (el lector lo manda al final) o la cámara agregan solos.
  const [codeOnly] = useCodeSearch();
  const scanOn = Boolean(onScanAdd && codeOnly);
  // Con tanda abierta, tocar un resultado también se suma a la tanda (no se cierra la ventana).
  const collect = Boolean(onScanAdd && tanda && (codeOnly || tanda.lines.length));
  const [scanMsg, setScanMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const scanSeq = useRef(0);
  // Escribir o pistolear solo busca; se elige con clic o con ↓/↑ y Enter.
  const keys = usePickKeys(visible.length, (i) => pick(visible[i]), {
    onSearch: scanOn ? () => void scanCode(inputRef.current?.value ?? query) : searchNow,
    onEscape: close,
  });

  function addScanned(hit: ProductHit) {
    const warn = onScanAdd?.(hit) ?? null;
    scanBeep(!warn);
    setScanMsg(warn ? { ok: false, text: warn } : { ok: true, text: `+1 ${hit.name}` });
  }
  function pick(hit: ProductHit) {
    if (collect) {
      addScanned(hit);
      setQuery("");
      keys.reset();
      inputRef.current?.focus();
      return;
    }
    onPick(hit);
    setQuery("");
    onClose();
  }
  async function scanCode(code: string) {
    const c = code.trim();
    if (!c) return;
    // El siguiente código empieza limpio (el lector sigue escribiendo mientras se busca este).
    setQuery("");
    keys.reset();
    const seq = ++scanSeq.current;
    try {
      const found = (await exactProductHits(storeId, c, { warehouseId, inStockOnly, includeInactive })).filter((h) => !excludeIds?.includes(h.id));
      if (found.length === 1) addScanned(found[0]);
      else if (!found.length) { scanBeep(false); setScanMsg({ ok: false, text: `No hay ningún producto con el código «${c}».` }); }
      else {
        scanBeep(false);
        setScanMsg({ ok: false, text: `«${c}» lo tienen ${found.length} productos: elige cuál.` });
        if (seq === scanSeq.current && !inputRef.current?.value) setQuery(c);
      }
    } catch (e) {
      scanBeep(false);
      setScanMsg({ ok: false, text: errorMessage(e) });
    }
  }
  function close() {
    if (tanda?.lines.length && !tanda.busy) {
      void Swal.fire({
        background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6",
        icon: "question", title: `Tienes ${tanda.lines.length} producto${tanda.lines.length === 1 ? "" : "s"} escaneado${tanda.lines.length === 1 ? "" : "s"} sin guardar`,
        text: "Quedan aquí hasta que vuelvas a abrir esta ventana.", showCancelButton: true, confirmButtonText: "Salir", cancelButtonText: "Seguir aquí",
      }).then((r) => { if (r.isConfirmed) onClose(); });
      return;
    }
    onClose();
  }

  useEffect(() => {
    if (!open) return;
    // Al abrir: el aviso de la última lectura de la vez anterior ya no aplica.
    const timer = window.setTimeout(() => { setScanMsg(null); inputRef.current?.focus(); }, 60);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" });
  }, [keys.active]);

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          key="product-search-modal"
          className="fixed inset-0 z-120 flex items-end justify-center p-0 sm:items-start sm:p-6 sm:pt-[10vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <button type="button" aria-label="Cerrar" className="absolute inset-0 cursor-default bg-black/55 backdrop-blur-[3px]" onClick={close} />
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[28px] border shadow-[0_30px_90px_rgba(0,0,0,0.45)] sm:max-h-[78vh] sm:max-w-2xl sm:rounded-[28px]"
            style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)", color: "var(--t-text)" }}
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
          >
            <div className="mx-auto mt-2 h-1.5 w-12 rounded-full sm:hidden" style={{ background: "var(--t-card-border)" }} />
            <header className="flex items-center justify-between gap-3 px-4 pb-2 pt-3 sm:px-5 sm:pt-4">
              <div>
                <h3 className="text-base font-bold">➕ {title}</h3>
                <p className="text-xs" style={{ color: "var(--t-muted)" }}>Escribe como lo recuerdes: “casa rosa”, “ro cas”, SKU o código de barras.</p>
              </div>
              <button
                type="button"
                onClick={close}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full border text-sm transition hover:rotate-90"
                style={{ borderColor: "var(--t-card-border)" }}
                aria-label="Cerrar"
              >
                ✕
              </button>
            </header>
            <div className="flex gap-2 px-4 sm:px-5">
              <div className="relative min-w-0 flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base opacity-70">🔎</span>
                <input
                  ref={inputRef}
                  className={`${inputClass}  py-3 text-base`}
                  style={{ ...inputStyle, paddingLeft: "2.6rem", boxShadow: "0 0 0 3px color-mix(in oklab, var(--t-accent) 18%, transparent)" }}
                  placeholder={scanOn ? "Escanea: cada código se agrega solo…" : "Buscar producto…  (F2)"}
                  value={query}
                  data-product-search
                  autoComplete="off"
                  enterKeyHint="search"
                  onChange={(e) => {
                    setQuery(e.target.value);
                    keys.reset();
                  }}
                  onKeyDown={keys.onKeyDown}
                />
                {loading ? (
                  <span className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: "var(--t-accent)", borderTopColor: "transparent" }} />
                ) : null}
              </div>
              <CodeToggle className="self-center" onChange={() => inputRef.current?.focus()} />
              <ScanButton onCode={(c) => { if (scanOn) { void scanCode(c); inputRef.current?.focus(); return; } setQuery(c); keys.reset(); inputRef.current?.focus(); }} />
              <InventoryPhotoButton storeId={storeId} warehouseId={warehouseId} inStockOnly={inStockOnly} includeInactive={includeInactive} excludeIds={excludeIds} onMessage={setPhotoMsg} onPick={pick} />
            </div>
            {photoMsg ? <p className="px-4 pt-1 text-xs font-semibold sm:px-5" style={{ color: "#d97706" }}>⚠️ {photoMsg}</p> : null}
            {scanMsg ? (
              <p className="px-4 pt-1.5 text-xs font-bold sm:px-5" style={{ color: scanMsg.ok ? "#16a34a" : "#ef4444" }} role="status">{scanMsg.ok ? "✓" : "✕"} {scanMsg.text}</p>
            ) : scanOn && !tanda?.lines.length ? (
              <p className="px-4 pt-1.5 text-xs sm:px-5" style={{ color: "var(--t-muted)" }}>📟 «Código» encendido: pasa el lector (o la cámara) y cada producto se agrega solo{tanda ? "; al final tocas «Agregar»" : ""}.</p>
            ) : null}
            {tanda && tanda.lines.length ? (
              <TandaBox tanda={tanda} onBack={(text = "") => {
                // Vuelve al buscador; si el lector escribió en una cantidad, lo que lleva pasa al buscador y sigue ahí.
                const el = inputRef.current;
                if (!el) return;
                el.value = text;
                setQuery(text);
                keys.reset();
                el.focus();
                el.setSelectionRange(text.length, text.length);
              }} />
            ) : null}
            <div ref={listRef} className={`mt-2 ${tanda?.lines.length ? "min-h-[14vh]" : "min-h-[30vh]"} flex-1 overflow-y-auto overscroll-contain px-2 pb-2 sm:px-3`}>
              {error ? <p className="p-3 text-sm" style={{ color: "#ef4444" }}>{error}</p> : null}
              {!error && loading && visible.length === 0
                ? Array.from({ length: 5 }, (_, i) => (
                    <div key={i} className="mx-1 my-1.5 h-14 animate-pulse rounded-xl" style={{ background: "color-mix(in oklab, var(--t-card-bg) 80%, transparent)" }} />
                  ))
                : null}
              {!error && !loading && visible.length === 0 ? (
                <div className="p-6 text-center text-sm" style={{ color: "var(--t-muted)" }}>
                  <p>No encontramos nada parecido. Prueba con otra palabra o solo un pedazo del nombre.</p>
                  {onCreate ? (
                    <button type="button" className="mt-3 rounded-xl px-4 py-2 text-sm font-bold text-white" style={{ background: "linear-gradient(135deg, var(--t-accent), var(--t-accent2))" }}
                      onClick={() => { onClose(); onCreate(query.trim()); }}>
                      ＋ Crear {query.trim() ? `«${query.trim().toUpperCase()}»` : "un producto nuevo"}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {onCreate && visible.length > 0 ? (
                <button type="button" className="mx-1 mb-1 flex w-[calc(100%-0.5rem)] items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-2 text-sm font-bold"
                  style={{ borderColor: "color-mix(in oklab, var(--t-accent) 45%, var(--t-card-border))", color: "var(--t-accent)" }}
                  onClick={() => { onClose(); onCreate(query.trim()); }}>
                  ＋ ¿No está? Crear producto nuevo{query.trim() ? ` «${query.trim().toUpperCase()}»` : ""}
                </button>
              ) : null}
              {visible.map((hit, i) => (
                <HitRow
                  key={hit.id}
                  big
                  hit={hit}
                  thumb={thumbs[hit.id]}
                  active={i === keys.active}
                  flash={false}
                  showWarehouse={Boolean(warehouseId)}
                  stockLabel={stockLabel}
                  added={addedQty?.[hit.id]}
                  addedHint={addedHint}
                  hideCost={Boolean(pricePoints)}
                  prices={pricePoints ? prices.get(hit.id) : undefined}
                  onPick={() => pick(hit)}
                  onHover={() => keys.hover(i)}
                />
              ))}
            </div>
            <footer className="hidden items-center justify-between gap-2 border-t px-5 py-2.5 text-[11px] sm:flex" style={{ borderColor: "var(--t-card-border)", color: "var(--t-muted)" }}>
              <span><Kbd>Enter</Kbd> buscar · <Kbd>↑</Kbd> <Kbd>↓</Kbd> + <Kbd>Enter</Kbd> o clic para agregar · <Kbd>Esc</Kbd> cerrar</span>
              <span>{collect ? "Cada producto suma 1 a la tanda de arriba" : "Al elegir, pasas directo a escribir la cantidad"}</span>
            </footer>
          </motion.section>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

/** La tanda de lo escaneado: cada producto con su cantidad (se puede cambiar) y un botón para guardar todo junto. */
function TandaBox({ tanda, onBack }: { tanda: TandaPanel; onBack: (text?: string) => void }) {
  const units = tanda.lines.reduce((s, l) => s + l.qty, 0);
  const n = tanda.lines.length;
  const before = useRef<{ id: string; qty: number } | null>(null);
  function typeQty(id: string, raw: string) {
    // El lector escribiendo en una cantidad (letras o más de 5 cifras) es un código: la cantidad vuelve a lo que
    // tenía y lo escrito pasa al buscador, donde el lector termina y manda Enter.
    if (/[^\d\s]/.test(raw) || raw.replace(/\D/g, "").length > 5) {
      if (before.current?.id === id) tanda.onQty(id, before.current.qty);
      onBack(raw.trim());
      return;
    }
    tanda.onQty(id, Math.max(1, Number(raw.replace(/\D/g, "")) || 1));
  }
  const btn = "grid h-8 w-8 shrink-0 place-items-center rounded-lg border text-base leading-none disabled:opacity-40";
  return (
    <div className="mx-3 mt-2 rounded-2xl border p-2 sm:mx-5" style={{ borderColor: "color-mix(in oklab, #22c55e 55%, transparent)", background: "color-mix(in oklab, #22c55e 7%, var(--t-bg-base))" }}>
      <div className="flex items-center gap-2 px-1">
        <p className="min-w-0 flex-1 text-xs font-black">🧾 Escaneados · {n} producto{n === 1 ? "" : "s"} · {units.toLocaleString("es-CO")} und.</p>
        <button type="button" onClick={tanda.onClear} disabled={tanda.busy} className="text-[11px] font-bold text-red-400 underline disabled:opacity-40">Vaciar</button>
      </div>
      <ul className="mt-1 max-h-[24vh] space-y-1 overflow-y-auto overscroll-contain">
        {tanda.lines.map((l) => (
          <li key={l.id} className="flex items-center gap-1.5 rounded-xl border px-2 py-1 focus-within:ring-2 focus-within:ring-brand" style={{ borderColor: "var(--t-card-border)", background: "var(--t-card-bg)" }}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-bold">{l.name}</span>
              {l.sku ? <span className="block truncate text-[10px]" style={{ color: "var(--t-muted)" }}>{l.sku}</span> : null}
            </span>
            <button type="button" onClick={() => tanda.onQty(l.id, l.qty - 1)} disabled={l.qty <= 1 || tanda.busy} className={btn} style={{ borderColor: "var(--t-card-border)" }} aria-label="Una menos">−</button>
            <input type="text" inputMode="numeric" enterKeyHint="done" value={l.qty} disabled={tanda.busy} aria-label={`Cantidad de ${l.name}`}
              onFocus={(e) => { before.current = { id: l.id, qty: l.qty }; e.currentTarget.select(); }}
              onChange={(e) => typeQty(l.id, e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); onBack(); } }}
              className="h-8 w-14 rounded-lg border text-center text-sm font-black tabular-nums outline-none" style={{ borderColor: "var(--t-accent)", background: "var(--t-bg-base)", color: "var(--t-text)" }} />
            <button type="button" onClick={() => tanda.onQty(l.id, l.qty + 1)} disabled={tanda.busy} className={btn} style={{ borderColor: "var(--t-card-border)" }} aria-label="Una más">+</button>
            <button type="button" onClick={() => tanda.onRemove(l.id)} disabled={tanda.busy} className="grid h-8 w-7 shrink-0 place-items-center text-sm text-red-400 disabled:opacity-40" aria-label={`Quitar ${l.name}`}>✕</button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={tanda.onConfirm} disabled={tanda.busy}
        className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black text-white disabled:opacity-60"
        style={{ background: "linear-gradient(135deg, #16a34a, #22c55e)" }}>
        {tanda.busy ? "Guardando…" : tanda.confirmLabel(n, units)}
      </button>
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md border px-1.5 py-0.5 font-mono text-[10px]" style={{ borderColor: "var(--t-card-border)" }}>
      {children}
    </kbd>
  );
}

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

export type Line = {
  product_id: string;
  name: string;
  sku: string | null;
  current: number;
  qty: number;
  unit_cost: number;
  tax_rate: number;
  warehouse_id: string;
  /** Comentario corto del producto (sale en el comprobante entre paréntesis). */
  note?: string;
  /** % de ganancia para los 5 precios que se guarda en el producto al registrar la factura (vacío = no cambia). */
  markup?: number | null;
  /** Código con que este proveedor llama al producto (se aprende al registrar: el buscador lo encuentra después). */
  supplier_code?: string;
};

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

export type LastCost = { unit_cost: number; at: string; number: number | null; supplier: string | null };

/** Costo de la última compra de cada producto y desde qué % se pide confirmar (20261325). null si falta la migración o el permiso. */
export async function loadLastCosts(storeId: string, ids: string[], excludePurchase?: string | null) {
  const { data, error } = await supabaseBrowser().rpc("erp_purchase_last_costs", { p_store: storeId, p_ids: [...new Set(ids)], p_exclude_purchase: excludePurchase ?? null });
  const d = data as { ok?: boolean; alert_pct?: number; can_config?: boolean; items?: Array<LastCost & { product_id: string }> } | null;
  if (error || !d?.ok) return null;
  return {
    alertPct: Number(d.alert_pct ?? 20),
    canConfig: Boolean(d.can_config),
    items: Object.fromEntries((d.items ?? []).map((r) => [r.product_id, { unit_cost: Number(r.unit_cost), at: r.at, number: r.number, supplier: r.supplier }])) as Record<string, LastCost>,
  };
}

/** Cambio del costo frente a la última compra, en % (null si no hay con qué comparar). */
export function costChangePct(cost: number, last?: LastCost | null) {
  if (!last || !(last.unit_cost > 0) || !(cost > 0)) return null;
  return ((cost - last.unit_cost) / last.unit_cost) * 100;
}

export const pctText = (n: number) => `${Math.abs(n) >= 10 ? Math.round(Math.abs(n)) : Math.abs(n).toFixed(1).replace(".", ",")} %`;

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

export function lineFromHit(hit: ProductHit, mode: "purchase" | "adjust", warehouseId: string): Line {
  return {
    product_id: hit.id,
    name: hit.name,
    sku: hit.sku,
    current: hit.wh_qty,
    qty: mode === "adjust" ? hit.wh_qty : 1,
    unit_cost: Number(hit.cost_price ?? 0),
    tax_rate: Number(hit.tax_rate ?? 0),
    warehouse_id: warehouseId,
    ...(mode === "purchase" && hit.supplier_code ? { supplier_code: String(hit.supplier_code).toUpperCase() } : {}),
  };
}

export type LineEditorHandle = { openPicker: () => void };

type ActiveState = { active: boolean; auto: boolean };

/** Activa productos (editar el producto: la base revisa el permiso de Productos). Devuelve los que sí quedaron activos. */
export async function activateProducts(storeId: string, ids: string[], active = true): Promise<{ done: string[]; error: string | null }> {
  if (!ids.length) return { done: [], error: null };
  const { data, error } = await supabaseBrowser().from("products").update({ active }).eq("store_id", storeId).in("id", ids).select("id");
  const done = ((data ?? []) as Array<{ id: string }>).map((r) => r.id);
  if (error) return { done, error: errorMessage(error) };
  return { done, error: done.length >= new Set(ids).size ? null : "Revisa que tengas el permiso de Productos." };
}

/** Productos de la lista que siguen inactivos a mano (consulta la base; para avisar antes de registrar). */
export async function inactiveAmong(storeId: string, ids: string[]): Promise<Array<{ id: string; name: string }>> {
  const out: Array<{ id: string; name: string }> = [];
  const uniq = [...new Set(ids)];
  for (let i = 0; i < uniq.length; i += 150) {
    const { data } = await supabaseBrowser().from("products").select("id,name,active,auto_inactive").eq("store_id", storeId).in("id", uniq.slice(i, i + 150));
    for (const r of (data ?? []) as Array<{ id: string; name: string; active: boolean | null; auto_inactive: boolean | null }>) {
      if (isManualInactive(r)) out.push({ id: r.id, name: r.name });
    }
  }
  return out;
}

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

type Col = "qty" | "cost" | "tax" | "markup";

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
}: {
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
  const cols: Col[] = isPurchase ? (withPrice ? ["qty", "cost", "tax", "markup"] : ["qty", "cost", "tax"]) : ["qty"];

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

  const total = lines.reduce((sum, l) => sum + l.qty * l.unit_cost * (1 + l.tax_rate / 100), 0);
  const activeWarehouses = (warehouses ?? []).filter((w) => w.active);
  const grid = withPrice
    ? "md:grid-cols-[minmax(0,2.2fr)_minmax(120px,1fr)_88px_140px_76px_150px_120px_40px]"
    : isPurchase
    ? "md:grid-cols-[minmax(0,2.4fr)_minmax(130px,1.1fr)_96px_150px_84px_120px_40px]"
    : "md:grid-cols-[minmax(0,2.4fr)_96px_120px_96px_40px]";
  const label = "mb-1 block text-[11px] font-semibold uppercase tracking-wide md:hidden";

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
          <div
            className={`hidden gap-3 rounded-xl px-3 py-2 text-xs font-semibold uppercase tracking-wide md:grid ${grid}`}
            style={{ color: "var(--t-muted)", background: "color-mix(in oklab, var(--t-card-bg) 60%, transparent)" }}
          >
            <span>Producto</span>
            {isPurchase ? <span>Bodega destino</span> : null}
            <span className="text-right">{isPurchase ? "Cantidad" : "Contado"}</span>
            {isPurchase ? <span className="text-right">Costo unit.</span> : <span className="text-right">En bodega</span>}
            {isPurchase ? <span className="text-right">IVA</span> : null}
            {withPrice ? <span className="text-right" title="% de ganancia para los 5 precios">% venta</span> : null}
            <span className="text-right">{isPurchase ? "Total" : "Diferencia"}</span>
            <span />
          </div>
          <AnimatePresence initial={false}>
            {lines.map((line, index) => {
              const diff = line.qty - line.current;
              const flash = flashId === line.product_id;
              return (
                <motion.div
                  key={line.product_id}
                  layout="position"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: 24, transition: { duration: 0.15 } }}
                  className={`grid grid-cols-2 items-center gap-x-3 gap-y-2 rounded-2xl border p-3 transition-colors duration-500 md:gap-y-0 md:py-2 ${grid}`}
                  style={{
                    borderColor: flash ? "color-mix(in oklab, #22c55e 55%, transparent)" : "var(--t-card-border)",
                    background: flash ? "color-mix(in oklab, #22c55e 10%, transparent)" : "color-mix(in oklab, var(--t-card-bg) 55%, transparent)",
                  }}
                >
                  <div className="col-span-2 flex min-w-0 items-center gap-2 md:col-span-1">
                    <span className="hidden w-5 shrink-0 text-center text-xs tabular-nums md:block" style={{ color: "var(--t-muted)" }}>{index + 1}</span>
                    <Thumb src={line.product_id in thumbFix ? thumbFix[line.product_id] : lineThumbs[line.product_id]} size={44} zoom alt={line.name} />
                    <div className="min-w-0 flex-1">
                      {canEditProducts ? (
                        <button type="button" onClick={() => void openQuick(line.product_id)}
                          className="block w-full truncate text-left font-semibold decoration-dotted underline-offset-4 hover:text-[color:var(--t-accent)] hover:underline"
                          title={`${line.name} · Toca para editar rápido (foto, nombre, código de barras, categorías y descripción)`}>
                          {line.name}
                        </button>
                      ) : <div className="truncate font-semibold" title={line.name}>{line.name}</div>}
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
                        <div className="flex flex-wrap items-center gap-x-3">
                          <LineNote value={line.note ?? ""} name={line.name} onChange={(v) => patch(index, { note: v })} />
                          {supplierId ? (
                            <SupplierCode value={line.supplier_code} known={knownCodes[line.product_id]} name={line.name}
                              onChange={(v) => patch(index, { supplier_code: v })} />
                          ) : null}
                          {canEditProducts ? (
                            <button type="button" onClick={() => void openQuick(line.product_id)}
                              className="text-xs font-bold uppercase transition hover:brightness-125" style={{ color: "var(--t-accent)" }}
                              title="Editor rápido: foto, nombre, código de barras, categorías, descripción y activo">
                              ⚡ Editar rápido
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                      {lineExtra ? lineExtra(line) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(index)}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full border text-xs transition hover:brightness-125 md:hidden"
                      style={{ borderColor: "color-mix(in oklab, #ef4444 40%, transparent)", color: "#ef4444" }}
                      aria-label={`Quitar ${line.name}`}
                    >
                      ✕
                    </button>
                  </div>
                  {isPurchase ? (
                    <div className="col-span-2 md:col-span-1">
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
                  <div>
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
                    <div>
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
                      {showCostChange && lastCosts.asked.has(line.product_id) ? (
                        <CostChange cost={line.unit_cost} last={lastCosts.items[line.product_id]} alertPct={lastCosts.alertPct} />
                      ) : null}
                    </div>
                  ) : (
                    <div className="text-right text-sm">
                      <span className={label} style={{ color: "var(--t-muted)" }}>En bodega</span>
                      {line.current}
                    </div>
                  )}
                  {isPurchase ? (
                    <div>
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
                    <div>
                      <span className={label} style={{ color: "var(--t-muted)" }}>% venta</span>
                      <MarkupCell
                        line={line}
                        pricing={pricing}
                        inputRef={cellRef(line.product_id, "markup")}
                        onKeyDown={onCellKey(index, "markup")}
                        onValue={(v) => patch(index, { markup: v })}
                      />
                    </div>
                  ) : null}
                  {isPurchase ? (
                    <div className="text-right">
                      <span className={label} style={{ color: "var(--t-muted)" }}>Total</span>
                      <span className="text-sm font-bold tabular-nums">{money(line.qty * line.unit_cost * (1 + line.tax_rate / 100))}</span>
                    </div>
                  ) : (
                    <div className="text-right" style={{ color: diff === 0 ? "var(--t-muted)" : diff > 0 ? "#10b981" : "#ef4444", fontWeight: 700 }}>
                      <span className={label} style={{ color: "var(--t-muted)" }}>Diferencia</span>
                      {diff > 0 ? `+${diff}` : diff}
                    </div>
                  )}
                  <div className="hidden justify-end md:flex">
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
              {lines.length} producto{lines.length === 1 ? "" : "s"} · {lines.reduce((s, l) => s + l.qty, 0)} und. · Total factura (con IVA){" "}
              <b className="text-base" style={{ color: "var(--t-text)" }}>{money(total)}</b>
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
