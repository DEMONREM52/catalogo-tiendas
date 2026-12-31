"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { ScrollButtons } from "@/components/ui/ScrollButtons";
import { AnimatePresence, m as motion } from "framer-motion";
import { ClipboardList, Eye, Loader2, Minus, Pencil, Plus, RotateCcw, Search, Send, SlidersHorizontal, X } from "lucide-react";
import { getDashboardStore, type DashboardStore } from "@/lib/store-utils";
import { errorText, fiscalRpc } from "@/lib/fiscal/client";
import { useRunOnChange } from "../inventario/shared";
import { Thumb } from "../inventario/LineEditor";
import { NewStockRequest, type PointOption, type PrefillLine } from "../pedidos/internos/NewStockRequest";
import { Badge, Button, EmptyState, ErrorBox, Skeleton, fmtMoney, fmtNumber, inputCls, inputStyle } from "../fiscal/ui";
import { PhotoSearchButton } from "../PhotoSearchControls";
import { useErpFinderSource } from "../useErpFinder";
import { useCan } from "@/lib/permission-runtime";
import { searchDelay } from "@/lib/search-timing";
import { ScanButton } from "@/components/scan/ScanButton";
import { CodeToggle } from "@/components/products/CodeToggle";
import { exactCodeSearch, useCodeSearch } from "@/lib/products/code-search";

type StockFilter = "all" | "has" | "missing" | "elsewhere";
type StatusFilter = "active" | "inactive" | "all";
type SortKey = "name" | "here" | "elsewhere" | "total";

type Item = {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  product_no?: number | null;
  image_url: string | null;
  active: boolean;
  /** Precio 1 del punto (con su regla, 20261336); antes era el de la madre. */
  price: number | null;
  /** Precio 1 de la madre y si el punto le cambia el precio (20261336). */
  base_price?: number | null;
  has_rule?: boolean;
  cost: number | null;
  here: number;
  elsewhere: number;
  total: number;
  levels: Record<string, number>;
};

type BrowseResult = {
  ok: boolean;
  code?: string;
  message?: string;
  total: number;
  counts: Record<StockFilter, number>;
  items: Item[];
  points: PointOption[];
  categories: Array<{ id: string; name: string }>;
  my_point: string | null;
  point_id: string | null;
  /** Punto cuyo precio se muestra (el que se mira, o el del usuario si ese no es suyo). */
  price_point_id?: string | null;
  price_point_name?: string | null;
  can_edit: boolean;
  can_request: boolean;
  show_cost: boolean;
};

const PAGE = 40;

const STOCK_CHIPS: Array<{ value: StockFilter; label: (point: string) => string; hint: string }> = [
  { value: "all", label: () => "Todos", hint: "Todos los productos" },
  { value: "has", label: (p) => `Hay en ${p}`, hint: "Con existencias en el punto elegido" },
  { value: "missing", label: (p) => `No hay en ${p}`, hint: "Agotados o sin existencias en el punto elegido" },
  { value: "elsewhere", label: () => "No hay aquí, sí en otro punto", hint: "Agotados en el punto elegido que sí hay en otra sede o bodega (para pedir)" },
];

const STATUS_CHIPS: Array<{ value: StatusFilter; label: string }> = [
  { value: "active", label: "Activos" },
  { value: "inactive", label: "Inactivos" },
  { value: "all", label: "Todos" },
];

const shortName = (name: string) => name.replace(/^(sede|punto|bodega)\s+/i, "");

/** Lista general de productos: todos los productos con lo que hay en cada punto (solo lectura). */
export default function ProductListPage() {
  const router = useRouter();
  const [store, setStore] = useState<DashboardStore | null>(null);
  const canCreate = useCan("products_create");
  const [fatal, setFatal] = useState<string | null>(null);
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [codeOnly] = useCodeSearch();
  const [point, setPoint] = useState("");
  const [category, setCategory] = useState("");
  const [stock, setStock] = useState<StockFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [sort, setSort] = useState<SortKey>("name");
  // En el celular los filtros (punto, categoría, orden, estado) van plegados para que se vea la lista.
  const [showFilters, setShowFilters] = useState(false);
  const [data, setData] = useState<BrowseResult | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Map<string, Item>>(() => new Map());
  // Cuántas de cada producto elegido (se escribe en la tarjeta; por defecto 1).
  const [qtys, setQtys] = useState<Record<string, number>>({});
  const [focusId, setFocusId] = useState<string | null>(null);
  const [requestKey, setRequestKey] = useState<number | null>(null);
  const [requestTo, setRequestTo] = useState("");
  const reqId = useRef(0);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const finderSource = useErpFinderSource(store?.id, { priceLevel: 1 });
  const sentinel = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void getDashboardStore()
      .then((access) => (access.store ? setStore(access.store) : setFatal("No tienes acceso a ninguna tienda.")))
      .catch((err) => setFatal(errorText(err)));
  }, []);

  // Búsqueda con pausa corta para no consultar en cada tecla.
  useEffect(() => {
    const t = window.setTimeout(() => setQ(qInput.trim()), searchDelay(qInput));
    return () => window.clearTimeout(t);
  }, [qInput]);

  // Atajo: «/» enfoca el buscador.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const filters = useMemo(() => ({ q, point_id: point || null, category_id: category || null, stock, status, sort }), [q, point, category, stock, status, sort]);

  const fetchPage = useCallback(async (offset: number) => {
    if (!store) return null;
    // Casilla «Código»: solo el código exacto (1598 no trae 15980), en una sola página.
    if (codeOnly && filters.q.trim()) {
      if (offset > 0) return null;
      let first: BrowseResult | null = null;
      const run = async (t: string) => {
        const r = await fiscalRpc<BrowseResult>("erp_product_catalog_browse", { p_store: store.id, p_filters: { ...filters, q: t }, p_limit: PAGE, p_offset: 0 });
        if (!r.ok) throw new Error(r.message ?? "No se pudo cargar la lista.");
        first ??= r;
        return r.items;
      };
      const items = await exactCodeSearch(store.id, filters.q, run);
      const base = first as BrowseResult | null;
      return base ? { ...base, items, total: items.length } : null;
    }
    return fiscalRpc<BrowseResult>("erp_product_catalog_browse", { p_store: store.id, p_filters: filters, p_limit: PAGE, p_offset: offset });
  }, [store, filters, codeOnly]);

  const load = useCallback(async () => {
    if (!store) return;
    const id = ++reqId.current;
    setLoading(true);
    try {
      const res = await fetchPage(0);
      if (id !== reqId.current || !res) return;
      if (!res.ok) throw new Error(res.message ?? "No se pudo cargar la lista.");
      setData(res);
      setItems(res.items);
      setError(null);
    } catch (err) {
      if (id === reqId.current) setError(errorText(err));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [store, fetchPage]);
  useRunOnChange(load);

  const hasMore = Boolean(data && items.length < data.total);
  const loadMore = useCallback(async () => {
    if (loadingMore || loading || !hasMore) return;
    const id = reqId.current;
    setLoadingMore(true);
    try {
      const res = await fetchPage(items.length);
      if (id !== reqId.current || !res?.ok) return;
      setItems((cur) => {
        const seen = new Set(cur.map((i) => i.id));
        return [...cur, ...res.items.filter((i) => !seen.has(i.id))];
      });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, loading, hasMore, fetchPage, items.length]);

  // Carga automática al llegar al final de la lista.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void loadMore();
    }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore]);

  const points = useMemo(() => data?.points ?? [], [data]);
  const pointId = point || data?.point_id || "";
  const pointName = points.find((p) => p.id === pointId)?.name ?? "este punto";
  const others = points.filter((p) => p.id !== pointId);
  const pointLabel = (id: string) => points.find((p) => p.id === id)?.name ?? "Otro";
  const filtersOn = Boolean(q || category || stock !== "all" || status !== "active" || sort !== "name");
  const extraFilters = [category, sort !== "name", status !== "active", stock !== "all", point && point !== data?.point_id].filter(Boolean).length;

  function resetFilters() {
    setQInput("");
    setQ("");
    setCategory("");
    setStock("all");
    setStatus("active");
    setSort("name");
  }

  // La selección para pedir queda guardada en este equipo (si sales por error, sigue ahí al volver).
  const draftKey = store ? `remhub:lista-pedido:${store.id}` : null;
  const restored = useRef(false);
  useEffect(() => {
    if (!draftKey || restored.current) return;
    restored.current = true;
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const d = JSON.parse(raw) as { items?: Item[]; qtys?: Record<string, number>; to?: string; at?: number };
      // Borradores de más de 7 días se descartan.
      if (!d.items?.length || (d.at && Date.now() - d.at > 7 * 864e5)) return;
      window.setTimeout(() => { setSelected(new Map(d.items!.map((i) => [i.id, i]))); if (d.qtys) setQtys(d.qtys); if (d.to) setRequestTo(d.to); }, 0);
    } catch { /* sin almacenamiento */ }
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey || !restored.current) return;
    try {
      if (selected.size) window.localStorage.setItem(draftKey, JSON.stringify({ items: [...selected.values()], qtys, to: requestTo, at: Date.now() }));
      else window.localStorage.removeItem(draftKey);
    } catch { /* sin almacenamiento */ }
  }, [draftKey, selected, qtys, requestTo]);
  // Con la barra «para pedir» abierta se esconde el botón de tema del celular (se montaba encima).
  useEffect(() => {
    document.body.classList.toggle("has-bottom-tray", selected.size > 0);
    return () => document.body.classList.remove("has-bottom-tray");
  }, [selected.size]);

  function toggle(item: Item) {
    const on = !selected.has(item.id);
    setSelected((cur) => {
      const next = new Map(cur);
      if (next.has(item.id)) next.delete(item.id);
      else next.set(item.id, item);
      return next;
    });
    setQtys((cur) => {
      const next = { ...cur };
      if (on) next[item.id] = next[item.id] ?? 1;
      else delete next[item.id];
      return next;
    });
    // Al elegirlo, el cuadro de cantidad queda listo para escribir (p. ej. 5) y seguir con el siguiente.
    setFocusId(on ? item.id : null);
  }
  const setQty = (id: string, qty: number) => setQtys((cur) => ({ ...cur, [id]: Math.min(100000, Math.max(1, Math.floor(qty) || 1)) }));
  const qtyOf = (id: string) => qtys[id] ?? 1;
  const totalUnits = [...selected.keys()].reduce((s, id) => s + qtyOf(id), 0);

  // A quién pedir por defecto: el punto (distinto al mío) que tiene más de lo seleccionado.
  const suggestedTo = useMemo(() => {
    const score = new Map<string, number>();
    for (const item of selected.values()) {
      for (const [wh, qty] of Object.entries(item.levels)) {
        if (wh !== pointId && qty > 0) score.set(wh, (score.get(wh) ?? 0) + 1);
      }
    }
    return [...score.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? others[0]?.id ?? "";
  }, [selected, pointId, others]);
  const askTo = requestTo && requestTo !== pointId ? requestTo : suggestedTo;

  const prefill: PrefillLine[] = useMemo(
    () => [...selected.values()].map((i) => ({ product_id: i.id, name: i.name, sku: i.sku, qty: qtys[i.id] ?? 1, levels: i.levels })),
    [selected, qtys],
  );

  if (fatal) return <ErrorBox message={fatal} />;
  if (!store || (!data && loading)) return <Skeleton rows={6} />;
  if (!data && error) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!data) return null;

  const canRequest = data.can_request && points.length > 1;

  return (
    <main className={`space-y-4 ${selected.size ? "pb-40 sm:pb-28" : ""}`}>
      <section className="relative overflow-hidden rounded-[28px] border p-4 sm:p-6" style={{ borderColor: "var(--t-card-border)", background: "color-mix(in oklab, var(--t-card-bg) 94%, transparent)" }}>
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full blur-3xl" style={{ background: "color-mix(in oklab, var(--t-accent) 16%, transparent)" }} />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="hidden text-xs font-bold uppercase tracking-[0.2em] sm:block" style={{ color: "var(--t-accent)" }}>{store.name} · todos los puntos</p>
            <h1 className="flex items-center gap-2 text-xl font-black sm:mt-1 sm:text-3xl"><ClipboardList size={22} /> Lista general de productos</h1>
            <p className="hidden sm:block mt-1 max-w-2xl text-sm" style={{ color: "var(--t-muted)" }}>
              Mira todo lo que maneja la tienda y cuánto hay en cada punto o bodega. Filtra lo que falta en tu sede y pídelo en un clic.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {data.can_edit ? (
              <>
                <Badge tone="good"><Pencil size={12} /> Puedes editar</Badge>
                {canCreate ? <Link prefetch={false} href="/dashboard/products/crear" className="inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold text-white shadow-lg transition hover:-translate-y-0.5" style={{ background: "linear-gradient(135deg, var(--t-accent), var(--t-accent2, var(--t-accent)))" }}>
                  <Plus size={16} /> Nuevo producto
                </Link> : null}
              </>
            ) : (
              <Badge tone="info" title="Tu usuario puede ver la lista, pero no crear, editar ni desactivar productos"><Eye size={12} /> Solo lectura</Badge>
            )}
          </div>
        </div>
      </section>

      <section className="sticky top-0 z-20 -mx-1 space-y-2 rounded-[22px] border p-2.5 backdrop-blur-md sm:space-y-2.5 sm:p-4" style={{ borderColor: "var(--t-card-border)", background: "color-mix(in oklab, var(--t-bg-base) 90%, transparent)" }}>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_14rem_12rem_11rem]">
          <div className="flex gap-2">
          <CodeToggle className="order-last" onChange={() => searchRef.current?.focus()} />
          <div className="relative min-w-0 flex-1">
            <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60" />
            <input
              ref={searchRef}
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="Nombre, código o código de barras…  ( / )"
              className={inputCls}
              style={{ ...inputStyle, paddingLeft: "2.4rem", paddingRight: qInput ? "4.6rem" : "2.8rem" }}
              aria-label="Buscar productos"
              data-product-search
            />
            {qInput ? (
              <button type="button" onClick={() => setQInput("")} className="absolute right-11 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full opacity-70 hover:opacity-100" aria-label="Limpiar búsqueda">
                <X size={14} />
              </button>
            ) : null}
            <PhotoSearchButton
              source={finderSource}
              pickLabel="Ver en la lista"
              subtitle="Toma una foto del producto o escribe su nombre o código para ver cuánto hay en cada punto."
              storageKey={`lista:${store.id}`}
              className="absolute right-1.5 top-1/2 h-8 -translate-y-1/2 border-0 px-2"
              style={{ background: "color-mix(in oklab, var(--t-accent) 12%, transparent)" }}
              onPick={(hit) => {
                // Se filtra la lista por el código del producto elegido.
                const code = hit.code ?? hit.name;
                setQInput(code);
                setQ(code);
                setStock("all");
                setStatus("all");
              }}
            />
          </div>
          <ScanButton onCode={(c) => { setQInput(c); setQ(c); }} />
          <button type="button" onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}
            className="relative inline-flex shrink-0 items-center gap-1.5 rounded-2xl border px-3 text-xs font-bold sm:hidden"
            style={showFilters || extraFilters ? { borderColor: "var(--t-accent)", color: "var(--t-accent)" } : { borderColor: "var(--t-card-border)" }}>
            <SlidersHorizontal size={15} /> Filtros
            {extraFilters ? <span className="grid h-5 min-w-5 place-items-center rounded-full px-1 text-[10px] text-white" style={{ background: "var(--t-accent)" }}>{extraFilters}</span> : null}
          </button>
          </div>
          <label className={`relative ${showFilters ? "block" : "hidden"} sm:block`} title="El punto con el que se comparan las existencias">
            <span className="pointer-events-none absolute left-3 top-1 text-[10px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>Ver existencias en</span>
            <select value={pointId} onChange={(e) => setPoint(e.target.value)} className={`${inputCls} pb-1.5 pt-4`} style={inputStyle}>
              {points.map((p) => (
                <option key={p.id} value={p.id}>{p.kind === "point" ? "📍" : "🏬"} {p.name}{p.id === data.my_point ? " (mi punto)" : ""}</option>
              ))}
            </select>
          </label>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputCls} ${showFilters ? "" : "hidden"} sm:block`} style={inputStyle} aria-label="Categoría">
            <option value="">Todas las categorías</option>
            {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={`${inputCls} ${showFilters ? "" : "hidden"} sm:block`} style={inputStyle} aria-label="Ordenar">
            <option value="name">Orden: nombre</option>
            <option value="here">Menos existencias aquí</option>
            <option value="elsewhere">Más en otros puntos</option>
            <option value="total">Más existencias en total</option>
          </select>
        </div>

        <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
          {STOCK_CHIPS.map((chip) => (
            <Chip key={chip.value} active={stock === chip.value} onClick={() => setStock(chip.value)} title={chip.hint} count={data.counts?.[chip.value]} tone={chip.value === "missing" ? "bad" : chip.value === "elsewhere" ? "warn" : chip.value === "has" ? "good" : undefined}>
              {chip.label(shortName(pointName))}
            </Chip>
          ))}
          <span className="mx-1 hidden h-5 w-px sm:block" style={{ background: "var(--t-card-border)" }} />
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            {STATUS_CHIPS.map((chip) => (
              <Chip key={chip.value} active={status === chip.value} onClick={() => setStatus(chip.value)} small>
                {chip.label}
              </Chip>
            ))}
          </span>
          {filtersOn ? (
            <button type="button" onClick={resetFilters} className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold opacity-75 transition hover:opacity-100">
              <RotateCcw size={12} /> Quitar filtros
            </button>
          ) : null}
        </div>
        {showFilters ? (
          <div className="grid grid-cols-2 gap-2 sm:hidden">
            <select value={stock} onChange={(e) => setStock(e.target.value as StockFilter)} className={inputCls} style={inputStyle} aria-label="Existencias">
              {STOCK_CHIPS.map((chip) => (
                <option key={chip.value} value={chip.value}>
                  {chip.label(shortName(pointName))}{data.counts?.[chip.value] != null ? ` (${fmtNumber(data.counts[chip.value])})` : ""}
                </option>
              ))}
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className={inputCls} style={inputStyle} aria-label="Mostrar">
              {STATUS_CHIPS.map((chip) => <option key={chip.value} value={chip.value}>{chip.value === "all" ? "Activos e inactivos" : chip.label}</option>)}
            </select>
            {filtersOn ? (
              <button type="button" onClick={resetFilters} className="col-span-2 inline-flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-semibold opacity-75">
                <RotateCcw size={12} /> Quitar filtros
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="flex items-center justify-between gap-2 px-1 text-xs" style={{ color: "var(--t-muted)" }}>
        <span className="flex items-center gap-2">
          {loading ? <Loader2 size={13} className="animate-spin" /> : null}
          {fmtNumber(data.total)} producto{data.total === 1 ? "" : "s"}
          {stock !== "all" ? <b className="sm:hidden"> · {STOCK_CHIPS.find((c) => c.value === stock)?.label(shortName(pointName))}</b> : null}
          {category ? <b className="sm:hidden"> · {data.categories.find((c) => c.id === category)?.name}</b> : null}
          {canRequest ? " · toca un producto para agregarlo al pedido" : ""}
        </span>
        {error ? <span style={{ color: "#dc2626" }}>{error}</span> : null}
      </div>

      {items.length === 0 && !loading ? (
        <EmptyState
          icon={stock === "missing" || stock === "elsewhere" ? "🎉" : "🔎"}
          title={stock === "missing" ? `No falta nada en ${pointName}` : stock === "elsewhere" ? "Nada para pedir con estos filtros" : "No hay productos con estos filtros"}
          text={filtersOn ? "Prueba con otra búsqueda o quita los filtros." : undefined}
          action={filtersOn ? <Button onClick={resetFilters} icon={<RotateCcw size={14} />}>Quitar filtros</Button> : undefined}
        />
      ) : (
        <ul className={`grid gap-2 transition-opacity md:grid-cols-2 2xl:grid-cols-3 ${loading ? "opacity-60" : ""}`}>
          {items.map((item) => (
            <ProductRow
              key={item.id}
              item={item}
              pointId={pointId}
              pointName={pointName}
              pointLabel={pointLabel}
              showCost={data.show_cost}
              pricePoint={data.price_point_name ?? null}
              canEdit={data.can_edit}
              selectable={canRequest}
              selected={selected.has(item.id)}
              onToggle={() => toggle(item)}
              qty={qtyOf(item.id)}
              onQty={(n) => setQty(item.id, n)}
              autoFocusQty={focusId === item.id}
            />
          ))}
        </ul>
      )}

      {hasMore ? (
        <div ref={sentinel} className="flex justify-center py-3">
          <Button onClick={() => void loadMore()} busy={loadingMore}>Cargar más ({fmtNumber(data.total - items.length)} restantes)</Button>
        </div>
      ) : null}

      {/* Subir y bajar rápido (encima de la barra «para pedir» si está abierta). */}
      <ScrollButtons bottomOffset={selected.size ? 168 : 20} />
      {/* Fuera del contenedor animado de la página (si no, «fixed» no queda pegado a la pantalla y la barra se va al final). */}
      {typeof document !== "undefined" ? createPortal(
        <>
          <AnimatePresence>
            {selected.size ? (
              <motion.div
                key="tray"
                initial={{ y: 100, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 100, opacity: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
                className="fixed inset-x-2 z-[60] mx-auto max-w-3xl rounded-2xl border p-2.5 shadow-[0_18px_60px_rgba(0,0,0,0.45)] sm:inset-x-3 sm:flex sm:items-center sm:gap-3 sm:p-3"
                style={{ bottom: "max(0.5rem, env(safe-area-inset-bottom))", borderColor: "color-mix(in oklab, var(--t-accent) 55%, var(--t-card-border))", background: "var(--t-bg-base)", color: "var(--t-text)" }}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <motion.span key={selected.size} initial={{ scale: 1.4 }} animate={{ scale: 1 }}
                    className="grid h-10 min-w-10 shrink-0 place-items-center rounded-xl px-2 text-base font-black text-white" style={{ background: "var(--t-accent)" }}>
                    {selected.size}
                  </motion.span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-black">producto{selected.size === 1 ? "" : "s"} · {fmtNumber(totalUnits)} und. para pedir <span className="text-[10px] font-semibold" style={{ color: "var(--t-muted)" }}>· guardado</span></p>
                    <p className="truncate text-xs" style={{ color: "var(--t-muted)" }}>{[...selected.values()].map((i) => `${qtyOf(i.id)} × ${i.name}`).join(" · ")}</p>
                  </div>
                  <button type="button" onClick={() => { setSelected(new Map()); setQtys({}); }} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border" style={{ borderColor: "var(--t-card-border)" }} aria-label="Vaciar selección" title="Vaciar">
                    <X size={15} />
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-2 sm:mt-0 sm:shrink-0">
                  <label className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
                    <span className="pointer-events-none absolute left-3 top-1 text-[9px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>Pedir a</span>
                    <select value={askTo} onChange={(e) => setRequestTo(e.target.value)} className="w-full rounded-xl border px-3 pb-1.5 pt-4 text-sm font-bold" style={inputStyle}>
                      {others.map((p) => <option key={p.id} value={p.id}>{p.kind === "point" ? "📍" : "🏬"} {p.name}</option>)}
                    </select>
                  </label>
                  <Link prefetch={false} href={`/dashboard/etiquetas?productos=${[...selected.keys()].slice(0, 150).map((id) => `${id}:${qtyOf(id)}`).join(",")}`}
                    className="inline-flex h-11 shrink-0 items-center gap-1 rounded-xl border px-3 text-sm font-bold" style={{ borderColor: "var(--t-card-border)" }}
                    title="Imprimir etiquetas de estos productos con estas cantidades">
                    🏷️ <span className="hidden sm:inline">Etiquetas</span>
                  </Link>
                  <button type="button" onClick={() => setRequestKey(Date.now())}
                    className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-4 text-sm font-black text-white shadow-lg"
                    style={{ background: "linear-gradient(135deg, var(--t-accent), var(--t-accent2, var(--t-accent)))" }}>
                    <Send size={15} /> Crear pedido
                  </button>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </>,
        document.body,
      ) : null}

      {requestKey !== null ? (
        <NewStockRequest
          key={requestKey}
          open
          onClose={() => setRequestKey(null)}
          storeId={store.id}
          points={points}
          myPoint={data.my_point}
          initialFrom={pointId}
          initialTo={askTo}
          initialLines={prefill}
          onCreated={(id) => {
            setRequestKey(null);
            setSelected(new Map());
            setQtys({});
            router.push(`/dashboard/pedidos?tab=internos&pedido=${id}`);
          }}
        />
      ) : null}
    </main>
  );
}

function Chip({ active, onClick, children, count, title, tone, small = false }: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  count?: number;
  title?: string;
  tone?: "good" | "bad" | "warn";
  small?: boolean;
}) {
  const color = tone === "good" ? "#16a34a" : tone === "bad" ? "#dc2626" : tone === "warn" ? "#d97706" : "var(--t-accent)";
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border font-semibold transition hover:-translate-y-0.5 ${small ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-xs sm:text-sm"}`}
      style={active
        ? { borderColor: color, background: `color-mix(in oklab, ${color} 16%, transparent)`, color }
        : { borderColor: "var(--t-card-border)", background: "transparent", color: "var(--t-text)" }}
    >
      {children}
      {count != null ? (
        <span className="rounded-full px-1.5 text-[11px] font-bold tabular-nums" style={{ background: active ? `color-mix(in oklab, ${color} 22%, transparent)` : "color-mix(in oklab, var(--t-text) 8%, transparent)" }}>
          {fmtNumber(count)}
        </span>
      ) : null}
    </button>
  );
}

function ProductRow({ item, pointId, pointName, pointLabel, showCost, pricePoint, canEdit, selectable, selected, onToggle, qty, onQty, autoFocusQty }: {
  item: Item;
  pricePoint: string | null;
  pointId: string;
  pointName: string;
  pointLabel: (id: string) => string;
  showCost: boolean;
  canEdit: boolean;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
  qty: number;
  onQty: (qty: number) => void;
  autoFocusQty: boolean;
}) {
  const here = Number(item.here);
  const elsewhere = Object.entries(item.levels)
    .filter(([wh, qty]) => wh !== pointId && Number(qty) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  const hereTone = here > 0 ? "#16a34a" : "#dc2626";
  const body = (
    <>
      <Thumb src={item.image_url} size={48} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p className="line-clamp-3 min-w-0 flex-1 break-words text-sm font-bold leading-snug sm:line-clamp-2">{item.name}</p>
          {!item.active ? <Badge tone="neutral" className="shrink-0">Inactivo</Badge> : null}
        </div>
        {/* Código: en celular puede bajar de línea (antes se cortaba con «…»). */}
        <p className="mt-0.5 break-all text-[11px] sm:truncate sm:break-normal" style={{ color: "var(--t-muted)" }}>
          {[item.sku ? `Cód. ${item.sku}` : null, item.barcode].filter(Boolean).join(" · ") || "Sin código"}
        </p>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[11px]" style={{ color: "var(--t-muted)" }}>
          <span className="text-sm font-black tabular-nums" style={{ color: item.has_rule ? "var(--t-accent)" : "var(--t-text)" }} title={pricePoint ? `Precio en ${pricePoint}` : undefined}>{fmtMoney(item.price)}</span>
          {pricePoint && item.has_rule ? <span>en {shortName(pricePoint)}</span> : null}
          {canEdit && item.has_rule && item.base_price != null && Number(item.base_price) !== Number(item.price) ? <span>· madre {fmtMoney(item.base_price)}</span> : null}
          {showCost && item.cost != null ? <span>· costo {fmtMoney(item.cost)}</span> : null}
        </p>
        {/* Existencias: en celular van aquí, a lo ancho (a la derecha le quitaban casi la mitad de la fila). */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl border px-2 py-1 sm:hidden" style={{ borderColor: `color-mix(in oklab, ${hereTone} 35%, var(--t-card-border))`, background: `color-mix(in oklab, ${hereTone} 7%, transparent)` }}>
          <span className="text-[10px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>{shortName(pointName)}</span>
          <b className="text-lg font-black tabular-nums leading-none" style={{ color: hereTone }}>{fmtNumber(here)}</b>
          <span className="ml-auto text-[11px] tabular-nums" style={{ color: "var(--t-muted)" }}>total {fmtNumber(item.total)}</span>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {elsewhere.length ? elsewhere.slice(0, 4).map(([wh, qty]) => (
            <span key={wh} className="shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px]" style={{ borderColor: "var(--t-card-border)" }}>
              {shortName(pointLabel(wh))} <b className="tabular-nums">{fmtNumber(qty)}</b>
            </span>
          )) : (
            <span className="text-[11px]" style={{ color: "var(--t-muted)" }}>No hay en otros puntos</span>
          )}
          {elsewhere.length > 4 ? (
            <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ color: "var(--t-muted)" }} title={elsewhere.slice(4).map(([wh, qty]) => `${pointLabel(wh)}: ${qty}`).join("\n")}>
              +{elsewhere.length - 4} más
            </span>
          ) : null}
        </div>
      </div>
      <div className="hidden shrink-0 text-right sm:block">
        <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }} title={pointName}>{shortName(pointName).slice(0, 14)}</p>
        <p className="text-xl font-black tabular-nums leading-none" style={{ color: hereTone }}>{fmtNumber(here)}</p>
        <p className="mt-1 text-[10px] tabular-nums" style={{ color: "var(--t-muted)" }}>total {fmtNumber(item.total)}</p>
      </div>
    </>
  );

  return (
    <li
      className="group relative flex items-stretch gap-1 rounded-2xl border transition"
      style={{
        borderColor: selected ? "var(--t-accent)" : "var(--t-card-border)",
        background: selected ? "color-mix(in oklab, var(--t-accent) 9%, var(--t-card-bg))" : "color-mix(in oklab, var(--t-card-bg) 94%, transparent)",
        opacity: item.active ? 1 : 0.72,
      }}
    >
      {selectable ? (
        <button type="button" onClick={onToggle} aria-pressed={selected} className="flex min-w-0 flex-1 items-start gap-2 p-2.5 text-left sm:items-center sm:gap-3 sm:p-3" title={selected ? "Quitar del pedido" : "Agregar al pedido"}>
          <span
            className="grid h-5 w-5 shrink-0 place-items-center rounded-md border text-[11px] font-black text-white transition"
            style={{ borderColor: selected ? "var(--t-accent)" : "var(--t-card-border)", background: selected ? "var(--t-accent)" : "transparent" }}
            aria-hidden
          >
            {selected ? "✓" : ""}
          </span>
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-start gap-2 p-2.5 sm:items-center sm:gap-3 sm:p-3">{body}</div>
      )}
      {selectable && selected ? (
        // Cantidad a pedir: se escribe o con − / +. Queda guardada con la selección.
        <div className="flex shrink-0 flex-col items-center justify-center gap-1 px-1.5 py-2" onClick={(e) => e.stopPropagation()}>
          <span className="text-[9px] font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>Pedir</span>
          <div className="flex items-center gap-0.5">
            <button type="button" onClick={() => onQty(qty - 1)} disabled={qty <= 1} aria-label={`Una menos de ${item.name}`}
              className="grid h-8 w-7 place-items-center rounded-lg border disabled:opacity-40" style={{ borderColor: "var(--t-card-border)" }}><Minus size={13} /></button>
            <input
              type="text" inputMode="numeric" value={qty} autoFocus={autoFocusQty} aria-label={`Cantidad de ${item.name}`}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => onQty(Number(e.target.value.replace(/D/g, "")) || 1)}
              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              className="h-8 w-12 rounded-lg border text-center text-sm font-black tabular-nums outline-none"
              style={{ borderColor: "var(--t-accent)", background: "var(--t-card-bg)", color: "var(--t-text)" }}
            />
            <button type="button" onClick={() => onQty(qty + 1)} aria-label={`Una más de ${item.name}`}
              className="grid h-8 w-7 place-items-center rounded-lg border" style={{ borderColor: "var(--t-card-border)" }}><Plus size={13} /></button>
          </div>
        </div>
      ) : null}
      {canEdit ? (
        <Link prefetch={false}
          href={`/dashboard/products/${item.id}`}
          className="grid w-9 shrink-0 place-items-center rounded-r-2xl border-l opacity-60 transition hover:opacity-100 sm:w-10"
          style={{ borderColor: "var(--t-card-border)" }}
          title="Editar producto"
          aria-label={`Editar ${item.name}`}
        >
          <Pencil size={15} />
        </Link>
      ) : null}
    </li>
  );
}
