"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CodeToggle } from "@/components/products/CodeToggle";
import { useCodeSearch } from "@/lib/products/code-match";
import { exactCodeSearch } from "@/lib/products/code-search";
import { Download, Filter, Printer, RotateCcw, Search, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Thumb } from "./LineEditor";
import { Btn, Empty, Panel, errorMessage, inputClass, inputStyle, money, tableWrap, td, th, toast, type ErpCtx, type Warehouse } from "./shared";
import { ExportGate } from "@/components/ExportGate";
import { logExport, useCan } from "@/lib/permission-runtime";
import { SkeletonList } from "@/components/ui/Skeleton";
import { searchDelay } from "@/lib/search-timing";
import { ProductPhotoButton, photoFilterText } from "@/app/dashboard/PhotoSearchControls";
import { exportTable } from "@/lib/data/export-file";
import { getDashboardStore } from "@/lib/store-utils";
import { thumbUrl } from "@/lib/images/thumb";
import { DEFAULT_PHOTO_PX, PHOTO_SIZES, photoPx, stockSheetHtml } from "./stock-sheet";
import { mapLimit } from "@/lib/net/map-limit";

type Row = {
  id: string; name: string; sku: string | null; barcode: string | null; image_url: string | null; active: boolean;
  category: string | null; cost_price: number | null; total: number; qty: number; levels: Record<string, number>;
};
type Result = { total: number; units: number; value: number | null; negative: number; out: number; rows: Row[] };

type Filters = {
  q: string; category: string; warehouse: string; status: string; low: number; cost: string; active: string; sort: string; pageSize: number;
  /** La hoja para verificar sale con fotos, y de qué tamaño (PHOTO_SIZES). */
  photos: boolean;
  photoSize: number;
  /** La hoja lleva el precio de venta del punto en esta lista (1 a 5); 0 = sin precios. */
  prices: number;
};
const DEFAULTS: Filters = { q: "", category: "", warehouse: "", status: "all", low: 5, cost: "all", active: "active", sort: "name", pageSize: 25, photos: true, photoSize: DEFAULT_PHOTO_PX, prices: 0 };

type PriceRow = { product_id?: string; id?: string; price_1: number; price_2: number; price_3: number; price_4: number; price_5: number };
const fivePrices = (r: PriceRow) => [r.price_1, r.price_2, r.price_3, r.price_4, r.price_5].map((v) => Number(v ?? 0));

/**
 * Precios de venta de un punto (los que cobra su POS, sin promociones): el de su regla si la tiene; si no, el general
 * del producto. Si algo falla, error: nunca se imprime un precio que no es el del punto.
 */
async function loadSheetPrices(storeId: string, pointId: string, ids: string[]): Promise<Map<string, number[]>> {
  const sb = supabaseBrowser();
  const out = new Map<string, number[]>();
  // PostgREST corta en 1.000 filas: por tandas, en orden fijo.
  for (let from = 0; from < 100_000; from += 1000) {
    const { data, error } = await sb.rpc("erp_point_prices", { p_store: storeId, p_point: pointId }).order("product_id").range(from, from + 999);
    if (error) throw error;
    const rows = (data ?? []) as PriceRow[];
    for (const r of rows) if (r.product_id) out.set(r.product_id, fivePrices(r));
    if (rows.length < 1000) break;
  }
  const missing = ids.filter((id) => !out.has(id));
  const chunks: string[][] = [];
  for (let i = 0; i < missing.length; i += 200) chunks.push(missing.slice(i, i + 200));
  const settled = await mapLimit(chunks, 4, async (chunk) => {
    const { data, error } = await sb.from("products").select("id,price_1,price_2,price_3,price_4,price_5").in("id", chunk);
    if (error) throw error;
    return (data ?? []) as PriceRow[];
  });
  for (const r of settled) {
    if (!r.ok) throw r.error instanceof Error ? r.error : new Error("No se pudieron leer los precios.");
    for (const p of r.value) if (p.id) out.set(p.id, fivePrices(p));
  }
  return out;
}
const STORAGE = "remhub:stock-filters";

const STATUS: Array<[string, string, string]> = [
  ["all", "Todos", "var(--t-accent)"],
  ["in", "Con existencias", "#22c55e"],
  ["low", "Stock bajo", "#f59e0b"],
  ["out", "Agotados (0)", "#ef4444"],
  ["negative", "Negativos", "#b91c1c"],
  ["over", "Sobre el mínimo", "#0ea5e9"],
  ["elsewhere", "Agotado aquí, hay en otro lugar", "#8b5cf6"],
];

const field = `${inputClass}`;

/** Existencias con filtros: punto, categoría, estado, costo, orden, exportar y totales del resultado. */
export function StockBrowser({ ctx, warehouses }: { ctx: ErpCtx; warehouses: Warehouse[] }) {
  const active = warehouses.filter((w) => w.active && (!ctx.pointId || w.id === ctx.pointId));
  const [codeOnly] = useCodeSearch();
  const [f, setF] = useState<Filters>(() => {
    try {
      const saved = { ...DEFAULTS, ...(JSON.parse(window.localStorage.getItem(STORAGE) ?? "{}") as Partial<Filters>), q: "" };
      // ?tab=stock&sin_costo=1 (desde «Pendientes» en el inicio): solo lo que tiene unidades y no tiene costo.
      return new URLSearchParams(window.location.search).get("sin_costo") === "1" ? { ...saved, cost: "without", status: "all", warehouse: "" } : saved;
    } catch {
      return DEFAULTS;
    }
  });
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [legacy, setLegacy] = useState(false);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [showMore, setShowMore] = useState(false);
  const seq = useRef(0);
  const warehouse = ctx.pointId ?? f.warehouse;
  // «Ver costos»: si no lo tiene, la base ya manda el costo vacío; aquí solo se ocultan las columnas.
  const canCosts = useCan("costs_view");
  const whName = active.find((w) => w.id === warehouse)?.name;

  function patch(change: Partial<Filters>) {
    setF((cur) => {
      const next = { ...cur, ...change };
      try { window.localStorage.setItem(STORAGE, JSON.stringify({ ...next, q: "" })); } catch { /* opcional */ }
      return next;
    });
    setPage(0);
  }

  useEffect(() => {
    void supabaseBrowser().from("product_categories").select("id,name").eq("store_id", ctx.storeId).eq("active", true).order("name")
      .then(({ data: rows }) => setCategories((rows ?? []) as Array<{ id: string; name: string }>));
  }, [ctx.storeId]);

  async function fetchPage(limit: number, offset: number, over: Partial<Pick<Filters, "active">> = {}): Promise<Result | null> {
    // Casilla «Código»: solo el código exacto, en una sola página.
    if (codeOnly && f.q.trim()) {
      if (offset > 0) return { total: 0, units: 0, value: 0, negative: 0, out: 0, rows: [] };
      const rows = await exactCodeSearch(ctx.storeId, f.q, async (t) => (await fetchPageFor(t, 50, 0, over))?.rows ?? []);
      return {
        total: rows.length, units: rows.reduce((s, r) => s + r.qty, 0),
        value: rows.some((r) => r.cost_price === null) ? null : rows.reduce((s, r) => s + Math.max(r.qty, 0) * Number(r.cost_price), 0),
        negative: rows.filter((r) => r.qty < 0).length, out: rows.filter((r) => r.qty === 0).length, rows,
      };
    }
    return fetchPageFor(f.q, limit, offset, over);
  }

  async function fetchPageFor(q: string, limit: number, offset: number, over: Partial<Pick<Filters, "active">> = {}): Promise<Result | null> {
    const { data: res, error } = await supabaseBrowser().rpc("erp_stock_browse", {
      p_store: ctx.storeId, p_q: q || null, p_category: f.category || null, p_warehouse: warehouse || null, p_status: f.status,
      p_low: f.low, p_cost: f.cost, p_active: over.active ?? f.active, p_sort: f.sort, p_limit: limit, p_offset: offset,
    });
    if (!error) return res as Result;
    if (/erp_stock_browse|Could not find the function|schema cache/i.test(error.message)) {
      // Respaldo mientras no se ejecuta la migración: búsqueda básica.
      setLegacy(true);
      const old = await supabaseBrowser().rpc("erp_stock_page", { p_store: ctx.storeId, p_q: q, p_only_low: f.status === "low", p_limit: Math.min(limit, 100), p_offset: offset });
      if (old.error) throw old.error;
      const rows = (old.data ?? []) as Array<{ id: string; name: string; sku: string | null; cost_price: number | null; total: number; levels: Record<string, number>; total_count: number }>;
      return {
        total: rows[0]?.total_count ?? 0, units: rows.reduce((s, r) => s + r.total, 0), value: rows.some((r) => r.cost_price === null) ? null : rows.reduce((s, r) => s + Math.max(r.total, 0) * Number(r.cost_price), 0),
        negative: 0, out: 0,
        rows: rows.map((r) => ({ ...r, barcode: null, image_url: null, active: true, category: null, qty: r.total })),
      };
    }
    throw error;
  }

  useEffect(() => {
    const id = ++seq.current;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetchPage(f.pageSize, page * f.pageSize);
        if (id !== seq.current) return;
        setData(res);
      } catch (error) {
        if (id === seq.current) void toast("No se pudieron cargar las existencias", "error", errorMessage(error));
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, searchDelay(f.q));
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.storeId, f, page, warehouse, codeOnly]);

  async function exportCsv() {
    try {
      const all = await fetchPage(5000, 0);
      if (!all) return;
      logExport("existencias", all.rows.length);
      const withCost = all.value !== null;
      const header = ["Producto", "Referencia", "Código de barras", "Categoría", ...active.map((w) => w.name), "Total unidades", ...(withCost ? ["Costo unitario", "Valor al costo"] : [])];
      const lines = all.rows.map((r) => [
        r.name, r.sku ?? "", r.barcode ?? "", r.category ?? "", ...active.map((w) => Number(r.levels?.[w.id] ?? 0)),
        Number(r.total), ...(withCost ? [Number(r.cost_price ?? 0), Math.max(r.qty, 0) * Number(r.cost_price ?? 0)] : []),
      ]);
      // Cada punto es una columna de unidades (con total al pie); el valor al costo suma y el costo unitario no.
      await exportTable("existencias", {
        title: "Existencias por punto", head: header, rows: lines,
        columns: header.map((h, i) => (i >= 4 && i < 4 + active.length ? { type: "int" as const, total: "sum" as const, cond: [{ when: "lt" as const, value: 0, tone: "bad" as const }] }
          : h === "Total unidades" ? { type: "int" as const, total: "sum" as const } : h === "Valor al costo" ? { type: "money" as const, total: "sum" as const } : undefined)),
      });
    } catch (error) {
      void toast("No se pudo exportar", "error", errorMessage(error));
    }
  }

  const [printing, setPrinting] = useState(false);
  /**
   * Hoja para verificar el inventario de un punto: lo que dice el sistema que hay (sin precios ni costos), con una casilla
   * «Contado» y un ✓ por producto. Sale con los filtros de la pantalla; con «Todos», solo lo que tiene unidades aquí.
   * Los inactivos que tienen unidades también salen (están en el punto), salvo que se filtre por estado.
   */
  async function printSheet() {
    if (!warehouse || printing) return;
    // La ventana se abre ya (con el toque), si no el navegador la bloquea.
    const w = window.open("", "_blank");
    if (!w) return void toast("El navegador bloqueó la ventana", "warning", "Permite las ventanas emergentes de RemHub para imprimir.");
    w.document.write("<p style=\"font:600 15px system-ui;padding:24px\">Preparando la hoja…</p>");
    setPrinting(true);
    try {
      const [all, access] = await Promise.all([fetchPage(5000, 0, f.active === "active" ? { active: "all" } : {}), getDashboardStore().catch(() => null)]);
      if (!all) { w.close(); return; }
      const qtyOf = (r: Row) => Number(r.levels?.[warehouse] ?? r.qty);
      const rows = all.rows.filter((r) => f.status !== "all" || qtyOf(r) !== 0);
      const level = f.prices >= 1 && f.prices <= 5 ? f.prices : 0;
      const prices = level ? await loadSheetPrices(ctx.storeId, warehouse, rows.map((r) => r.id)) : null;
      logExport("existencias_hoja", rows.length, { lugar: whName ?? warehouse });
      if (all.total > all.rows.length) void toast(`Salen los primeros ${all.rows.length.toLocaleString("es-CO")} de ${all.total.toLocaleString("es-CO")} productos`, "warning", "Para la lista completa, imprime por categoría.");
      const now = new Date().toLocaleString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
      const filters = [
        f.q ? `Búsqueda: «${f.q}»` : "",
        f.category ? `Categoría: ${categories.find((c) => c.id === f.category)?.name ?? ""}` : "",
        f.status !== "all" ? STATUS.find(([k]) => k === f.status)?.[1] ?? "" : "",
        f.active === "inactive" ? "Solo inactivos" : "",
      ].filter(Boolean).join(" · ");
      w.document.open();
      w.document.write(stockSheetHtml({
        place: whName ?? "", store: access?.store?.name ?? "", now, filters, photos: f.photos, photoSize: photoPx(f.photoSize), priceLevel: level || null,
        rows: rows.map((r) => ({
          name: r.name, sku: r.sku, barcode: r.barcode, active: r.active, image: r.image_url, thumb: thumbUrl(r.image_url), qty: qtyOf(r),
          price: prices ? prices.get(r.id)?.[level - 1] ?? null : null,
        })),
      }));
      w.document.close();
    } catch (error) {
      w.close();
      void toast("No se pudo armar la hoja", "error", errorMessage(error));
    } finally {
      setPrinting(false);
    }
  }

  const activeFilters = useMemo(() => {
    const chips: Array<[keyof Filters, string]> = [];
    if (f.category) chips.push(["category", `Categoría: ${categories.find((c) => c.id === f.category)?.name ?? "…"}`]);
    if (f.warehouse && !ctx.pointId) chips.push(["warehouse", `Lugar: ${whName ?? "…"}`]);
    if (f.status !== "all") chips.push(["status", STATUS.find(([k]) => k === f.status)?.[1] ?? f.status]);
    if (f.cost !== "all") chips.push(["cost", f.cost === "with" ? "Con costo" : "Sin costo"]);
    if (f.active !== "active") chips.push(["active", f.active === "inactive" ? "Inactivos" : "Activos e inactivos"]);
    return chips;
  }, [f, categories, whName, ctx.pointId]);

  const totalCount = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(totalCount / f.pageSize));
  const rows = data?.rows ?? [];
  const showCost = canCosts && data?.value !== null;

  return (
    <Panel
      title="Existencias por bodega"
      subtitle={whName ? `Revisando: ${whName}. Los filtros de estado usan las cantidades de este lugar. «Imprimir / PDF» saca la hoja para verificarlo.` : "Filtra por lugar, categoría y estado. Elige un punto o bodega para imprimir su hoja de verificación."}
      actions={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ExportGate>
            <span className="inline-flex items-center gap-2" title={warehouse ? "Hoja para verificar el inventario de este lugar (sin precios ni costos). En la ventana de impresión elige «Guardar como PDF»." : "Primero elige el punto o la bodega"}>
              <Btn variant="ghost" onClick={() => void printSheet()} disabled={!warehouse || printing}>
                <span className="inline-flex items-center gap-1.5"><Printer size={14} /> {printing ? "Preparando…" : "Imprimir / PDF"}</span>
              </Btn>
              <select value={f.photos ? photoPx(f.photoSize) : 0} aria-label="Fotos en la hoja"
                onChange={(e) => { const v = Number(e.target.value); patch(v ? { photos: true, photoSize: v } : { photos: false }); }}
                className="rounded-lg border px-1.5 py-1 text-xs" style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)", color: "var(--t-text)" }}
                title="Tamaño de las fotos en la hoja (más grandes = menos productos por hoja)">
                <option value={0}>sin fotos</option>
                {PHOTO_SIZES.map((s) => <option key={s.px} value={s.px}>fotos {s.label}</option>)}
              </select>
              <select value={f.prices} onChange={(e) => patch({ prices: Number(e.target.value) })} aria-label="Precios en la hoja"
                className="rounded-lg border px-1.5 py-1 text-xs" style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)", color: "var(--t-text)" }}
                title="Precio de venta del punto que sale en la hoja (como lo cobra su POS)">
                <option value={0}>sin precios</option>
                {[1, 2, 3, 4, 5].map((l) => <option key={l} value={l}>precios P{l}</option>)}
              </select>
            </span>
          </ExportGate>
          <ExportGate><Btn variant="ghost" onClick={() => void exportCsv()}><span className="inline-flex items-center gap-1.5"><Download size={14} /> Excel</span></Btn></ExportGate>
        </div>
      }
    >
      {legacy ? (
        <p className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          Para usar todos los filtros ejecuta en Supabase la migración <b>20261025_existencias_filtros.sql</b>. Mientras tanto funciona la búsqueda básica.
        </p>
      ) : null}

      <div className="grid gap-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-60" />
            <input className={field} style={{ ...inputStyle, paddingLeft: "2.2rem" }} placeholder="Buscar por nombre, SKU o código de barras…" value={f.q} onChange={(e) => patch({ q: e.target.value })} />
          </div>
          <CodeToggle />
          <ProductPhotoButton storeId={ctx.storeId} pickLabel="Ver existencias" onPick={(h) => patch({ q: photoFilterText(h) })} />
        </div>
        <select className={`${field} ${showMore ? "" : "hidden"} sm:block`} style={inputStyle} value={warehouse} disabled={Boolean(ctx.pointId)} onChange={(e) => patch({ warehouse: e.target.value })} aria-label="Punto o bodega">
          <option value="">🏬 Todos los lugares (total)</option>
          {active.map((w) => <option key={w.id} value={w.id}>{w.kind === "point" ? "📍" : "🏬"} {w.name}</option>)}
        </select>
        <select className={`${field} ${showMore ? "" : "hidden"} sm:block`} style={inputStyle} value={f.category} onChange={(e) => patch({ category: e.target.value })} aria-label="Categoría">
          <option value="">🗂️ Todas las categorías</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="button" onClick={() => setShowMore((v) => !v)} className="inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-semibold" style={{ ...inputStyle, borderColor: showMore ? "var(--t-accent)" : inputStyle.borderColor }}>
          <Filter size={15} /> Más filtros
        </button>
      </div>

      <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
        {STATUS.filter(([k]) => k !== "elsewhere" || warehouse).map(([k, label, color]) => (
          <button
            key={k}
            type="button"
            onClick={() => patch({ status: k })}
            className="shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition"
            style={f.status === k ? { background: color, borderColor: "transparent", color: "#fff" } : { borderColor: "var(--t-card-border)" }}
          >
            {k === "low" ? `${label} (1–${f.low})` : k === "over" ? `${label} (+${f.low})` : label}
          </button>
        ))}
      </div>

      {showMore ? (
        <div className="mt-2 grid gap-2 rounded-2xl border p-3 sm:grid-cols-2 lg:grid-cols-5" style={{ borderColor: "var(--t-card-border)" }}>
          <label className="text-xs font-semibold" style={{ color: "var(--t-muted)" }}>
            Mínimo / stock bajo hasta
            <input type="number" min={0} className={`${field} mt-1`} style={inputStyle} value={f.low} onChange={(e) => patch({ low: Math.max(0, Number(e.target.value) || 0) })} />
          </label>
          <label className="text-xs font-semibold" style={{ color: "var(--t-muted)" }}>
            Costo
            <select className={`${field} mt-1`} style={inputStyle} value={f.cost} onChange={(e) => patch({ cost: e.target.value })}>
              <option value="all">Todos</option><option value="with">Con costo</option><option value="without">Sin costo</option>
            </select>
          </label>
          <label className="text-xs font-semibold" style={{ color: "var(--t-muted)" }}>
            Estado del producto
            <select className={`${field} mt-1`} style={inputStyle} value={f.active} onChange={(e) => patch({ active: e.target.value })}>
              <option value="active">Activos</option><option value="inactive">Inactivos</option><option value="all">Todos</option>
            </select>
          </label>
          <label className="text-xs font-semibold" style={{ color: "var(--t-muted)" }}>
            Ordenar por
            <select className={`${field} mt-1`} style={inputStyle} value={f.sort} onChange={(e) => patch({ sort: e.target.value })}>
              <option value="name">Nombre (A–Z)</option>
              <option value="qty_desc">Más existencias</option>
              <option value="qty_asc">Menos existencias</option>
              {canCosts ? <option value="value_desc">Mayor valor</option> : null}
              {canCosts ? <option value="cost_desc">Mayor costo</option> : null}
              <option value="recent">Más recientes</option>
            </select>
          </label>
          <label className="text-xs font-semibold" style={{ color: "var(--t-muted)" }}>
            Productos por página
            <select className={`${field} mt-1`} style={inputStyle} value={f.pageSize} onChange={(e) => patch({ pageSize: Number(e.target.value) })}>
              {[25, 50, 100, 200].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
      ) : null}

      {activeFilters.length ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {activeFilters.map(([key, label]) => (
            <button key={key} type="button" onClick={() => patch({ [key]: DEFAULTS[key] } as Partial<Filters>)} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: "color-mix(in oklab, var(--t-accent) 16%, transparent)" }}>
              {label} <X size={12} />
            </button>
          ))}
          <button type="button" onClick={() => patch({ ...DEFAULTS, q: f.q, pageSize: f.pageSize })} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs" style={{ borderColor: "var(--t-card-border)", color: "var(--t-muted)" }}>
            <RotateCcw size={12} /> Limpiar filtros
          </button>
        </div>
      ) : null}

      <div className={`mt-3 grid grid-cols-2 gap-2 ${showCost ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
        {[
          ["Productos", String(totalCount), "var(--t-text)"],
          ["Unidades", String(data?.units ?? 0), (data?.units ?? 0) < 0 ? "#ef4444" : "var(--t-text)"],
          ...(showCost ? [["Valor a costo", money(data?.value ?? 0), "var(--t-text)"]] : []),
          ["Agotados / negativos", `${data?.out ?? 0} / ${data?.negative ?? 0}`, (data?.negative ?? 0) > 0 ? "#ef4444" : "var(--t-text)"],
        ].map(([label, value, color]) => (
          <div key={label} className="rounded-xl border px-3 py-2" style={{ borderColor: "var(--t-card-border)" }}>
            <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>{label}</p>
            <p className="text-base font-black tabular-nums" style={{ color }}>{loading && !data ? "…" : value}</p>
          </div>
        ))}
      </div>

      <div className="mt-3">
        {loading && rows.length === 0 ? (
          <SkeletonList rows={5} avatar={false} label="Cargando…" />
        ) : rows.length === 0 ? (
          <Empty text="Ningún producto coincide con estos filtros." />
        ) : (
          <>
          {/* Celular: una tarjeta por producto (sin tabla que se corre de lado). */}
          <ul className="space-y-2 md:hidden" style={{ opacity: loading ? 0.6 : 1 }}>
            {rows.map((p) => {
              const tone = p.total < 0 || p.total === 0 ? "#ef4444" : p.total <= f.low ? "#f59e0b" : "#22c55e";
              return (
                <li key={p.id} className="rounded-2xl border p-2.5" style={{ borderColor: "var(--t-card-border)", background: "var(--t-card-bg)", opacity: p.active ? 1 : 0.55 }}>
                  <div className="flex items-center gap-2.5">
                    <Thumb src={p.image_url} size={52} zoom alt={p.name} />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-[13px] font-bold leading-snug">{p.name}</p>
                      <p className="truncate text-[11px]" style={{ color: "var(--t-muted)" }}>{[p.sku, p.category].filter(Boolean).join(" · ") || "—"}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-xl font-black leading-none tabular-nums" style={{ color: tone }}>{p.total}</p>
                      <p className="text-[10px] font-semibold uppercase" style={{ color: "var(--t-muted)" }}>total</p>
                    </div>
                  </div>
                  <div className="mt-2 flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none]">
                    {active.map((w) => {
                      const q = p.levels?.[w.id] ?? 0;
                      const mine = w.id === warehouse;
                      return (
                        <span key={w.id} className="shrink-0 rounded-lg border px-2 py-1 text-[11px]" style={{ borderColor: mine ? "var(--t-accent)" : "var(--t-card-border)", background: mine ? "color-mix(in oklab, var(--t-accent) 12%, transparent)" : undefined }}>
                          <span style={{ color: "var(--t-muted)" }}>{w.name}</span> <b className="tabular-nums" style={{ color: q < 0 ? "#ef4444" : q === 0 ? "var(--t-muted)" : undefined }}>{q}</b>
                        </span>
                      );
                    })}
                  </div>
                  {showCost ? (
                    <p className="mt-1.5 text-[11px]" style={{ color: "var(--t-muted)" }}>Costo <b style={{ color: "var(--t-text)" }}>{money(p.cost_price)}</b> · Valor <b style={{ color: "var(--t-text)" }}>{money(Math.max(p.qty, 0) * Number(p.cost_price ?? 0))}</b></p>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className={`${tableWrap} hidden md:block`} style={{ borderColor: "var(--t-card-border)", opacity: loading ? 0.6 : 1 }}>
            <table className="rt w-full min-w-[680px]">
              <thead style={{ color: "var(--t-muted)" }}>
                <tr>
                  <th className={th}>Producto</th>
                  {active.map((w) => (
                    <th key={w.id} className={`${th} text-right`} style={w.id === warehouse ? { color: "var(--t-accent)" } : undefined}>{w.name}</th>
                  ))}
                  <th className={`${th} text-right`}>Total</th>
                  {showCost ? <th className={`${th} text-right`}>Costo</th> : null}
                  {showCost ? <th className={`${th} text-right`}>Valor</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className="border-t" style={{ borderColor: "var(--t-card-border)", opacity: p.active ? 1 : 0.55 }}>
                    <td className={td}>
                      <div className="flex items-center gap-2.5">
                        <Thumb src={p.image_url} size={44} zoom alt={p.name} />
                        <div className="min-w-0">
                          <div className="font-semibold">{p.name}</div>
                          <div className="text-xs" style={{ color: "var(--t-muted)" }}>{[p.sku, p.category].filter(Boolean).join(" · ") || "—"}</div>
                        </div>
                      </div>
                    </td>
                    {active.map((w) => {
                      const q = p.levels?.[w.id] ?? 0;
                      return (
                        <td key={w.id} className={`${td} text-right tabular-nums`} style={{ fontWeight: w.id === warehouse ? 800 : 500, color: q < 0 ? "#ef4444" : q === 0 ? "var(--t-muted)" : undefined, background: w.id === warehouse ? "color-mix(in oklab, var(--t-accent) 7%, transparent)" : undefined }}>
                          {q}
                        </td>
                      );
                    })}
                    <td className={`${td} text-right tabular-nums`} style={{ fontWeight: 800, color: p.total < 0 ? "#ef4444" : p.total === 0 ? "#ef4444" : p.total <= f.low ? "#f59e0b" : undefined }}>{p.total}</td>
                    {showCost ? <td className={`${td} text-right tabular-nums`}>{money(p.cost_price)}</td> : null}
                    {showCost ? <td className={`${td} text-right tabular-nums`}>{money(Math.max(p.qty, 0) * Number(p.cost_price ?? 0))}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: "var(--t-muted)" }}>
        <span>{totalCount} producto(s) · página {page + 1} de {pages}</span>
        <div className="flex gap-2">
          <Btn variant="ghost" disabled={page === 0} onClick={() => setPage((v) => Math.max(0, v - 1))}>← Anterior</Btn>
          <Btn variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage((v) => v + 1)}>Siguiente →</Btn>
        </div>
      </div>
    </Panel>
  );
}
