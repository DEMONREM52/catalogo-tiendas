"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ProductPicker, type Line } from "./LineEditor";
import { LineEditor, type LineEditorHandle } from "./LineEditorTable";
import { clearDraft, readDraft, timeAgo, writeDraft } from "./draft";
import {
  ADJUST_REASONS, Btn, Empty, MOVEMENT_LABELS, Panel, confirmAction, dateTime, errorMessage,
  inputClass, inputStyle, tableWrap, td, th, toast, useRunOnChange, type ErpCtx, type Warehouse,
} from "./shared";
import { DateField } from "@/components/forms/Fields";
import Swal from "@/lib/swal";
import { ScanCounter, type ScanCount } from "@/components/ScanCounter";
import { SkeletonList } from "@/components/ui/Skeleton";
import { debtAfterText, debtPreviewHtml } from "./PointDebtAdjust";
import { GroupCountBar, type GroupCountItem } from "./GroupCount";
import {
  AUDIT_MIGRATION, START_MIGRATION, AuditHistory, AuditProgress, AuditReport, auditSummaryHtml, confirmStartMode, countPreviewHtml, loadCountPreview,
  splitMissing, useStockForCount, type CountMode, type StockItem,
} from "./CountAudit";

type AdjustmentRow = {
  id: string; number: number; reason: string; notes: string | null; created_at: string; created_by_name: string | null; warehouse_id: string;
  erp_adjustment_items: Array<{ product_id: string; products: { name: string } | { name: string }[] | null; qty_before: number; qty_after: number; diff: number }>;
};

/** Borrador del conteo: vive en este equipo hasta aplicarlo o descartarlo (sobrevive a recargas y cierres). */
type AdjustDraft = { v: 1; savedAt: string; warehouse: string; reason: string; notes: string; lines: Line[]; mode?: CountMode };

export function AdjustmentsTab({ ctx, warehouses }: { ctx: ErpCtx; warehouses: Warehouse[] }) {
  const active = warehouses.filter((w) => w.active);
  const [rows, setRows] = useState<AdjustmentRow[]>([]);
  const [pickedWarehouse, setWarehouse] = useState("");
  const warehouse = ctx.pointId ?? pickedWarehouse;
  const [reason, setReason] = useState("count");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const canAdjust = ctx.can("inventory_adjust");
  const names = useMemo(() => new Map(warehouses.map((w) => [w.id, w.name])), [warehouses]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [countCat, setCountCat] = useState("");
  const [loadingCount, setLoadingCount] = useState(false);
  const [scanning, setScanning] = useState(false);
  const editorRef = useRef<LineEditorHandle>(null);
  // Auditoría del conteo físico (20261340): lo que hay según el sistema, lo que falta contar y el informe al aplicar.
  const isCount = reason === "count";
  const stock = useStockForCount(ctx.storeId, warehouse, canAdjust && isCount);
  // «Inventario inicial» (20261344): la lista es todo lo que hay; lo demás queda en 0.
  const [countMode, setCountMode] = useState<CountMode>("count");
  const isStart = isCount && countMode === "start" && stock.ready;
  const [auditOpen, setAuditOpen] = useState<string | null>(null);
  const [auditKey, setAuditKey] = useState(0);
  const closeAudit = useCallback(() => setAuditOpen(null), []);
  // Conteo en grupo (20261351): el total de todos pasa a este ajuste; al aplicarlo, el conteo queda «aplicado».
  const groupKey = (wh: string) => `remhub:gc-pending:${ctx.storeId}:${wh}`;
  const canCount = canAdjust || ctx.can("inventory_counts");
  async function loadGroup(items: GroupCountItem[], countId: string, wh: string) {
    if (!canAdjust) return;
    if (wh !== warehouse) {
      if (ctx.pointId) return void toast("Ese conteo es de otra bodega", "warning");
      changeWarehouse(wh);
    }
    if (lines.length && wh === warehouse) {
      const ok = await confirmAction("Pasar el conteo en grupo al ajuste", `Ya tienes ${lines.length} producto(s) en este ajuste. Se reemplazan por lo contado en grupo (${items.length} productos).`);
      if (!ok) return;
    }
    window.setTimeout(() => {
      setReason("count");
      setLines(items.map((i) => ({ product_id: i.product_id, name: i.name, sku: i.sku, current: Number(i.current), qty: Number(i.qty), unit_cost: 0, tax_rate: 0, warehouse_id: wh })));
      try { window.localStorage.setItem(groupKey(wh), countId); } catch { /* sin almacenamiento */ }
      void toast("Conteo en grupo listo para revisar", "success", "Revisa las diferencias y aplica el ajuste como siempre.");
    }, 0);
  }
  function markGroupApplied(wh: string) {
    let id: string | null = null;
    try { id = window.localStorage.getItem(groupKey(wh)); window.localStorage.removeItem(groupKey(wh)); } catch { /* sin almacenamiento */ }
    if (id) void supabaseBrowser().rpc("erp_gc_applied", { p_id: id });
  }

  function addFromAudit(item: StockItem, qty: number) {
    setLines((cur) => (cur.some((l) => l.product_id === item.product_id) ? cur : [...cur, {
      product_id: item.product_id, name: item.name, sku: item.sku, current: item.qty, qty, unit_cost: 0, tax_rate: 0, warehouse_id: warehouse,
    }]));
    void toast(qty === 0 ? "Entró al conteo en 0 (no está)" : `Contado: ${qty}`, "success", item.name);
  }

  // Borrador local, uno por bodega: cambiar de bodega guarda el conteo de la anterior y trae el de la nueva.
  const draftBase = `remhub:adjust-draft:v1:${ctx.storeId}`;
  const keyFor = useCallback((wh: string) => `${draftBase}:wh:${wh}`, [draftBase]);
  const lastKey = `${draftBase}:last`;
  const [draftReady, setDraftReady] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [pending, setPending] = useState<Record<string, number>>({});
  const [, setTick] = useState(0);
  const whLoaded = warehouses.length > 0;
  const allowedWh = useCallback(
    (wh: string | null | undefined) => Boolean(wh) && (!ctx.pointId || wh === ctx.pointId) && warehouses.some((w) => w.id === wh && w.active),
    [ctx.pointId, warehouses],
  );
  /** Bodegas con un conteo sin aplicar (se marcan en la lista). */
  const refreshPending = useCallback(() => {
    const out: Record<string, number> = {};
    for (const w of warehouses) {
      const d = readDraft<AdjustDraft>(keyFor(w.id));
      if (d && (d.lines?.length || d.notes)) out[w.id] = d.lines?.length ?? 0;
    }
    setPending(out);
  }, [warehouses, keyFor]);
  useEffect(() => {
    // Se espera a que lleguen las bodegas: antes de eso el guardado no debe borrar el borrador.
    if (!whLoaded) return;
    // Borrador de la versión anterior (uno solo por tienda) → pasa a su bodega.
    const old = readDraft<AdjustDraft>(draftBase);
    if (old?.warehouse) {
      if (!readDraft<AdjustDraft>(keyFor(old.warehouse))) writeDraft(keyFor(old.warehouse), old);
      writeDraft(lastKey, old.warehouse);
      clearDraft(draftBase);
    }
    const last = readDraft<string>(lastKey);
    const wh = ctx.pointId ?? (allowedWh(last) ? last! : "");
    const d = wh ? readDraft<AdjustDraft>(keyFor(wh)) : null;
    if (wh && d && (d.lines?.length || d.notes)) {
      if (!ctx.pointId) setWarehouse(wh);
      setReason(d.reason || "count");
      setNotes(d.notes ?? "");
      setLines(d.lines ?? []);
      setCountMode(d.mode === "start" ? "start" : "count");
      setSavedAt(d.savedAt);
      void toast("Seguiste tu conteo donde lo dejaste", "success", `${d.lines?.length ?? 0} productos del borrador (${timeAgo(d.savedAt)}).`);
    }
    refreshPending();
    setDraftReady(true);
    // Solo al abrir (y cuando ya llegaron las bodegas).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftBase, whLoaded]);

  /** Guarda (o borra, si está vacío) el conteo de una bodega. */
  function saveFor(wh: string, data: { reason: string; notes: string; lines: Line[]; mode: CountMode }) {
    if (!wh) return null;
    if (!data.lines.length && !data.notes.trim()) {
      clearDraft(keyFor(wh));
      return null;
    }
    const at = new Date().toISOString();
    return writeDraft(keyFor(wh), { v: 1, savedAt: at, warehouse: wh, ...data } satisfies AdjustDraft) ? at : null;
  }
  useEffect(() => {
    if (!draftReady || !warehouse) return;
    const timer = window.setTimeout(() => {
      setSavedAt(saveFor(warehouse, { reason, notes, lines, mode: countMode }));
      writeDraft(lastKey, warehouse);
      refreshPending();
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftReady, warehouse, reason, notes, lines, countMode]);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((t) => t + 1), 30000);
    return () => window.clearInterval(timer);
  }, []);

  /** Cambiar de bodega: el conteo de la anterior queda guardado y, si la nueva tenía uno, vuelve. */
  function changeWarehouse(next: string) {
    if (next === warehouse) return;
    if (draftReady && warehouse) saveFor(warehouse, { reason, notes, lines, mode: countMode });
    const kept = lines.length;
    const from = names.get(warehouse);
    const d = next ? readDraft<AdjustDraft>(keyFor(next)) : null;
    setWarehouse(next);
    setLines(d?.lines ?? []);
    setNotes(d?.notes ?? "");
    setReason(d?.reason || "count");
    setCountMode(d?.mode === "start" ? "start" : "count");
    setSavedAt(d?.savedAt ?? null);
    if (next) writeDraft(lastKey, next);
    refreshPending();
    if (d?.lines?.length) void toast(`Seguiste el conteo de ${names.get(next) ?? "esa bodega"}`, "success", `${d.lines.length} productos (${timeAgo(d.savedAt)}).${kept && from ? ` El de ${from} quedó guardado.` : ""}`);
    else if (kept && from) void toast(`El conteo de ${from} quedó guardado`, "success", `${kept} productos. Vuelve a elegir ${from} para seguirlo.`);
  }

  async function discardDraft() {
    if (!(await confirmAction("Descartar el conteo", "Se borra lo que llevas contado en este borrador. El inventario no cambia."))) return;
    clearDraft(keyFor(warehouse));
    setLines([]);
    setNotes("");
    setCountMode("count");
    setSavedAt(null);
    refreshPending();
  }

  // F2: buscar y agregar otro producto al conteo.
  useEffect(() => {
    if (!canAdjust || !warehouse) return;
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key !== "F2" || scanning || Swal.isVisible()) return;
      e.preventDefault();
      editorRef.current?.openPicker();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canAdjust, warehouse, scanning]);

  /** Conteo escaneando (opcional): lo escaneado es lo que hay; lo demás de la lista queda igual (o en 0 si se pide). */
  async function applyScan(counts: ScanCount[], zeroOthers: boolean) {
    setScanning(false);
    const have = new Map<string, number>();
    const ids = counts.map((c) => c.product_id).filter((id) => !lines.some((l) => l.product_id === id));
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabaseBrowser().from("erp_stock_levels").select("product_id,qty").eq("warehouse_id", warehouse).in("product_id", ids.slice(i, i + 200));
      for (const r of (data ?? []) as Array<{ product_id: string; qty: number }>) have.set(r.product_id, Number(r.qty));
    }
    const byId = new Map(counts.map((c) => [c.product_id, c]));
    setLines((cur) => {
      const next = cur.map((l) => (byId.has(l.product_id) ? { ...l, qty: byId.get(l.product_id)!.qty } : zeroOthers ? { ...l, qty: 0 } : l));
      for (const c of counts) if (!cur.some((l) => l.product_id === c.product_id)) {
        next.push({ product_id: c.product_id, name: c.name, sku: c.sku, current: have.get(c.product_id) ?? 0, qty: c.qty, unit_cost: 0, tax_rate: 0, warehouse_id: warehouse });
      }
      return next;
    });
    setReason("count");
    void toast(`Conteo escaneado: ${counts.length} productos`, "success", "Revisa las diferencias y aplica el ajuste.");
  }

  useEffect(() => {
    void supabaseBrowser().from("product_categories").select("id,name").eq("store_id", ctx.storeId).eq("active", true).order("name")
      .then(({ data }) => setCategories((data ?? []) as Array<{ id: string; name: string }>));
  }, [ctx.storeId]);

  /** Conteo por partes: trae todos los productos activos de una categoría con lo que dice el sistema; solo se cuenta esa parte. */
  async function loadCategory() {
    if (!warehouse || !countCat) return;
    setLoadingCount(true);
    const sb = supabaseBrowser();
    const ids = new Set<string>();
    const rows: Array<{ id: string; name: string; sku: string | null }> = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("products").select("id,name,sku").eq("store_id", ctx.storeId).eq("active", true)
        .eq("category_id", countCat).order("name").range(from, from + 999);
      if (error) break;
      for (const p of (data ?? []) as typeof rows) if (!ids.has(p.id)) { ids.add(p.id); rows.push(p); }
      if ((data ?? []).length < 1000) break;
    }
    const links = await sb.from("product_category_links").select("product_id").eq("category_id", countCat).limit(5000);
    const extra = ((links.data ?? []) as Array<{ product_id: string }>).map((l) => l.product_id).filter((id) => !ids.has(id));
    for (let i = 0; i < extra.length; i += 200) {
      const { data } = await sb.from("products").select("id,name,sku").eq("active", true).in("id", extra.slice(i, i + 200));
      for (const p of (data ?? []) as typeof rows) if (!ids.has(p.id)) { ids.add(p.id); rows.push(p); }
    }
    const have = new Map<string, number>();
    const all = [...ids];
    for (let i = 0; i < all.length; i += 200) {
      const { data } = await sb.from("erp_stock_levels").select("product_id,qty").eq("warehouse_id", warehouse).in("product_id", all.slice(i, i + 200));
      for (const r of (data ?? []) as Array<{ product_id: string; qty: number }>) have.set(r.product_id, Number(r.qty));
    }
    setLoadingCount(false);
    if (!rows.length) return void toast("Esa categoría no tiene productos activos", "warning");
    rows.sort((a, b) => a.name.localeCompare(b.name, "es"));
    setLines((cur) => {
      const kept = cur.filter((l) => !ids.has(l.product_id));
      return [...kept, ...rows.map((p) => ({
        product_id: p.id, name: p.name, sku: p.sku, current: have.get(p.id) ?? 0, qty: have.get(p.id) ?? 0,
        unit_cost: 0, tax_rate: 0, warehouse_id: warehouse,
      }))];
    });
    setReason("count");
    void toast(`${rows.length} productos para contar`, "success", "Escribe lo que cuentes; los que no cambies no se ajustan.");
  }

  const load = useCallback(async () => {
    const { data, error } = await supabaseBrowser()
      .from("erp_adjustments")
      .select("id,number,reason,notes,created_at,created_by_name,warehouse_id,erp_adjustment_items(product_id,products(name),qty_before,qty_after,diff)")
      .eq("store_id", ctx.storeId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) void toast("No se pudieron cargar los ajustes", "error", errorMessage(error));
    else setRows((data ?? []) as unknown as AdjustmentRow[]);
  }, [ctx.storeId]);

  useRunOnChange(load);

  async function post() {
    if (!warehouse) return void toast("Elige la bodega", "warning");
    // Conteo físico con auditoría: va TODO lo contado (también lo que cuadra); sin la migración, como antes.
    const audit = isCount && stock.ready;
    let changed = audit ? [...lines] : lines.filter((l) => l.qty !== l.current);
    if (!changed.length) return void toast(audit ? "Agrega lo que contaste" : "No hay diferencias para ajustar", "warning");
    // ¿Se vendió o trasladó algo mientras contabas? Se revisa lo que dice la base ahora mismo.
    const now = new Map<string, number>();
    const ids = changed.map((l) => l.product_id);
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabaseBrowser().from("erp_stock_levels").select("product_id,qty").eq("warehouse_id", warehouse).in("product_id", ids.slice(i, i + 200));
      for (const r of (data ?? []) as Array<{ product_id: string; qty: number }>) now.set(r.product_id, Number(r.qty));
    }
    const moved = changed.filter((l) => (now.get(l.product_id) ?? 0) !== l.current);
    if (moved.length) {
      const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
      const pick = await Swal.fire({
        icon: "warning", title: "Hubo movimientos mientras contabas",
        html: `<div style="text-align:left;font-size:13px;line-height:1.6">${moved.map((l) => { const d = (now.get(l.product_id) ?? 0) - l.current; return `• <b>${esc(l.name)}</b>: el sistema decía ${l.current}, ahora dice ${now.get(l.product_id) ?? 0} (${d > 0 ? "+" : ""}${d}) · contaste ${l.qty}`; }).join("<br>")}</div>
          <p style="font-size:12px;margin-top:10px;opacity:.85">Si contaste antes de esas ventas o traslados, lo correcto es <b>descontarlas de tu conteo</b>.</p>`,
        showDenyButton: true, showCancelButton: true,
        confirmButtonText: "Descontar lo que se movió (recomendado)", denyButtonText: "Dejar lo que conté", cancelButtonText: "Volver",
        background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6", denyButtonColor: "#64748b",
      });
      if (pick.isDismissed) return;
      if (pick.isConfirmed) {
        changed = changed.map((l) => (moved.includes(l) ? { ...l, qty: Math.max(0, l.qty + ((now.get(l.product_id) ?? 0) - l.current)), current: now.get(l.product_id) ?? 0 } : l));
      } else {
        changed = changed.map((l) => (moved.includes(l) ? { ...l, current: now.get(l.product_id) ?? 0 } : l));
      }
      if (!audit) changed = changed.filter((l) => l.qty !== l.current);
      if (!changed.length) return void toast("Con esos movimientos ya no queda diferencia", "success");
    }
    const items = changed.map((l) => ({ product_id: l.product_id, qty_after: l.qty }));
    if (audit) {
      // El informe de diferencias en unidades y en plata (20261344); sin esa migración, el resumen de antes.
      const counted = changed.map((l) => ({ product_id: l.product_id, qty: l.qty }));
      const { pv, missing: noPreview, error: pvError } = await loadCountPreview(ctx.storeId, warehouse, counted, isStart ? "start" : "count");
      if (!pv && (isStart || !noPreview)) {
        return void toast(isStart ? "No se pudo preparar el inventario inicial" : "No se pudo preparar el informe", "error", noPreview ? START_MIGRATION : pvError ?? undefined);
      }
      const removedItems = pv?.removed_items ?? [];
      // Punto con crédito (20261342): cuánto baja o sube su deuda (en inventario inicial, también por lo que se saca).
      const debtHtml = await debtPreviewHtml(ctx.storeId, warehouse, [...items, ...removedItems.map((r) => ({ product_id: r.product_id, qty_after: 0 }))]);
      const whName = names.get(warehouse) ?? "la bodega";
      let html: string;
      if (pv) html = countPreviewHtml(pv, whName) + debtHtml;
      else {
        const { missing, recent, units } = splitMissing(stock.items, changed);
        html = auditSummaryHtml(changed, missing.length, units, recent.length) + debtHtml;
      }
      const mustTick = isStart && Boolean(pv?.removed);
      const go = await Swal.fire({
        title: isStart ? `🚩 Inventario inicial de ${whName}` : "🔎 Informe del conteo", html, width: "44rem",
        ...(mustTick && pv ? {
          input: "checkbox" as const, inputValue: 0,
          inputPlaceholder: `Entiendo: ${pv.removed.toLocaleString("es-CO")} productos (${pv.removed_units.toLocaleString("es-CO")} und.) que no están en mi lista quedan en 0 en ${whName}`,
          inputValidator: (v: unknown) => (v ? null : "Marca la casilla para confirmar que entiendes qué se saca"),
        } : {}),
        showCancelButton: true, confirmButtonText: isStart ? "🚩 Aplicar inventario inicial" : "Aplicar y guardar auditoría", cancelButtonText: "Seguir contando",
        background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: isStart ? "#ef4444" : "#8b5cf6",
      });
      if (!go.isConfirmed) return;
      setBusy(true);
      const sb = supabaseBrowser();
      const { data, error } = isStart && pv
        ? await sb.rpc("erp_count_start_post", { p_store: ctx.storeId, p_warehouse: warehouse, p_notes: notes, p_counted: counted, p_expect_removed: pv.removed })
        : await sb.rpc("erp_count_audit_post", { p_store: ctx.storeId, p_warehouse: warehouse, p_notes: notes, p_counted: counted });
      setBusy(false);
      const r = data as { ok: boolean; message?: string; changed?: boolean; audit_id?: string; adjustment_id?: string | null } | null;
      if (r?.changed) {
        void stock.reload();
        return void toast("La bodega cambió mientras confirmabas", "warning", r.message);
      }
      if (error || !r?.ok || !r.audit_id) {
        return void toast("No se pudo aplicar el conteo", "error", error ? (/Could not find the function|schema cache/i.test(error.message) ? (isStart ? START_MIGRATION : AUDIT_MIGRATION) : errorMessage(error)) : r?.message);
      }
      setLines([]);
      setNotes("");
      setCountMode("count");
      clearDraft(keyFor(warehouse));
      setSavedAt(null);
      refreshPending();
      void load();
      void stock.reload();
      setAuditKey((k) => k + 1);
      setAuditOpen(r.audit_id);
      markGroupApplied(warehouse);
      if (r.adjustment_id) void debtAfterText(r.adjustment_id).then((t) => { if (t) void toast("🤝 Cuenta con la bodega", "success", t); });
      return;
    }
    // Punto con crédito (20261342): cuánto baja o sube su deuda con la bodega.
    const debtHtml = await debtPreviewHtml(ctx.storeId, warehouse, items);
    const sure = debtHtml
      ? (await Swal.fire({
          icon: "question", title: "Aplicar ajuste",
          html: `Se modificará el inventario de ${changed.length} producto(s) y quedará registrado con tu usuario.${debtHtml}`,
          showCancelButton: true, confirmButtonText: "Confirmar", cancelButtonText: "Cancelar",
          background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6",
        })).isConfirmed
      : await confirmAction("Aplicar ajuste", `Se modificará el inventario de ${changed.length} producto(s) y quedará registrado con tu usuario.`);
    if (!sure) return;
    setBusy(true);
    const { data: adjId, error } = await supabaseBrowser().rpc("erp_post_adjustment", {
      p_store: ctx.storeId, p_warehouse: warehouse, p_reason: reason, p_notes: notes, p_items: items,
    });
    setBusy(false);
    if (error) return void toast("No se pudo aplicar el ajuste", "error", errorMessage(error));
    setLines([]);
    setNotes("");
    clearDraft(keyFor(warehouse));
    setSavedAt(null);
    refreshPending();
    void toast("Ajuste aplicado");
    markGroupApplied(warehouse);
    if (typeof adjId === "string") void debtAfterText(adjId).then((t) => { if (t) void toast("🤝 Cuenta con la bodega", "success", t); });
    void load();
  }

  /** Elegir «Inventario inicial»: primero explica qué hace. */
  async function chooseStart() {
    if (countMode === "start") return;
    if (await confirmStartMode(names.get(warehouse) ?? "esta bodega", stock.items, lines)) setCountMode("start");
  }

  /** El informe de diferencias (unidades y plata) sin aplicar nada. */
  async function showReport() {
    if (!warehouse || !lines.length) return void toast("Agrega lo que contaste", "warning");
    setBusy(true);
    const { pv, missing, error } = await loadCountPreview(ctx.storeId, warehouse, lines.map((l) => ({ product_id: l.product_id, qty: l.qty })), isStart ? "start" : "count");
    setBusy(false);
    if (!pv) return void toast("No se pudo preparar el informe", "error", missing ? START_MIGRATION : error ?? undefined);
    await Swal.fire({
      title: isStart ? "🚩 Así quedaría el inventario inicial" : "📊 Diferencias del conteo", width: "44rem",
      html: countPreviewHtml(pv, names.get(warehouse) ?? "la bodega")
        + `<p style="font-size:12px;opacity:.75;margin-top:8px;text-align:left">Esto es solo para ver: todavía no se aplica nada.</p>`,
      confirmButtonText: "Seguir contando", background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6",
    });
  }

  // Cuánto sobra y falta en la lista mientras cuentas (en unidades; la plata sale en el informe).
  const tally = useMemo(() => {
    let over = 0, overU = 0, short = 0, shortU = 0;
    for (const l of lines) {
      if (l.qty > l.current) { over++; overU += l.qty - l.current; } else if (l.qty < l.current) { short++; shortU += l.current - l.qty; }
    }
    return { over, overU, short, shortU, matched: lines.length - over - short };
  }, [lines]);
  const removeCount = useMemo(() => {
    if (!isStart) return null;
    const { missing, recent } = splitMissing(stock.items, lines);
    return { n: missing.length + recent.length, units: [...missing, ...recent].reduce((s, i) => s + i.qty, 0) };
  }, [isStart, stock.items, lines]);
  const whName = names.get(warehouse) ?? "la bodega";

  return (
    <div className="space-y-5">
      {canAdjust ? (
        <Panel title="Nuevo ajuste de inventario" subtitle="Indica la cantidad real contada; el sistema calcula la diferencia y la registra en el kardex."
          actions={savedAt && (lines.length || notes.trim()) ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border px-3 py-1 text-xs" style={{ borderColor: "var(--t-card-border)", color: "var(--t-muted)" }} title="Se guarda solo en este equipo mientras cuentas, hasta que apliques el ajuste">
                💾 Borrador guardado {timeAgo(savedAt)}
              </span>
              <Btn variant="danger" onClick={() => void discardDraft()}>Descartar borrador</Btn>
            </div>
          ) : null}>
          <div className="grid gap-2 sm:grid-cols-3">
            <select className={inputClass} style={inputStyle} value={warehouse} onChange={(e) => changeWarehouse(e.target.value)}>
              <option value="">Bodega…</option>
              {active.filter((w) => !ctx.pointId || w.id === ctx.pointId).map((w) => (
                <option key={w.id} value={w.id}>{w.name}{pending[w.id] && w.id !== warehouse ? ` · 📝 conteo sin aplicar (${pending[w.id]})` : ""}</option>
              ))}
            </select>
            <select className={inputClass} style={inputStyle} value={reason} onChange={(e) => setReason(e.target.value)}>
              {ADJUST_REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <input className={inputClass} style={inputStyle} placeholder="Notas (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          {warehouse ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border p-3" style={{ borderColor: "var(--t-card-border)" }}>
              <span className="text-sm font-semibold">📋 Contar por partes:</span>
              <select className={`${inputClass} w-auto min-w-[200px] flex-1 sm:flex-none`} style={inputStyle} value={countCat} onChange={(e) => setCountCat(e.target.value)} aria-label="Categoría a contar">
                <option value="">Elige una categoría…</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <Btn variant="ghost" onClick={() => void loadCategory()} disabled={!countCat || loadingCount}>{loadingCount ? "Cargando…" : "Traer productos para contar"}</Btn>
              <Btn variant="ghost" onClick={() => setScanning(true)}><span title="Opcional: con la cámara del celular o un lector de códigos">📷 Contar escaneando</span></Btn>
              <Btn variant="ghost" onClick={() => editorRef.current?.openPicker()}><span title="Atajo: F2">➕ Agregar producto <kbd className="ml-1 rounded border px-1 text-[10px]" style={{ borderColor: "var(--t-card-border)" }}>F2</kbd></span></Btn>
              <span className="w-full text-[11px]" style={{ color: "var(--t-muted)" }}>Trae todos los productos de esa categoría con lo que dice el sistema. Solo se ajustan los que cambies; si alguien vende mientras cuentas, te avisamos al aplicar.</span>
            </div>
          ) : null}
          {warehouse && isCount && canAdjust && stock.ready ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de conteo">
              {([
                ["count", "📋 Conteo normal", "Ajusta lo que cuentes. Lo que no cuentes no se toca y queda en «Pendientes por contar»."],
                ["start", "🚩 Inventario inicial", `Para empezar de cero: la lista es todo lo que hay en ${whName}. Lo que no esté en la lista queda en 0.`],
              ] as const).map(([k, title, text]) => {
                const on = (k === "start") === isStart;
                const color = k === "start" ? "#ef4444" : "var(--t-accent)";
                return (
                  <button key={k} type="button" role="radio" aria-checked={on} onClick={() => (k === "start" ? void chooseStart() : setCountMode("count"))}
                    className="rounded-2xl border-2 p-3 text-left transition"
                    style={{ borderColor: on ? color : "var(--t-card-border)", background: on ? `color-mix(in oklab, ${color} 9%, transparent)` : "transparent" }}>
                    <span className="flex items-center gap-2 text-sm font-bold">
                      <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full border-2" style={{ borderColor: on ? color : "var(--t-card-border)" }}>
                        {on ? <span className="h-2 w-2 rounded-full" style={{ background: color }} /> : null}
                      </span>
                      {title}
                    </span>
                    <span className="mt-1 block text-[11px]" style={{ color: on && k === "start" ? color : "var(--t-muted)" }}>{text}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
          {warehouse && isCount && canAdjust && !stock.missing ? (
            <AuditProgress items={stock.items} lines={lines} warehouseName={whName} error={stock.error} mode={isStart ? "start" : "count"}
              onAdd={addFromAudit} onReload={() => void stock.reload()} />
          ) : null}
          {warehouse && isCount && stock.missing ? <p className="mt-3 text-[11px]" style={{ color: "var(--t-muted)" }}>🔎 Para ver lo que falta contar y guardar la auditoría: {AUDIT_MIGRATION}</p> : null}
          {warehouse ? <div className="mt-3"><LineEditor storeId={ctx.storeId} lines={lines} onChange={setLines} mode="adjust" warehouseId={warehouse} editorRef={editorRef} canEditProducts={ctx.can("products")} /></div> : null}
          {warehouse ? <GroupCountBar ctx={ctx} warehouses={warehouses} warehouse={warehouse} canAdjust={canAdjust} onLoad={(items, id, wh) => void loadGroup(items, id, wh)} /> : null}
          {scanning && warehouse ? (
            <ScanCounter storeId={ctx.storeId} title="Contar escaneando" onClose={() => setScanning(false)} onDone={(c, z) => void applyScan(c, z)}
              zeroOthersLabel={lines.length ? "Los productos de la lista que no escaneé quedan en 0" : undefined} />
          ) : null}
          {warehouse && lines.length ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border px-3 py-2 text-xs font-semibold" style={{ borderColor: "var(--t-card-border)" }}>
              <span>Diferencias:</span>
              <span className="text-emerald-500">✅ {tally.matched.toLocaleString("es-CO")} cuadran</span>
              <span className="text-sky-500">➕ {tally.over.toLocaleString("es-CO")} sobran (+{tally.overU.toLocaleString("es-CO")} und.)</span>
              <span className="text-red-500">➖ {tally.short.toLocaleString("es-CO")} faltan (−{tally.shortU.toLocaleString("es-CO")} und.)</span>
              {removeCount ? <span className="text-red-500">🧹 {removeCount.n.toLocaleString("es-CO")} se sacan (−{removeCount.units.toLocaleString("es-CO")} und.)</span> : null}
              {isCount && stock.ready ? (
                <button type="button" onClick={() => void showReport()} disabled={busy} className="ml-auto rounded-full border px-3 py-1 text-xs font-bold" style={{ borderColor: "var(--t-card-border)", color: "var(--t-accent)" }}>
                  📊 Ver cuánto es en plata
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="mt-3">
            {isStart
              ? <Btn variant="danger" onClick={() => void post()} disabled={busy}>{busy ? "Aplicando…" : "🚩 Aplicar inventario inicial y ver el informe"}</Btn>
              : <Btn onClick={() => void post()} disabled={busy}>{busy ? "Aplicando…" : isCount && stock.ready ? "✅ Aplicar conteo y ver la auditoría" : "✅ Aplicar ajuste"}</Btn>}
          </div>
        </Panel>
      ) : canCount ? (
        <Panel title="👥 Conteo en grupo" subtitle="Cuenten entre varios, cada quien desde su celular: se suma lo de todos. Quien tiene «Ajustes de inventario» lo revisa y lo aplica.">
          <GroupCountBar ctx={ctx} warehouses={warehouses} warehouse={ctx.pointId ?? ""} canAdjust={false} onLoad={() => undefined} />
        </Panel>
      ) : null}

      <AuditHistory storeId={ctx.storeId} refreshKey={auditKey} onOpen={setAuditOpen} />
      <AuditReport auditId={auditOpen} onClose={closeAudit} onChanged={() => { void load(); void stock.reload(); setAuditKey((k) => k + 1); }} />

      <Panel title="Historial de ajustes">
        {rows.length === 0 ? <Empty icon="🛠️" title="Aún no hay ajustes" text="Cuando cuentes la mercancía y algo no cuadre, ajústalo arriba. Con «Contar por partes» puedes contar una categoría a la vez." /> : (
          <div className="space-y-3">
            {rows.map((row) => (
              <div key={row.id} className="glass-soft rounded-2xl border p-4" style={{ borderColor: "var(--t-card-border)" }}>
                <p className="font-semibold">#{row.number} · {names.get(row.warehouse_id) ?? "—"} · {ADJUST_REASONS.find(([v]) => v === row.reason)?.[1] ?? row.reason}</p>
                <p className="text-xs" style={{ color: "var(--t-muted)" }}>{dateTime(row.created_at)} · {row.created_by_name ?? "—"}{row.notes ? ` · ${row.notes}` : ""}</p>
                <p className="mt-2 text-sm">
                  {row.erp_adjustment_items.map((i) => `${(Array.isArray(i.products) ? i.products[0]?.name : i.products?.name) ?? "Producto"}: ${i.qty_before} → ${i.qty_after} (${i.diff > 0 ? "+" : ""}${i.diff})`).join(" · ")}
                </p>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

type KardexRow = {
  id: string; created_at: string; product_name: string; warehouse_name: string | null; movement_type: string | null;
  kind: string; qty: number; qty_before: number | null; qty_after: number | null; unit_cost: number | null; note: string | null; reason: string | null;
};

export function KardexTab({ ctx, warehouses }: { ctx: ErpCtx; warehouses: Warehouse[] }) {
  const [product, setProduct] = useState<{ id: string; name: string } | null>(null);
  const [warehouse, setWarehouse] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState<KardexRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabaseBrowser().rpc("erp_kardex", {
      p_store: ctx.storeId,
      p_product: product?.id ?? null,
      p_warehouse: warehouse || null,
      p_from: from ? new Date(`${from}T00:00:00`).toISOString() : null,
      p_to: to ? new Date(`${to}T23:59:59`).toISOString() : null,
    });
    setLoading(false);
    if (error) void toast("No se pudo cargar el kardex", "error", errorMessage(error));
    else setRows((data ?? []) as KardexRow[]);
  }, [ctx.storeId, product, warehouse, from, to]);

  useRunOnChange(load);

  return (
    <Panel title="Kardex" subtitle="Todos los movimientos de inventario: quién, cuándo, cuánto y por qué (máximo 500 recientes).">
      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          {product ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm" style={{ borderColor: "var(--t-card-border)" }}>
              <span className="truncate font-semibold">{product.name}</span>
              <button type="button" onClick={() => setProduct(null)} className="text-xs font-semibold" style={{ color: "var(--t-accent)" }}>Quitar</button>
            </div>
          ) : (
            <ProductPicker storeId={ctx.storeId} placeholder="Todos los productos (buscar uno…)" onPick={(hit) => setProduct({ id: hit.id, name: hit.name })} />
          )}
        </div>
        <select className={inputClass} style={inputStyle} value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
          <option value="">Todas las bodegas</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <DateField value={from} onChange={(v) => setFrom(v)} ariaLabel="Desde" />
        <DateField value={to} onChange={(v) => setTo(v)} ariaLabel="Hasta" />
      </div>
      {loading ? <SkeletonList rows={5} avatar={false} label="Cargando…" /> : rows.length === 0 ? <Empty text="Sin movimientos para este filtro." /> : (
        <div className={tableWrap} style={{ borderColor: "var(--t-card-border)" }}>
          <table className="rt w-full min-w-[760px]">
            <thead style={{ color: "var(--t-muted)" }}>
              <tr>
                <th className={th}>Fecha</th><th className={th}>Producto</th><th className={th}>Bodega</th><th className={th}>Tipo</th>
                <th className={th}>Cant.</th><th className={th}>Antes → después</th><th className={th}>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t" style={{ borderColor: "var(--t-card-border)" }}>
                  <td className={td}>{dateTime(r.created_at)}</td>
                  <td className={td}>{r.product_name}</td>
                  <td className={td}>{r.warehouse_name ?? "—"}</td>
                  <td className={td}>{MOVEMENT_LABELS[r.movement_type ?? ""] ?? r.movement_type ?? "—"}</td>
                  <td className={td} style={{ fontWeight: 700, color: r.kind === "in" ? "#10b981" : "#ef4444" }}>{r.kind === "in" ? "+" : "−"}{r.qty}</td>
                  <td className={td}>{r.qty_before ?? "—"} → {r.qty_after ?? "—"}</td>
                  <td className={td}>{[r.note, r.reason].filter(Boolean).join(" · ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

type AuditRow = { id: string; created_at: string; user_name: string | null; action: string; entity: string; detail: Record<string, unknown> };

export function AuditTab({ ctx }: { ctx: ErpCtx }) {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    supabaseBrowser()
      .from("erp_audit_logs")
      .select("id,created_at,user_name,action,entity,detail")
      .eq("store_id", ctx.storeId)
      .order("created_at", { ascending: false })
      .limit(200)
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) void toast("No se pudo cargar la auditoría", "error", errorMessage(error));
        else setRows((data ?? []) as AuditRow[]);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [ctx.storeId]);

  return (
    <Panel title="Auditoría" subtitle="Registro inmutable de operaciones críticas. Nadie puede editarlo ni borrarlo.">
      {loading ? <SkeletonList rows={5} avatar={false} label="Cargando…" /> : rows.length === 0 ? <Empty text="Aún no hay operaciones registradas." /> : (
        <div className={tableWrap} style={{ borderColor: "var(--t-card-border)" }}>
          <table className="rt w-full min-w-[640px]">
            <thead style={{ color: "var(--t-muted)" }}>
              <tr><th className={th}>Fecha</th><th className={th}>Acción</th><th className={th}>Usuario</th><th className={th}>Detalle</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t" style={{ borderColor: "var(--t-card-border)" }}>
                  <td className={td}>{dateTime(r.created_at)}</td>
                  <td className={td} style={{ fontWeight: 600 }}>{r.action}</td>
                  <td className={td}>{r.user_name ?? "sistema"}</td>
                  <td className={td} style={{ color: "var(--t-muted)" }}>{JSON.stringify(r.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
