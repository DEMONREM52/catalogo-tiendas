"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m as motion } from "framer-motion";
import { supabaseBrowser } from "@/lib/supabase/client";
import Swal from "@/lib/swal";
import { errorMessage, inputClass, inputStyle, money, type ProductHit } from "./shared";
import { ZoomableThumb } from "@/components/ui/ZoomableImage";
import { searchDelay } from "@/lib/search-timing";
import { usePickKeys } from "@/lib/search-keys";
import { ScanButton } from "@/components/scan/ScanButton";
import { ProductPhotoButton } from "../PhotoSearchControls";
import type { FinderHit } from "@/components/product-finder/ProductFinder";
import { mapLimit } from "@/lib/net/map-limit";
import { exactCodeSearch, useCodeSearch } from "@/lib/products/code-search";
import { CodeToggle } from "@/components/products/CodeToggle";
import { scanBeep } from "@/lib/sounds/scan-beep";

// La tabla de líneas del ingreso y del conteo (LineEditor) está en LineEditorTable.tsx: así Pedidos, Etiquetas y
// Traslados, que solo usan el buscador y las miniaturas, no la cargan.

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
  /** Ingresos: % de descuento del proveedor en este producto. unit_cost es el costo ANTES del descuento (purchase-discount.ts). */
  disc?: number;
};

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
