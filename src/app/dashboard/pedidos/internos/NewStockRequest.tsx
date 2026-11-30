"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ProductName } from "@/components/ProductName";
import { createPortal } from "react-dom";
import { AnimatePresence, m as motion } from "framer-motion";
import { ArrowRight, PackageSearch, Search, Sparkles, X, Zap } from "lucide-react";
import Swal from "@/lib/swal";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ProductSearchModal, Thumb, exactProductHits, useProductSearch, useThumbs } from "../../inventario/LineEditor";
import { useCodeSearch } from "@/lib/products/code-match";
import { scanBeep } from "@/lib/sounds/scan-beep";
import { usePickKeys } from "@/lib/search-keys";
import { ScanButton } from "@/components/scan/ScanButton";
import { srError } from "./types";
import { reinsert, undoToast } from "@/lib/ui/undo";
import { DateField } from "@/components/forms/Fields";
import { draftAge, readStockDraft, saveStockDraft, type StockRequestDraft } from "@/lib/stock-request-draft";
import { ProductPhotoButton } from "@/app/dashboard/PhotoSearchControls";
import { productHitFromPhoto } from "../../inventario/LineEditor";
import { useListVoice, type ListVoiceAdapter } from "@/lib/voice/useListVoice";
import { RemCallButton } from "@/components/rem/RemCallButton";
import { matchPlace } from "@/lib/voice/spanish";
import { CodeToggle } from "@/components/products/CodeToggle";

export type PointOption = { id: string; name: string; kind: string; is_default?: boolean };
// levels (opcional): existencias por punto; las líneas que traen esto (p. ej. desde la lista general) se conservan al cambiar de punto.
type Line = { product_id: string; name: string; sku: string | null; qty: number; there: number; here: number | null; levels?: Record<string, number> };
export type PrefillLine = { product_id: string; name: string; sku: string | null; qty?: number; levels: Record<string, number> };
type Suggestion = { product_id: string; name: string; sku: string | null; image_url: string | null; here: number; there: number };

const field = "w-full rounded-xl border px-3 py-2.5 text-sm outline-none transition focus:ring-2 focus:ring-brand/25";
const fieldStyle = { borderColor: "var(--t-card-border)", background: "color-mix(in oklab, var(--t-card-bg) 92%, transparent)", color: "var(--t-text)" };

/** Nuevo pedido interno: de qué punto, a quién, qué productos (viendo lo que hay allá). */
export function NewStockRequest({
  open,
  onClose,
  storeId,
  points,
  myPoint,
  onCreated,
  initialLines,
  initialTo,
  initialFrom,
  initialNote,
}: {
  open: boolean;
  onClose: () => void;
  storeId: string;
  points: PointOption[];
  myPoint: string | null;
  onCreated: (id: string) => void;
  initialLines?: PrefillLine[];
  initialTo?: string | null;
  initialFrom?: string | null;
  /** Nota ya escrita (por ejemplo, desde un mensaje del chat). */
  initialNote?: string;
}) {
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  // Borrador guardado en este equipo (se salió por error, se cerró o se recargó): se recupera al abrir.
  const [draft0] = useState<StockRequestDraft | null>(() => (typeof window === "undefined" ? null : readStockDraft(storeId)));
  const hasPrefill = Boolean(initialLines?.length || initialNote?.trim());
  const draftValid = (d: StockRequestDraft | null) => Boolean(d && points.some((p) => p.id === d.from) && points.some((p) => p.id === d.to) && d.from !== d.to && (!myPoint || d.from === myPoint));
  const autoDraft = !hasPrefill && draftValid(draft0) ? draft0 : null;
  // Con productos ya elegidos (lista de productos, chat) y un borrador guardado: se pregunta si unirlos.
  const [offer, setOffer] = useState<StockRequestDraft | null>(() => (hasPrefill && draft0?.lines.length ? draft0 : null));
  const [restoredAt, setRestoredAt] = useState<string | null>(autoDraft?.at ?? null);
  const firstPoint = autoDraft?.from ?? myPoint ?? (initialFrom && points.some((p) => p.id === initialFrom) ? initialFrom : null) ?? points.find((p) => p.kind === "point")?.id ?? points[0]?.id ?? "";
  const [from, setFrom] = useState(firstPoint);
  const [to, setTo] = useState(() => autoDraft?.to ?? (initialTo && initialTo !== firstPoint && points.some((p) => p.id === initialTo) ? initialTo : null) ?? points.find((p) => p.id !== firstPoint && p.is_default)?.id ?? points.find((p) => p.id !== firstPoint && p.kind !== "point")?.id ?? points.find((p) => p.id !== firstPoint)?.id ?? "");
  const [lines, setLines] = useState<Line[]>(() => autoDraft ? autoDraft.lines.map((l) => ({ ...l, qty: Math.max(1, Number(l.qty) || 1) })) : (initialLines ?? []).map((l) => ({
    product_id: l.product_id, name: l.name, sku: l.sku, qty: Math.max(1, l.qty ?? 1), levels: l.levels,
    there: Number(l.levels[to] ?? 0), here: firstPoint ? Number(l.levels[firstPoint] ?? 0) : null,
  })));
  // Al cambiar de punto: las líneas con existencias conocidas se recalculan; las demás se quitan (como antes).
  const relocate = (nextFrom: string, nextTo: string) =>
    setLines((cur) => cur.filter((l) => l.levels).map((l) => ({ ...l, there: Number(l.levels?.[nextTo] ?? 0), here: Number(l.levels?.[nextFrom] ?? 0) })));
  const [note, setNote] = useState(autoDraft?.note ?? initialNote ?? "");
  const [urgent, setUrgent] = useState(autoDraft?.urgent ?? false);
  const [neededBy, setNeededBy] = useState(autoDraft?.neededBy ?? "");
  const sent = useRef(false);

  // Cada cambio se guarda al instante (mientras se decide si unir el borrador anterior, no se toca).
  useEffect(() => {
    if (!open || offer || sent.current) return;
    saveStockDraft(storeId, { from, to, lines, note, urgent, neededBy });
  }, [open, offer, storeId, from, to, lines, note, urgent, neededBy]);

  function joinDraft(d: StockRequestDraft) {
    setLines((cur) => {
      const have = new Set(cur.map((l) => l.product_id));
      return [...cur, ...d.lines.filter((l) => !have.has(l.product_id)).map((l) => ({ ...l, qty: Math.max(1, Number(l.qty) || 1) }))];
    });
    if (!note.trim() && d.note) setNote(d.note);
    setOffer(null);
  }
  async function startOver() {
    const ok = await Swal.fire({
      icon: "warning", title: "¿Empezar de cero?", text: `Se borran los ${lines.length} productos del borrador.`,
      showCancelButton: true, confirmButtonText: "Sí, borrar", cancelButtonText: "No", reverseButtons: true,
      background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#ef4444",
    });
    if (!ok.isConfirmed) return;
    setLines([]); setNote(""); setUrgent(false); setNeededBy(""); setRestoredAt(null);
    saveStockDraft(storeId, null);
  }
  function close() {
    if (lines.length && !sent.current) {
      void Swal.fire({ toast: true, position: "top", icon: "info", timer: 3200, showConfirmButton: false,
        title: "Pedido guardado como borrador", text: `${lines.length} producto${lines.length === 1 ? "" : "s"} · ábrelo otra vez para seguir.`,
        background: "var(--t-bg-base)", color: "var(--t-text)" });
    }
    onClose();
  }
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Al agregar un producto, el cursor pasa directo a su cantidad (como en el ingreso de factura).
  const qtyRefs = useRef(new Map<string, HTMLInputElement>());
  const focusNext = useRef<string | null>(null);
  const [flashId, setFlashId] = useState<string | null>(null);
  const { hits, loading, searchNow } = useProductSearch({ storeId, warehouseId: to || null, query: q, enabled: open && focus && Boolean(to), limit: 12 });
  // Escribir o pistolear solo busca; se elige con clic o con ↓/↑ y Enter.
  const pickHit = (h: (typeof hits)[number]) => { add({ product_id: h.id, name: h.name, sku: h.sku, qty: 1, there: h.wh_qty, here: null }); setQ(""); };
  // Pase y pase (pedido del usuario 30/11/2026): con «Código» encendido, el código leído (Enter del lector o la
  // cámara) agrega solo el producto (o le suma 1) y el cursor se queda en el buscador para el siguiente.
  const [codeOnly] = useCodeSearch();
  const searchRef = useRef<HTMLInputElement>(null);
  const [scanMsg, setScanMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Después de una lectura no se abre la lista de resultados hasta que se escriba otra cosa.
  const [quiet, setQuiet] = useState(false);
  const scanSeq = useRef(0);
  const keys = usePickKeys(hits.length, (i) => pickHit(hits[i]), {
    onSearch: () => (codeOnly ? void scanAdd(searchRef.current?.value ?? q) : searchNow()),
    onEscape: () => setQ(""),
  });
  const qtyBefore = useRef<{ id: string; qty: number } | null>(null);
  function toSearch(text: string) {
    const el = searchRef.current;
    if (!el) return;
    // Se pone ya (sin esperar a React) para que lo que siga tecleando el lector caiga detrás.
    el.value = text;
    setQ(text);
    keys.reset();
    setQuiet(false);
    el.focus();
    el.setSelectionRange(text.length, text.length);
  }
  async function scanAdd(code: string) {
    const c = code.trim();
    if (!c || !to) return;
    setQ("");
    keys.reset();
    setQuiet(true);
    const seq = ++scanSeq.current;
    try {
      const found = await exactProductHits(storeId, c, { warehouseId: to });
      if (found.length === 1) {
        const h = found[0];
        const now = (lines.find((l) => l.product_id === h.id)?.qty ?? 0) + 1;
        add({ product_id: h.id, name: h.name, sku: h.sku, qty: 1, there: h.wh_qty, here: null }, false);
        scanBeep(true);
        setScanMsg({ ok: true, text: `+1 ${h.name}${now > 1 ? ` (van ${now})` : ""}` });
        setFlashId(h.id);
        window.setTimeout(() => setFlashId((cur) => (cur === h.id ? null : cur)), 1300);
      } else if (!found.length) {
        scanBeep(false);
        setScanMsg({ ok: false, text: `No hay ningún producto con el código «${c}».` });
      } else {
        scanBeep(false);
        setScanMsg({ ok: false, text: `«${c}» lo tienen ${found.length} productos: elige cuál.` });
        if (seq === scanSeq.current && !searchRef.current?.value) { setQ(c); setQuiet(false); }
      }
    } catch (e) {
      scanBeep(false);
      setScanMsg({ ok: false, text: e instanceof Error ? e.message : "No se pudo buscar el código." });
    }
  }
  const thumbs = useThumbs([...lines.map((l) => l.product_id), ...hits.map((h) => h.id)]);
  const toName = points.find((p) => p.id === to)?.name ?? "allá";

  useEffect(() => {
    if (!open || !from || !to || from === to) return;
    let alive = true;
    void supabaseBrowser().rpc("erp_stock_request_suggestions", { p_store: storeId, p_from: from, p_to: to, p_low: 0 }).then(({ data }) => {
      if (alive) setSuggestions((data ?? []) as Suggestion[]);
    });
    return () => { alive = false; };
  }, [open, storeId, from, to]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  const added = useMemo(() => new Set(lines.map((l) => l.product_id)), [lines]);
  const pendingSuggestions = (suggestions ?? []).filter((s) => !added.has(s.product_id));

  function add(line: Line, focus = true) {
    setLines((cur) => (cur.some((l) => l.product_id === line.product_id) ? cur.map((l) => (l.product_id === line.product_id ? { ...l, qty: l.qty + 1 } : l)) : [...cur, line]));
    if (focus) focusNext.current = line.product_id;
  }

  useEffect(() => {
    const id = focusNext.current;
    if (!id) return;
    const el = qtyRefs.current.get(id);
    if (!el) return;
    focusNext.current = null;
    el.focus({ preventScroll: true });
    el.select();
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlashId(id);
    const t = window.setTimeout(() => setFlashId((cur) => (cur === id ? null : cur)), 1300);
    return () => window.clearTimeout(t);
  }, [lines]);

  async function submit() {
    if (!from || !to) return void Swal.fire({ icon: "warning", title: "Elige los puntos", background: "var(--t-bg-base)", color: "var(--t-text)" });
    if (!lines.length) return void Swal.fire({ icon: "warning", title: "Agrega productos", background: "var(--t-bg-base)", color: "var(--t-text)" });
    setSaving(true);
    // Antes de enviar (20261220): ¿ya está pedido en otro pedido abierto? ¿le alcanza a quien surte con lo que ya le pidieron?
    const pre = await supabaseBrowser().rpc("erp_stock_request_precheck", {
      p_store: storeId, p_from: from, p_to: to, p_items: lines.map((l) => ({ product_id: l.product_id, qty: l.qty })),
    });
    type Pre = { product_id: string; name: string; wanted: number; source_stock: number; already_requested: number; free_stock: number; mine_open: number[] };
    const rows = (!pre.error && (pre.data as { items?: Pre[] } | null)?.items) || [];
    const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const dup = rows.filter((r) => r.mine_open?.length);
    const tight = rows.filter((r) => r.wanted > r.free_stock);
    if (dup.length || tight.length) {
      const html = [
        dup.length ? `<p style="margin:0 0 6px"><b>Ya lo pidió tu punto</b> (pedido abierto, aún sin despachar):</p>${dup.map((r) => `• ${esc(r.name)} — pedido ${r.mine_open.map((n) => `#${n}`).join(", ")}`).join("<br>")}` : "",
        tight.length ? `<p style="margin:10px 0 6px"><b>No alcanza en ${esc(toName)}</b>:</p>${tight.map((r) => `• ${esc(r.name)} — pides ${r.wanted}; hay ${r.source_stock}${r.already_requested ? `, ya pedidas ${r.already_requested} por otros pedidos` : ""} → libres <b>${r.free_stock}</b>`).join("<br>")}` : "",
      ].join("");
      const go = await Swal.fire({
        icon: "warning", title: "Revisa antes de enviar", html: `<div style="text-align:left;font-size:13px;line-height:1.6">${html}</div>`,
        showCancelButton: true, confirmButtonText: "Enviar de todos modos", cancelButtonText: "Corregir", reverseButtons: true,
        background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#f59e0b",
      });
      if (!go.isConfirmed) {
        // Las existencias de quien surte se actualizan con lo libre de verdad.
        const free = new Map(rows.map((r) => [r.product_id, r.free_stock]));
        setLines((cur) => cur.map((l) => (free.has(l.product_id) ? { ...l, there: free.get(l.product_id)! } : l)));
        setSaving(false);
        return;
      }
    }
    const { data, error } = await supabaseBrowser().rpc("erp_stock_request_create", {
      p_store: storeId, p_from: from, p_to: to,
      p_items: lines.map((l) => ({ product_id: l.product_id, qty: l.qty })),
      p_note: note.trim() || null, p_priority: urgent ? "urgent" : "normal", p_needed_by: neededBy || null,
    });
    setSaving(false);
    if (error) return void Swal.fire({ icon: "error", title: "No se pudo enviar", text: srError(error), background: "var(--t-bg-base)", color: "var(--t-text)" });
    sent.current = true;
    saveStockDraft(storeId, null);
    void Swal.fire({ icon: "success", title: "¡Pedido enviado!", text: `${toName} ya recibió la notificación. Se abrió el chat del pedido.`, timer: 1800, showConfirmButton: false, background: "var(--t-bg-base)", color: "var(--t-text)" });
    onCreated(String(data));
  }

  // REM (voz): «pídele a la bodega», «cinco de la AB-1240», «urgente», «nota …», «listo» → «¿Lo envío?».
  const voiceAdapter = useRef<ListVoiceAdapter | null>(null);
  useEffect(() => {
    const pick = (spoken: string) => matchPlace(spoken, points.filter((p) => p.id !== from));
    const changeTo = (id: string) => { setTo(id); relocate(from, id); };
    voiceAdapter.current = {
      title: "Pedido interno",
      examples: ["Pídele a la bodega principal", "Cinco de la A B guion doce cuarenta", "La dos (cuando te lea opciones)", "Cambia la zapatera a tres · Quita el último", "Urgente · Nota: para el sábado", "Foto", "Listo → ¿Lo envío? → Sí"],
      intro: () => (to ? `Pedido a ${toName.toLowerCase()}. Dime los productos y cuántos.` : "¿A quién le pides? Di, por ejemplo: a la bodega principal."),
      search: async (q, limit) => {
        const { data } = await supabaseBrowser().rpc("erp_search_products", { p_store: storeId, p_q: q, p_warehouse: to || null, p_in_stock: false, p_limit: limit ?? 6 });
        return ((data ?? []) as Array<{ id: string; name: string; sku: string | null; barcode: string | null; wh_qty: number; active?: boolean }>).map((h) => ({ id: h.id, name: h.name, sku: h.sku, barcode: h.barcode, avail: Number(h.wh_qty ?? 0) }));
      },
      lines: lines.map((l) => ({ id: l.product_id, name: l.name, sku: l.sku, qty: l.qty })),
      put: (hit, qty) => setLines((cur) => (cur.some((l) => l.product_id === hit.id)
        ? cur.map((l) => (l.product_id === hit.id ? { ...l, qty: Math.max(1, qty) } : l))
        : [...cur, { product_id: hit.id, name: hit.name, sku: hit.sku, qty: Math.max(1, qty), there: hit.avail ?? 0, here: null }])),
      remove: (id) => setLines((cur) => cur.filter((l) => l.product_id !== id)),
      revealStock: true,
      stockWord: "allá hay",
      custom: (t) => {
        // «Pídele a la bodega», «quiero hacer un pedido interno a Zamora»; sin destino aún, también «la bodega» sola.
        const asked = t.match(/(?:pidele|pedirle|pedir|pide|pedido(?: interno)?)(?: (?:mercancia|productos|cosas|surtido))?\s+(?:a|para|de)\s+(?:la |el )?(.+)$/);
        const spoken = asked?.[1] ?? (!to ? t.replace(/^(?:a |para )?(?:la |el )?/, "") : null);
        if (spoken) {
          const p = pick(spoken);
          if (p) { changeTo(p.id); return { say: `Listo, el pedido es para ${p.name.toLowerCase()}. Dime los productos.` }; }
          if (asked) return { say: `No encontré «${spoken}». ¿A quién le pides?` };
        }
        if (/^(?:es )?urgente$|^(?:marcalo|ponlo) (?:como )?urgente$/.test(t)) { setUrgent(true); return { say: "Marcado como urgente." }; }
        if (/^(?:no es urgente|quita(?:le)? lo urgente|normal)$/.test(t)) { setUrgent(false); return { say: "Ya no es urgente." }; }
        const n = t.match(/^(?:nota|notas|anota|observacion)[: ]+(.+)$/);
        if (n) { setNote(n[1]); return { say: "Anoté la nota." }; }
        return null;
      },
      missing: () => (!to ? "¿A quién le pides?" : null),
      confirm: () => `Son ${lines.length} productos y ${lines.reduce((a, l) => a + l.qty, 0)} unidades para ${toName.toLowerCase()}${urgent ? ", urgente" : ""}. ¿Lo envío?`,
      submit: async () => { await submit(); return sent.current ? { ok: true, say: "Pedido enviado. Se abrió el chat del pedido." } : { ok: false, say: "No se envió. Revisa el aviso en pantalla." }; },
    };
  });
  const voice = useListVoice(voiceAdapter, open && Boolean(from));

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div key="new-sr" className="fixed inset-0 z-120 flex justify-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <button type="button" aria-label="Cerrar" className="absolute inset-0 cursor-default bg-black/55 backdrop-blur-[3px]" onClick={close} />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="Nuevo pedido interno"
            className="relative flex h-dvh w-full max-w-2xl flex-col border-l shadow-[0_0_80px_rgba(0,0,0,0.45)]"
            style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)", color: "var(--t-text)" }}
            initial={{ x: 60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 60, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
          >
            <header className="flex items-start justify-between gap-3 border-b px-5 py-4" style={{ borderColor: "var(--t-card-border)" }}>
              <div>
                <p className="text-xs font-bold uppercase tracking-widest" style={{ color: "var(--t-accent)" }}>Nuevo pedido interno</p>
                <h3 className="mt-0.5 text-lg font-black">Pide mercancía a otro punto o bodega</h3>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {/* La ventana tapa el encabezado: REM se llama desde aquí. */}
                <RemCallButton />
                <button type="button" onClick={close} className="grid h-10 w-10 place-items-center rounded-full border transition hover:rotate-90" style={{ borderColor: "var(--t-card-border)" }} aria-label="Cerrar">
                  <X size={16} />
                </button>
              </div>
            </header>

            <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
              {offer ? (
                <div className="rounded-2xl border p-3 text-sm" style={{ borderColor: "#f59e0b", background: "rgba(245,158,11,.1)" }}>
                  <p className="font-bold">📝 Tienes un pedido sin enviar con {offer.lines.length} producto{offer.lines.length === 1 ? "" : "s"} ({draftAge(offer.at)}).</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={() => joinDraft(offer)} className="rounded-xl px-3 py-2 text-xs font-black text-white" style={{ background: "#f59e0b" }}>Unirlo a este pedido</button>
                    <button type="button" onClick={() => setOffer(null)} className="rounded-xl border px-3 py-2 text-xs font-bold" style={{ borderColor: "var(--t-card-border)" }}>No, descartarlo</button>
                  </div>
                </div>
              ) : restoredAt && lines.length ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-sm" style={{ borderColor: "color-mix(in oklab, #22c55e 50%, var(--t-card-border))", background: "rgba(34,197,94,.1)" }}>
                  <span><b>📝 Recuperamos tu pedido sin enviar</b> · {lines.length} producto{lines.length === 1 ? "" : "s"} · guardado {draftAge(restoredAt)}</span>
                  <button type="button" onClick={() => void startOver()} className="rounded-xl border px-3 py-1.5 text-xs font-bold" style={{ borderColor: "var(--t-card-border)" }}>Empezar de cero</button>
                </div>
              ) : lines.length ? (
                <p className="text-[11px]" style={{ color: "var(--t-muted)" }}>💾 Se guarda solo en este equipo mientras lo armas: si sales por error, al abrir otra vez sigue aquí.</p>
              ) : null}
              <div className="grid items-end gap-2 sm:grid-cols-[1fr_auto_1fr]">
                <label className="block text-xs font-semibold" style={{ color: "var(--t-muted)" }}>
                  Pide (llega a)
                  <select className={`${field} mt-1`} style={fieldStyle} value={from} disabled={Boolean(myPoint)} onChange={(e) => { const next = e.target.value; const nextTo = next === to ? "" : to; setFrom(next); if (next === to) setTo(""); relocate(next, nextTo); }}>
                    {points.map((p) => <option key={p.id} value={p.id}>{p.kind === "point" ? "📍" : "🏬"} {p.name}</option>)}
                  </select>
                </label>
                <span className="hidden pb-3 sm:block"><ArrowRight size={18} style={{ color: "var(--t-muted)" }} className="rotate-180" /></span>
                <label className="block text-xs font-semibold" style={{ color: "var(--t-muted)" }}>
                  Le pide a (sale de)
                  <select className={`${field} mt-1`} style={fieldStyle} value={to} onChange={(e) => { setTo(e.target.value); relocate(from, e.target.value); }}>
                    <option value="">Elegir…</option>
                    {points.filter((p) => p.id !== from).map((p) => <option key={p.id} value={p.id}>{p.kind === "point" ? "📍" : "🏬"} {p.name}</option>)}
                  </select>
                </label>
              </div>

              {to && pendingSuggestions.length ? (
                <section className="rounded-2xl border p-3" style={{ borderColor: "color-mix(in oklab, var(--t-accent) 40%, transparent)", background: "color-mix(in oklab, var(--t-accent) 8%, transparent)" }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-2 text-sm font-bold"><Sparkles size={15} /> Agotados en tu punto que sí hay en {toName}</p>
                    <button type="button" onClick={() => pendingSuggestions.forEach((s) => add({ product_id: s.product_id, name: s.name, sku: s.sku, qty: 1, there: s.there, here: s.here }, false))} className="rounded-full px-3 py-1 text-xs font-bold text-white" style={{ background: "var(--t-accent)" }}>
                      Agregar todos ({pendingSuggestions.length})
                    </button>
                  </div>
                  <div className="mt-2 flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
                    {pendingSuggestions.slice(0, 60).map((s) => (
                      <button key={s.product_id} type="button" onClick={() => add({ product_id: s.product_id, name: s.name, sku: s.sku, qty: 1, there: s.there, here: s.here })} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition hover:-translate-y-0.5" style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)" }}>
                        <span className="font-semibold">{s.name}</span>
                        <span style={{ color: "#22c55e" }}>allá {s.there}</span>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}

              {to ? (
                <div className="relative">
                  <Search size={15} className="pointer-events-none absolute left-3.5 top-3.5 opacity-60" />
                  <input
                    className={field}
                    style={{ ...fieldStyle, paddingLeft: "2.4rem", paddingRight: "11.4rem" }}
                    placeholder={codeOnly ? `Escanea: cada código se agrega solo…  (F2)` : `Buscar producto para pedir a ${toName}…  (F2)`}
                    data-product-search
                    ref={searchRef}
                    value={q}
                    onFocus={() => setFocus(true)}
                    onBlur={() => window.setTimeout(() => setFocus(false), 150)}
                    onChange={(e) => { setQ(e.target.value); keys.reset(); setQuiet(false); }}
                    onKeyDown={keys.onKeyDown}
                    enterKeyHint="search"
                    autoComplete="off"
                  />
                  <span className="absolute right-[5.75rem] top-1.5">
                    <CodeToggle compact className="mt-0.5" onChange={() => setFocus(true)} />
                  </span>
                  <span className="absolute right-12 top-1.5">
                    <ScanButton className="h-9 border-0" onCode={(c) => { if (codeOnly) { void scanAdd(c); return; } setQ(c); keys.reset(); setFocus(true); setQuiet(false); }} />
                  </span>
                  <span className="absolute right-1.5 top-1.5" data-rem-photo>
                    <ProductPhotoButton storeId={storeId} activeOnly compact className="h-9 border-0" pickLabel="Pedir" onPick={async (h) => {
                      const row = await productHitFromPhoto(storeId, h, to || null);
                      if (row) { add({ product_id: row.id, name: row.name, sku: row.sku, qty: 1, there: row.wh_qty, here: null }); voice.picked({ id: row.id, name: row.name, sku: row.sku, avail: row.wh_qty }); }
                    }} />
                  </span>
                  {focus && !quiet ? (
                    <div className="absolute left-0 right-0 z-10 mt-1 max-h-72 overflow-y-auto rounded-2xl border p-1 shadow-2xl" style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)" }}>
                      {loading && !hits.length ? <p className="p-3 text-sm" style={{ color: "var(--t-muted)" }}>Buscando…</p> : null}
                      {!loading && !hits.length ? <p className="p-3 text-sm" style={{ color: "var(--t-muted)" }}>Sin resultados.</p> : null}
                      {hits.map((h, i) => (
                        <button
                          key={h.id}
                          type="button"
                          ref={i === keys.active ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => keys.hover(i)}
                          onClick={() => pickHit(h)}
                          className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition hover:bg-[color:var(--t-card-bg)]"
                          style={i === keys.active ? { background: "color-mix(in oklab, var(--t-accent) 14%, transparent)", outline: "2px solid color-mix(in oklab, var(--t-accent) 45%, transparent)" } : undefined}
                        >
                          <Thumb src={thumbs[h.id]} size={38} />
                          <span className="min-w-0 flex-1">
                            <ProductName name={h.name} className="font-semibold" expandable={false} />
                            <span className="text-xs" style={{ color: "var(--t-muted)" }}>{h.sku ?? "Sin código"}</span>
                          </span>
                          <span className="text-right text-xs font-bold" style={{ color: h.wh_qty > 0 ? "#22c55e" : "#ef4444" }}>
                            {h.wh_qty > 0 ? `Hay ${h.wh_qty} allá` : "Agotado allá"}
                            {added.has(h.id) ? <span className="block" style={{ color: "var(--t-accent)" }}>En el pedido ✓</span> : null}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {to && scanMsg ? (
                <p className="-mt-1 px-1 text-xs font-bold" style={{ color: scanMsg.ok ? "#16a34a" : "#ef4444" }} role="status">{scanMsg.ok ? "✓" : "✕"} {scanMsg.text}</p>
              ) : to && codeOnly ? (
                <p className="-mt-1 px-1 text-xs" style={{ color: "var(--t-muted)" }}>📟 «Código» encendido: pasa el lector (o la cámara) y cada producto se agrega solo; la cantidad se cambia en la lista.</p>
              ) : null}

              {lines.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-8 text-center text-sm" style={{ borderColor: "var(--t-card-border)", color: "var(--t-muted)" }}>
                  <PackageSearch className="mx-auto mb-2 opacity-60" />
                  Busca productos o toca los agotados sugeridos para armar el pedido.
                </div>
              ) : (
                <div className="space-y-2">
                  <AnimatePresence initial={false}>
                    {lines.map((l) => (
                      <motion.div key={l.product_id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24 }} className="flex items-center gap-3 rounded-2xl border p-2.5 transition-colors duration-500" style={{ borderColor: flashId === l.product_id ? "#22c55e" : l.qty > l.there ? "color-mix(in oklab, #f59e0b 50%, transparent)" : "var(--t-card-border)", background: flashId === l.product_id ? "color-mix(in oklab, #22c55e 10%, transparent)" : undefined }}>
                        <Thumb src={thumbs[l.product_id]} size={42} zoom alt={l.name} />
                        <div className="min-w-0 flex-1">
                          <ProductName name={l.name} className="text-sm font-semibold" />
                          <p className="text-xs" style={{ color: l.there > 0 ? "var(--t-muted)" : "#ef4444" }}>
                            {l.there > 0 ? `Allá hay ${l.there}` : "Allá está agotado"}{l.here !== null ? ` · Aquí ${l.here}` : ""}
                            {l.qty > l.there && l.there > 0 ? <span className="text-amber-500"> · pides más de lo que hay</span> : null}
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <button type="button" onClick={() => setLines((cur) => cur.map((x) => (x.product_id === l.product_id ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))} className="grid h-8 w-8 place-items-center rounded-lg border text-lg leading-none" style={{ borderColor: "var(--t-card-border)" }} aria-label="Menos">−</button>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={l.qty}
                            ref={(el) => { if (el) qtyRefs.current.set(l.product_id, el); else qtyRefs.current.delete(l.product_id); }}
                            onFocus={(e) => { qtyBefore.current = { id: l.product_id, qty: l.qty }; e.currentTarget.select(); }}
                            onMouseUp={(e) => e.preventDefault()}
                            onKeyDown={(e) => {
                              // Enter: listo este producto → buscar el siguiente.
                              if (e.key === "Enter") {
                                e.preventDefault();
                                setPickerOpen(true);
                              }
                            }}
                            onChange={(e) => {
                              const raw = e.target.value;
                              // El lector escribiendo en una cantidad (letras o más de 5 cifras) es un código: la cantidad
                              // vuelve a lo que tenía y lo escrito pasa al buscador, donde el lector termina con Enter.
                              if (/[^\d\s]/.test(raw) || raw.replace(/\D/g, "").length > 5) {
                                const before = qtyBefore.current?.id === l.product_id ? qtyBefore.current.qty : null;
                                if (before !== null) setLines((cur) => cur.map((x) => (x.product_id === l.product_id ? { ...x, qty: before } : x)));
                                toSearch(raw.trim());
                                return;
                              }
                              setLines((cur) => cur.map((x) => (x.product_id === l.product_id ? { ...x, qty: Math.max(1, Number(raw.replace(/\D/g, "")) || 1) } : x)));
                            }}
                            className="h-8 w-14 rounded-lg border text-center text-sm font-bold outline-none"
                            style={fieldStyle}
                            aria-label={`Cantidad de ${l.name}`}
                          />
                          <button type="button" onClick={() => setLines((cur) => cur.map((x) => (x.product_id === l.product_id ? { ...x, qty: x.qty + 1 } : x)))} className="grid h-8 w-8 place-items-center rounded-lg border text-lg leading-none" style={{ borderColor: "var(--t-card-border)" }} aria-label="Más">+</button>
                        </div>
                        <button type="button" onClick={() => {
                          const index = lines.findIndex((x) => x.product_id === l.product_id);
                          setLines((cur) => cur.filter((x) => x.product_id !== l.product_id));
                          undoToast(`Quitaste «${l.name}»`, () => setLines((cur) => (cur.some((x) => x.product_id === l.product_id) ? cur : reinsert(cur, l, index))));
                        }} className="grid h-8 w-8 place-items-center rounded-full border text-xs text-red-400" style={{ borderColor: "color-mix(in oklab, #ef4444 40%, transparent)" }} aria-label={`Quitar ${l.name}`}>
                          ✕
                        </button>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  {/* Flotante: siempre a la mano aunque la lista sea larga. */}
                  <div className="pointer-events-none sticky bottom-0 z-20 flex justify-center pb-1 pt-2">
                    <button
                      type="button"
                      onClick={() => setPickerOpen(true)}
                      className="pointer-events-auto inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-black text-white shadow-[0_10px_28px_-8px_var(--t-accent)] transition hover:-translate-y-0.5 active:scale-95"
                      style={{ background: "linear-gradient(135deg, var(--t-accent), var(--t-accent2, var(--t-accent)))" }}
                    >
                      <span className="grid h-6 w-6 place-items-center rounded-full bg-white/25 text-base">＋</span>
                      Agregar otro producto <span className="rounded-full bg-white/25 px-2 text-[11px]">{lines.length}</span>
                    </button>
                  </div>
                </div>
              )}
              <ProductSearchModal
                open={pickerOpen}
                onClose={() => setPickerOpen(false)}
                storeId={storeId}
                warehouseId={to || null}
                addedQty={Object.fromEntries(lines.map((l) => [l.product_id, l.qty]))}
                title={`Agregar producto · lo pides a ${toName}`}
                stockLabel={(h) => (h.wh_qty > 0 ? `Hay ${h.wh_qty} allá` : "Agotado allá")}
                onPick={(h) => add({ product_id: h.id, name: h.name, sku: h.sku, qty: 1, there: h.wh_qty, here: null })}
                onScanAdd={(h) => { add({ product_id: h.id, name: h.name, sku: h.sku, qty: 1, there: h.wh_qty, here: null }, false); return null; }}
              />

              <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                <textarea className={`${field} min-h-20`} style={fieldStyle} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Mensaje para quien prepara (opcional): para cuándo, para qué cliente…" />
                <div className="space-y-2">
                  <button type="button" onClick={() => setUrgent((u) => !u)} className="flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold transition" style={urgent ? { background: "#ef4444", borderColor: "transparent", color: "#fff" } : { borderColor: "var(--t-card-border)" }}>
                    <Zap size={15} /> {urgent ? "Urgente" : "Marcar urgente"}
                  </button>
                  <label className="block text-xs font-semibold" style={{ color: "var(--t-muted)" }}>
                    Lo necesito para
                    <DateField value={neededBy} onChange={(v) => setNeededBy(v)} className="mt-1" />
                  </label>
                </div>
              </div>
            </div>

            <footer className="flex items-center justify-between gap-2 border-t px-5 py-3" style={{ borderColor: "var(--t-card-border)" }}>
              <p className="text-xs" style={{ color: "var(--t-muted)" }}>{lines.length} producto{lines.length === 1 ? "" : "s"} · {lines.reduce((s, l) => s + l.qty, 0)} und.</p>
              <button type="button" onClick={() => void submit()} disabled={saving || !lines.length || !to} className="rounded-xl px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50" style={{ background: "linear-gradient(135deg, var(--t-accent), var(--t-accent2, var(--t-accent)))" }}>
                {saving ? "Enviando…" : "📨 Enviar pedido y abrir chat"}
              </button>
            </footer>
          </motion.aside>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
