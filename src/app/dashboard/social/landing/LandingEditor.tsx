"use client";
/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CodeToggle } from "@/components/products/CodeToggle";
import { useCodeSearch } from "@/lib/products/code-match";
import { applyCodeFilter, codeFilter } from "@/lib/products/code-search";
import Swal from "@/lib/swal";
import { ArrowDown, ArrowLeft, ArrowUp, Eye, ImagePlus, Laptop, Maximize2, Minimize2, Monitor, Plus, Rocket, Save, Search, Smartphone, Tablet, Trash2, X } from "lucide-react";
import { fiscalApi } from "@/lib/fiscal/client";
import type { ImportedProduct } from "@/lib/landing/import";
import { supabaseBrowser } from "@/lib/supabase/client";
import { IMAGE_CACHE_SECONDS, prepareImage } from "@/lib/image-prepare";
import { DateField } from "@/components/forms/Fields";
import { EMPTY_PRODUCT_DETAILS } from "@/lib/product-details";
import { catalogSlug } from "@/lib/catalogs";
import { CTA_BACKGROUNDS, CTA_STYLES, SECTION_KEYS, SOLD_WINDOWS, VIEWERS_WINDOWS, type CtaBackground, type CtaStyle, type SectionKey, type SoldWindow, type ViewersWindow, DEFAULT_LANDING, LANDING_FONTS, LANDING_SLUG, SECTION_NAMES, normalizeLanding, optionDims, type LandingConfig, type LandingFont } from "@/lib/landing/config";
import { LANDING_TEMPLATES, applyTemplate } from "@/lib/landing/templates";
import type { LandingData, LandingItem } from "@/app/[slug]/oferta/[page]/LandingView";
import { Field, Pill, Switch, errorText, inputCls, inputStyle, softBox, swalTheme } from "../catalogs/ui";
import { richToPlain } from "@/lib/rich-text";
import { searchDelay } from "@/lib/search-timing";
import { ProductPhotoButton } from "@/app/dashboard/PhotoSearchControls";

export type CatalogOption = { id: string; slug: string; name: string; access_key: string | null; active: boolean; point_id: string | null; point_name?: string | null };
export type StoreInfo = { id: string; slug: string; name: string; logo_url: string | null; whatsapp: string | null };
export type LandingRow = { id?: string; name: string; slug: string; status: "draft" | "published" | "paused" | "archived"; catalog_id: string; product_ids: string[]; config: LandingConfig };
type ProductHit = { id: string; name: string; image_url: string | null; sku: string | null; stock: number | null };

const ACCENTS = ["#e11d48", "#db2777", "#9333ea", "#2563eb", "#0891b2", "#16a34a", "#ea580c", "#ca8a04", "#0f172a", "#b45309"];
const bogotaLocal = (iso: string | null) => (iso ? new Date(Date.parse(iso) - 5 * 3600_000).toISOString().slice(0, 16) : "");
const fromBogota = (local: string) => (local ? `${local.length === 10 ? `${local}T23:59` : local}:00-05:00` : null);

async function uploadImage(file: File): Promise<string> {
  const sb = supabaseBrowser();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) throw new Error("Tu sesión terminó.");
  const prepared = await prepareImage(file);
  if (prepared.blob.size > 2 * 1024 * 1024) throw new Error("La imagen pesa más de 2 MB. Prueba con otra.");
  const path = `${auth.user.id}/landing/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${prepared.ext}`;
  const { error } = await sb.storage.from("product-images").upload(path, prepared.blob, { upsert: true, cacheControl: IMAGE_CACHE_SECONDS, contentType: prepared.contentType });
  if (error) throw error;
  return sb.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}

/** Sección del editor que se abre y se cierra: título grande, color al abrirla y botón claro de «Abrir / Cerrar». */
function Block({ id, title, emoji, hint, children, open = false }: { id?: string; title: string; emoji: string; hint?: string; children: ReactNode; open?: boolean }) {
  return (
    <details data-block data-key={id} open={open} className="lp-block group rounded-3xl border-2 transition-shadow open:shadow-lg" style={softBox}>
      <summary className="lp-block-head relative flex cursor-pointer overflow-hidden rounded-[22px] group-open:rounded-b-none select-none list-none items-center gap-3 p-4 pl-5 transition sm:gap-4">
        <span className="lp-block-bar absolute inset-y-0 left-0 w-1.5" />
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-2xl shadow-sm transition group-open:scale-105" style={{ background: "linear-gradient(135deg, color-mix(in oklab, var(--t-accent) 30%, transparent), color-mix(in oklab, var(--t-accent) 8%, transparent))" }}>{emoji}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-black leading-tight sm:text-lg">{title}</span>
          {hint ? <span className="mt-0.5 block text-xs leading-4" style={{ color: "var(--t-muted)" }}>{hint}</span> : null}
        </span>
        <span className="lp-block-toggle flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition" style={{ borderColor: "var(--t-card-border)" }}>
          <span className="group-open:hidden">Abrir</span><span className="hidden group-open:inline">Cerrar</span>
          <span className="inline-block text-sm leading-none transition-transform duration-200 group-open:rotate-180">▾</span>
        </span>
      </summary>
      <div className="space-y-3 border-t px-4 py-4 sm:px-5" style={{ borderColor: "var(--t-card-border)" }}>{children}</div>
    </details>
  );
}

const BLOCK_CSS = `
.lp-block summary::-webkit-details-marker{display:none}
.lp-block .lp-block-bar{background:transparent;transition:background .2s}
.lp-block[open]{border-color:color-mix(in oklab,var(--t-accent) 55%,var(--t-card-border))!important}
.lp-block[open] .lp-block-bar{background:var(--t-accent)}
.lp-block[open] .lp-block-head{background:color-mix(in oklab,var(--t-accent) 10%,transparent)}
.lp-block .lp-block-head:hover{background:color-mix(in oklab,var(--t-accent) 7%,transparent)}
.lp-block .lp-block-head:hover .lp-block-bar{background:color-mix(in oklab,var(--t-accent) 50%,transparent)}
.lp-block.lp-flash{animation:lpFlash 1.6s ease-out}
@keyframes lpFlash{0%,40%{box-shadow:0 0 0 4px var(--t-accent)}100%{box-shadow:0 0 0 0 transparent}}
.lp-block[open] .lp-block-toggle{background:var(--t-accent);border-color:transparent!important;color:#fff}
`;

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border p-3 transition hover:brightness-110" style={softBox}>
      <div className="min-w-0"><p className="text-sm font-semibold">{label}</p>{hint ? <p className="text-xs" style={{ color: "var(--t-muted)" }}>{hint}</p> : null}</div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </label>
  );
}

type BoldBrief = { accounts: Array<{ id: string; name: string; mode: "test" | "production"; ready: boolean; is_default: boolean }>; resolved: string | null; point: string | null; missing?: boolean };

/** Bold en la landing: el cliente paga ahí mismo con la cuenta Bold del punto (u otra), con su propio descuento. */
function BoldBlock({ cfg, bold, charger, onChange }: {
  cfg: LandingConfig; bold: BoldBrief | null; charger: BoldBrief["accounts"][number] | null;
  onChange: (p: Partial<LandingConfig["payments"]>) => void;
}) {
  const p = cfg.payments;
  const none = bold && !bold.accounts.length;
  const auto = bold?.accounts.find((a) => a.id === bold.resolved) ?? null;
  return (
    <div className="rounded-2xl border p-3" style={{ borderColor: p.bold ? "color-mix(in oklab, #10b981 55%, var(--t-card-border))" : "var(--t-card-border)", background: p.bold ? "color-mix(in oklab, #10b981 7%, transparent)" : "transparent" }}>
      <Toggle label="⚡ Paga ya con Bold" hint="Tarjeta, PSE, Nequi o Bancolombia ahí mismo en la landing. El dinero llega a la cuenta Bold del punto." checked={p.bold} onChange={(v) => onChange({ bold: v })} />
      {p.bold ? (
        <div className="mt-3 space-y-3">
          {bold?.missing ? <p className="rounded-xl border p-2 text-xs" style={softBox}>⚠️ Falta ejecutar la migración 20261259_bold_pagos.sql en Supabase.</p> : null}
          {none ? (
            <p className="rounded-xl border p-3 text-xs leading-5" style={softBox}>
              🔌 Aún no hay cuentas Bold. Conéctala en <a href="/dashboard/store/billing#bold" target="_blank" rel="noopener noreferrer" className="font-bold underline">Mi tienda → Facturación → Bold</a> (solo el dueño) y vuelve aquí.
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Descuento por pagar con Bold"><Num value={p.bold_pct} max={30} suffix="%" onChange={(bold_pct) => onChange({ bold_pct })} /></Field>
            <Field label="Etiqueta llamativa (opcional)">
              <input value={p.bold_badge} maxLength={60} onChange={(e) => onChange({ bold_badge: e.target.value })} placeholder={p.bold_pct > 0 ? `Ahorra ${p.bold_pct}%` : "Ej. Envío prioritario"} className={inputCls} style={inputStyle} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {["Envío prioritario", "Sale hoy mismo", "Pago 100 % seguro", "Recomendado"].map((t) => (
              <button key={t} type="button" onClick={() => onChange({ bold_badge: p.bold_badge === t ? "" : t })} className="rounded-full border px-2.5 py-1 text-[11px] font-bold" style={p.bold_badge === t ? { background: "#10b981", color: "#fff", borderColor: "#10b981" } : softBox}>{t}</button>
            ))}
          </div>
          {bold?.accounts.length ? (
            <Field label="¿Con qué Bold cobra esta landing?">
              <select value={p.bold_account ?? ""} onChange={(e) => onChange({ bold_account: e.target.value || null })} className={inputCls} style={inputStyle}>
                <option value="">{auto ? `Automático: ${auto.name}${bold.point ? ` (la del punto ${bold.point})` : " (la de por defecto)"}` : "Automático: la del punto o la de por defecto"}</option>
                {bold.accounts.map((a) => <option key={a.id} value={a.id} disabled={!a.ready}>{a.name}{a.mode === "test" ? " · 🧪 pruebas" : " · 🚀 producción"}{a.ready ? "" : " (sin llaves)"}</option>)}
              </select>
            </Field>
          ) : null}
          {charger ? (
            <p className="flex flex-wrap items-center gap-2 text-xs" style={{ color: "var(--t-muted)" }}>
              Cobra: <b style={{ color: "var(--t-text)" }}>{charger.name}</b>
              {charger.mode === "test" ? <Pill>🧪 Modo pruebas: no cobra dinero real</Pill> : <Pill tone="good">🚀 Producción: cobra de verdad</Pill>}
            </p>
          ) : bold && bold.accounts.length ? <p className="text-xs font-bold text-amber-500">⚠️ Ninguna cuenta Bold está lista para esta landing (revisa las llaves o el punto).</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function Num({ value, onChange, min = 0, max = 100, suffix }: { value: number; onChange: (v: number) => void; min?: number; max?: number; suffix?: string }) {
  return (
    <div className="flex items-center gap-2">
      <input type="number" inputMode="numeric" min={min} max={max} value={Number.isFinite(value) ? value : 0} onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || 0)))} className={inputCls} style={inputStyle} />
      {suffix ? <span className="text-sm font-semibold" style={{ color: "var(--t-muted)" }}>{suffix}</span> : null}
    </div>
  );
}

function ImageInput({ value, onChange, label = "Foto" }: { value: string; onChange: (v: string) => void; label?: string }) {
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-2">
      {value ? <img src={value} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" /> : null}
      <input value={value} onChange={(e) => onChange(e.target.value.trim())} placeholder={`${label}: pega un enlace https:// o sube una`} className={inputCls} style={inputStyle} />
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (!f) return;
        setBusy(true);
        try { onChange(await uploadImage(f)); } catch (err) { void Swal.fire({ icon: "error", title: "No se pudo subir", text: errorText(err), ...swalTheme }); } finally { setBusy(false); }
      }} />
      <button type="button" onClick={() => file.current?.click()} disabled={busy} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border" style={softBox} title="Subir foto">{busy ? "…" : <ImagePlus size={16} />}</button>
      {value ? <button type="button" onClick={() => onChange("")} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border" style={softBox} title="Quitar" aria-label="Quitar"><X size={16} /></button> : null}
    </div>
  );
}

/** Textos que se pueden editar directo en la vista previa. */
const INLINE_FIELD = /^(headline|subheadline|badge|promo_text|cta_text|topbar_text|sticky_text|cta_block\.(title|text|button)|(benefits|stories)\.\d{1,2}\.(title|text)|testimonials\.\d{1,2}\.text|faqs\.\d{1,2}\.(q|a))$/;

/** Copia la configuración cambiando un valor por su ruta (ej. ["benefits", "2", "title"]). */
function setPath(cfg: LandingConfig, path: string[], value: string): LandingConfig {
  const set = (obj: unknown, keys: string[]): unknown => {
    const [k, ...rest] = keys;
    if (Array.isArray(obj)) {
      const i = Number(k);
      if (!Number.isInteger(i) || i < 0 || i >= obj.length) return obj;
      return obj.map((x, j) => (j === i ? (rest.length ? set(x, rest) : value) : x));
    }
    const o = (obj && typeof obj === "object" ? obj : {}) as Record<string, unknown>;
    return { ...o, [k]: rest.length ? set(o[k], rest) : value };
  };
  return set(cfg, path) as LandingConfig;
}

/** Íconos para beneficios, agrupados por lo que comunican. */
const ICON_GROUPS: Array<[string, string[]]> = [
  ["Envío y entrega", ["🚚", "📦", "🛵", "✈️", "📍", "⏱️", "🏠", "🗺️"]],
  ["Pago y precio", ["💵", "💳", "💰", "🏷️", "🤑", "🧾", "📱", "🪙"]],
  ["Confianza y garantía", ["🛡️", "🔒", "✅", "🤝", "🏅", "⭐", "🔁", "💯"]],
  ["Calidad y beneficios", ["✨", "💎", "🔥", "🌟", "👍", "💪", "🎯", "🚀"]],
  ["Moda y calzado", ["👗", "👕", "👖", "👟", "👠", "👜", "🧢", "💍"]],
  ["Belleza y bienestar", ["💄", "🧴", "🌿", "💆", "🧖", "🌸", "💧", "🍃"]],
  ["Tecnología", ["🎧", "📱", "🔋", "⚡", "🔊", "⌚", "💻", "📷"]],
  ["Hogar y cocina", ["🏡", "🍳", "🧼", "🛋️", "🧺", "🪴", "🧹", "☕"]],
  ["Atención", ["💬", "📞", "🙋", "❤️", "😍", "🎁", "🎉", "👌"]],
];

/** Elegir el ícono: toca el botón y escoge de la cuadrícula (o escribe uno propio). */
function IconPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex h-full min-h-22 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed transition hover:-translate-y-0.5" style={{ ...inputStyle, borderColor: open ? "var(--t-accent)" : "var(--t-card-border)" }} aria-label="Elegir ícono" aria-expanded={open}>
        <span className="text-3xl leading-none">{value || "✨"}</span>
        <span className="text-[10px] font-bold" style={{ color: "var(--t-muted)" }}>Cambiar</span>
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-30 mt-2 w-[min(320px,calc(100vw-48px))] rounded-2xl border p-3 shadow-2xl" style={{ ...softBox, background: "var(--t-bg-base)" }}>
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {ICON_GROUPS.map(([group, icons]) => (
              <div key={group}>
                <p className="mb-1 text-[10px] font-black uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>{group}</p>
                <div className="grid grid-cols-8 gap-1">
                  {icons.map((ic) => (
                    <button key={group + ic} type="button" onClick={() => { onChange(ic); setOpen(false); }} className="grid aspect-square place-items-center rounded-lg text-xl transition hover:scale-110"
                      style={{ background: value === ic ? "color-mix(in oklab, var(--t-accent) 25%, transparent)" : "transparent", outline: value === ic ? "2px solid var(--t-accent)" : undefined }} title={ic}>
                      {ic}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <label className="mt-2 flex items-center gap-2 border-t pt-2 text-xs font-semibold" style={{ borderColor: "var(--t-card-border)", color: "var(--t-muted)" }}>
            Otro:
            <input value={value} onChange={(e) => onChange(e.target.value.slice(0, 8))} placeholder="Pega un emoji" className={`${inputCls} py-1.5 text-center text-lg`} style={inputStyle} />
          </label>
        </div>
      ) : null}
    </div>
  );
}

/** Fotos del producto para elegir con un toque (se agregan al final, en el orden en que se tocan). */
function PhotoPicker({ photos, selected, max, onChange }: { photos: string[]; selected: string[]; max: number; onChange: (v: string[]) => void }) {
  if (!photos.length) return <p className="text-xs" style={{ color: "var(--t-muted)" }}>Elige el producto en «Producto y opciones» para usar sus fotos aquí.</p>;
  const missing = photos.filter((p) => !selected.includes(p));
  return (
    <div className="rounded-2xl border p-3" style={softBox}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold">📸 Fotos del producto · toca para agregar o quitar</p>
        {missing.length ? <button type="button" onClick={() => onChange([...selected, ...missing].slice(0, max))} className="rounded-full border px-2.5 py-1 text-[11px] font-bold" style={softBox}>+ Agregar todas ({missing.length})</button> : null}
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {photos.map((src) => {
          const pos = selected.indexOf(src);
          const on = pos >= 0;
          return (
            <button key={src} type="button" onClick={() => onChange(on ? selected.filter((x) => x !== src) : [...selected, src].slice(0, max))}
              className="relative h-20 w-16 shrink-0 overflow-hidden rounded-xl border-2 transition hover:-translate-y-0.5" style={{ borderColor: on ? "var(--t-accent)" : "var(--t-card-border)" }} title={on ? "Quitar" : "Agregar"}>
              <img src={src} alt="" className={`h-full w-full object-cover ${on ? "" : "opacity-70"}`} loading="lazy" />
              <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full text-[10px] font-black text-white shadow" style={{ background: on ? "var(--t-accent)" : "rgba(0,0,0,.45)" }}>{on ? pos + 1 : "+"}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Lista editable (agregar, quitar, subir, bajar). */
function ListEditor<T>({ items, onChange, make, render, addLabel, max = 12 }: { items: T[]; onChange: (v: T[]) => void; make: () => T; render: (item: T, set: (v: T) => void, i: number) => ReactNode; addLabel: string; max?: number }) {
  const move = (i: number, d: number) => { const n = [...items]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); onChange(n); };
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="rounded-2xl border p-3" style={softBox}>
          <div className="mb-2 flex justify-end gap-1">
            <button type="button" disabled={!i} onClick={() => move(i, -1)} className="rounded-lg p-1 disabled:opacity-30" title="Subir" aria-label="Subir"><ArrowUp size={14} /></button>
            <button type="button" disabled={i === items.length - 1} onClick={() => move(i, 1)} className="rounded-lg p-1 disabled:opacity-30" title="Bajar" aria-label="Bajar"><ArrowDown size={14} /></button>
            <button type="button" onClick={() => onChange(items.filter((_, k) => k !== i))} className="rounded-lg p-1 text-red-500" title="Quitar" aria-label="Quitar"><Trash2 size={14} /></button>
          </div>
          {render(it, (v) => onChange(items.map((x, k) => (k === i ? v : x))), i)}
        </div>
      ))}
      {items.length < max ? <button type="button" onClick={() => onChange([...items, make()])} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold" style={softBox}><Plus size={14} /> {addLabel}</button> : null}
    </div>
  );
}

function ProductPicker({ storeId, exclude, onPick, placeholder }: { storeId: string; exclude: string[]; onPick: (p: ProductHit) => void; placeholder: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ProductHit[]>([]);
  const [codeOnly] = useCodeSearch();
  useEffect(() => {
    const term = q.trim();
    if (term.length < (codeOnly ? 1 : 2)) return;
    const t = window.setTimeout(async () => {
      const like = `%${term.replace(/[%_]/g, "")}%`;
      const base = supabaseBrowser().from("products").select("id,name,image_url,sku,stock").eq("store_id", storeId).eq("active", true);
      // Casilla «Código»: solo el código exacto.
      const query = codeOnly ? applyCodeFilter(base, await codeFilter(storeId, term, true)) : base.or(`name.ilike.${like},sku.ilike.${like}`);
      const { data } = await query.order("name").limit(20);
      setHits(((data ?? []) as ProductHit[]).filter((p) => !exclude.includes(p.id)));
    }, searchDelay(term));
    return () => window.clearTimeout(t);
  }, [q, storeId, exclude, codeOnly]);
  return (
    <div className="relative">
      <div className="flex items-center gap-2 rounded-xl border px-3" style={inputStyle}>
        <Search size={15} style={{ color: "var(--t-muted)" }} />
        <input value={q} onChange={(e) => { setQ(e.target.value); if (e.target.value.trim().length < 2) setHits([]); }} placeholder={placeholder} className="w-full bg-transparent py-2.5 text-sm outline-none" />
        <CodeToggle compact className="h-7" />
        <ProductPhotoButton storeId={storeId} activeOnly compact className="-mr-2 border-0 px-2" pickLabel="Agregar" onPick={async (h) => {
          if (exclude.includes(h.id)) return;
          const { data } = await supabaseBrowser().from("products").select("id,name,image_url,sku,stock").eq("id", h.id).maybeSingle();
          if (data) onPick(data as ProductHit);
        }} />
      </div>
      {hits.length ? (
        <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-2xl border p-1 shadow-xl" style={{ ...softBox, background: "var(--t-bg-base)" }}>
          {hits.map((p) => (
            <button key={p.id} type="button" onClick={() => { onPick(p); setQ(""); setHits([]); }} className="flex w-full items-center gap-3 rounded-xl p-2 text-left text-sm hover:opacity-80">
              {p.image_url ? <img src={p.image_url} alt="" className="h-9 w-9 rounded-lg object-cover" /> : <span className="grid h-9 w-9 place-items-center rounded-lg" style={softBox}>📦</span>}
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.name}</span><span className="text-xs" style={{ color: "var(--t-muted)" }}>{p.sku ? `${p.sku} · ` : ""}{p.stock === null ? "sin control" : `${p.stock} en existencia`}</span></span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function LandingEditor({ store, catalogs, initial, onClose, onSaved, publicUrl }: {
  store: StoreInfo; catalogs: CatalogOption[]; initial: LandingRow | null; onClose: () => void; onSaved: (id: string) => void; publicUrl: (slug: string) => string;
}) {
  const [row, setRow] = useState<LandingRow>(() => initial ?? {
    name: "", slug: "", status: "draft", catalog_id: catalogs.find((c) => c.active)?.id ?? catalogs[0]?.id ?? "", product_ids: [],
    config: applyTemplate(DEFAULT_LANDING, "moda"),
  });
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [names, setNames] = useState<Record<string, ProductHit>>({});
  const [items, setItems] = useState<LandingItem[]>([]);
  const [upsellItem, setUpsellItem] = useState<LandingItem | null>(null);
  const [pay, setPay] = useState({ wompi: false, addi: false });
  const [bold, setBold] = useState<BoldBrief | null>(null);
  const [trust, setTrust] = useState<LandingData["trust"]>(null);
  const [saving, setSaving] = useState(false);
  const [device, setDevice] = useState<Device>("phone");
  const [full, setFull] = useState(false);
  const [mode, setMode] = useState<"edit" | "test">("edit");
  const [importUrl, setImportUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const blocksBox = useRef<HTMLDivElement>(null);
  const toggleAll = (open: boolean) => blocksBox.current?.querySelectorAll<HTMLDetailsElement>("details[data-block]").forEach((d) => { d.open = open; });
  const [pasteHtml, setPasteHtml] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [imported, setImported] = useState<ImportedProduct | null>(null);
  const [newPrice, setNewPrice] = useState("");
  const [mine, setMine] = useState<Array<{ id: string; name: string; emoji: string; config: Partial<LandingConfig> }>>([]);
  const [sample, setSample] = useState(true);
  const [showPreview, setShowPreview] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const cfg = row.config;
  const setCfg = useCallback((patch: Partial<LandingConfig>) => setRow((r) => ({ ...r, config: { ...r.config, ...patch } })), []);
  const catalog = catalogs.find((c) => c.id === row.catalog_id) ?? null;

  // Nombres de los productos ya elegidos (al editar).
  useEffect(() => {
    const ids = [...row.product_ids, cfg.upsell.product_id].filter((id) => id && !names[id]);
    if (!ids.length) return;
    void supabaseBrowser().from("products").select("id,name,image_url,sku,stock").in("id", ids).then(({ data }) => {
      if (data) setNames((n) => ({ ...n, ...Object.fromEntries((data as ProductHit[]).map((p) => [p.id, p])) }));
    });
  }, [row.product_ids, cfg.upsell.product_id, names]);

  useEffect(() => {
    void supabaseBrowser().from("store_payment_methods").select("provider,enabled,show_on_invoice").eq("store_id", store.id).then(({ data }) => {
      const rows = (data ?? []) as Array<{ provider: string; enabled: boolean; show_on_invoice: boolean | null }>;
      setPay({ wompi: rows.some((r) => r.provider === "wompi" && r.enabled && r.show_on_invoice !== false), addi: rows.some((r) => r.provider === "addi" && r.enabled && r.show_on_invoice !== false) });
    });
  }, [store.id]);

  // Cuentas Bold de la tienda (sin llaves) y cuál cobraría según el punto del catálogo de la landing.
  useEffect(() => {
    void supabaseBrowser().rpc("erp_bold_accounts_brief", { p_store: store.id, p_catalog: row.catalog_id || null }).then(({ data, error }) => {
      const r = data as (BoldBrief & { ok: boolean }) | null;
      setBold(error || !r?.ok ? { accounts: [], resolved: null, point: null, missing: Boolean(error && /Could not find the function|schema cache/i.test(error.message)) } : r);
    });
  }, [store.id, row.catalog_id]);

  // Datos de confianza reales (los mismos que verá el cliente; los pedidos entregados se cuentan en la página real).
  useEffect(() => {
    const sb = supabaseBrowser();
    void Promise.all([
      sb.from("billing_settings").select("business_name,nit").eq("store_id", store.id).maybeSingle(),
      sb.from("erp_warehouses").select("name,city,address,kind,active").eq("store_id", store.id),
      sb.from("store_links").select("type,url,active").eq("store_id", store.id),
    ]).then(([bs, wh, ln]) => {
      const b = bs.data as { business_name?: string | null; nit?: string | null } | null;
      setTrust({
        business_name: b?.business_name ?? null, nit: b?.nit ?? null,
        points: ((wh.data ?? []) as Array<{ name: string; city: string | null; address: string | null; kind: string | null; active: boolean }>).filter((w) => w.active && w.kind !== "warehouse" && w.address).slice(0, 4),
        links: ((ln.data ?? []) as Array<{ type: string; url: string; active: boolean }>).filter((l) => l.active && /^https:/.test(l.url)).slice(0, 4),
        orders_done: 0, since: null,
      });
    });
  }, [store.id]);

  // Productos con el precio y las existencias del catálogo (para la vista previa).
  const idsKey = [...row.product_ids, cfg.upsell.enabled ? cfg.upsell.product_id : ""].join(",");
  useEffect(() => {
    const ids = idsKey.split(",").filter(Boolean);
    if (!ids.length || !catalog) { setItems([]); setUpsellItem(null); return; }
    let alive = true;
    void (async () => {
      const sb = supabaseBrowser();
      const [prod, stock] = await Promise.all([
        sb.from("products").select("id,name,image_url,description,product_details,stock,price_retail").in("id", ids),
        sb.rpc("catalog_public_stock", { p_store: store.slug, p_catalog: catalog.slug, p_key: catalog.access_key, p_ids: ids }),
      ]);
      if (!alive) return;
      const prices = new Map(((stock.data ?? []) as Array<{ id: string; price: number | null; stock: number | null }>).map((r) => [String(r.id), r]));
      const toItem = (p: Record<string, unknown>): LandingItem => {
        const d = (p.product_details ?? {}) as Record<string, unknown>;
        const pr = prices.get(String(p.id));
        return {
          id: String(p.id), name: String(p.name), option: String(p.name), image: (p.image_url as string) ?? null,
          gallery: Array.isArray(d.gallery_urls) ? (d.gallery_urls as string[]) : [], description: (d.long_description as string) || (p.description as string) || null,
          highlights: Array.isArray(d.highlights) ? (d.highlights as string[]) : [], specifications: Array.isArray(d.specifications) ? (d.specifications as LandingItem["specifications"]) : [],
          video_url: (d.video_url as string) ?? null,
          price: Number(pr?.price ?? p.price_retail) || 0, stock: pr ? (pr.stock === null ? null : Number(pr.stock)) : (p.stock as number | null),
        };
      };
      const all = ((prod.data ?? []) as Array<Record<string, unknown>>).map(toItem);
      setItems(row.product_ids.map((id) => all.find((x) => x.id === id)).filter((x): x is LandingItem => Boolean(x)));
      setUpsellItem(cfg.upsell.enabled ? all.find((x) => x.id === cfg.upsell.product_id) ?? null : null);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, catalog?.id, store.slug]);

  // Fotos del producto (todas sus opciones y su galería) y las de la landing, para elegirlas en el afiche o en las fotos.
  const productPhotos = useMemo(() => [...new Set([
    ...items.flatMap((i) => [i.image, ...(i.gallery ?? [])]),
    ...cfg.images,
  ].filter((u): u is string => typeof u === "string" && /^https:\/\//.test(u)))], [items, cfg.images]);

  const boldCharger = useMemo(() => {
    const list = bold?.accounts ?? [];
    const picked = list.find((a) => a.id === cfg.payments.bold_account && a.ready);
    return picked ?? list.find((a) => a.id === bold?.resolved) ?? null;
  }, [bold, cfg.payments.bold_account]);

  const previewData: LandingData = useMemo(() => ({
    store: { id: store.id, slug: store.slug, name: store.name, logo_url: store.logo_url, whatsapp: store.whatsapp },
    page: { id: row.id ?? "nuevo", slug: row.slug || "vista-previa", name: row.name || "Tu producto", config: cfg, catalog: catalog?.slug ?? "" },
    items: items.map((i) => ({ ...i, option: cfg.option_names[i.id] || i.name, price: cfg.option_prices[i.id] || cfg.sale_price || i.price })),
    upsell: upsellItem,
    payments: { cod: cfg.payments.cod, online: cfg.payments.online && pay.wompi, addi: cfg.payments.addi && pay.addi, bold: cfg.payments.bold && Boolean(boldCharger), bold_test: boldCharger?.mode === "test" },
    trust,
    social: sample ? { live: 7, sold_week: 23, recent: [{ name: "Ejemplo", city: "Pereira", units: 2, minutes: 4 }, { name: "Ejemplo", city: "Medellín", units: 1, minutes: 18 }] } : { live: 0, sold_week: 0, recent: [] },
  }), [store, row.id, row.slug, row.name, cfg, catalog, items, upsellItem, pay, boldCharger, sample, trust]);

  const post = useCallback((reset = false) => {
    frame.current?.contentWindow?.postMessage({ type: "remhub-landing-preview", data: previewData, reset, mode }, window.location.origin);
  }, [previewData, mode]);
  useEffect(() => { const t = window.setTimeout(() => post(), 150); return () => window.clearTimeout(t); }, [post]);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => { if (e.origin === window.location.origin && (e.data as { type?: string })?.type === "remhub-landing-preview-ready") post(true); };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [post]);

  /** Trae la información del producto de la lista (fotos, video, descripción, características) para seguir editándola aquí. */
  async function importProduct(id: string, quiet: boolean) {
    const { data } = await supabaseBrowser().from("products").select("name,description,image_url,product_details").eq("id", id).maybeSingle();
    if (!data) return;
    const p = data as { name: string; description: string | null; image_url: string | null; product_details: Record<string, unknown> | null };
    const d = p.product_details ?? {};
    const gallery = [p.image_url, ...(Array.isArray(d.gallery_urls) ? (d.gallery_urls as string[]) : [])].filter((u): u is string => typeof u === "string" && /^https:\/\//.test(u));
    const highlights = Array.isArray(d.highlights) ? (d.highlights as string[]).filter(Boolean) : [];
    const specs = Array.isArray(d.specifications) ? (d.specifications as Array<{ name: string; value: string }>) : [];
    const long = typeof d.long_description === "string" ? d.long_description.trim() : "";
    const apply = () => setRow((r) => ({
      ...r,
      name: r.name || p.name,
      config: {
        ...r.config,
        images: [...new Set(gallery)].slice(0, 20),
        video_url: typeof d.video_url === "string" && /^https:\/\//.test(d.video_url) ? d.video_url : r.config.video_url,
        subheadline: r.config.subheadline || richToPlain(p.description).slice(0, 300),
        benefits: highlights.length ? highlights.slice(0, 8).map((h) => ({ icon: "✨", title: h.slice(0, 60), text: "" })) : r.config.benefits,
        stories: long ? [{ title: "¿Por qué te va a encantar?", text: richToPlain(long).slice(0, 1500), image: gallery[1] ?? "" }] : r.config.stories,
        compare_rows: r.config.compare_rows.length ? r.config.compare_rows : [],
        faqs: specs.length ? [{ q: "¿Qué características tiene?", a: specs.map((x) => `• ${x.name}: ${x.value}`).join("\n") }, ...r.config.faqs] : r.config.faqs,
        // Lo traído ya va en fotos, beneficios e historia: se oculta el bloque de detalles para no repetir.
        sections: r.config.sections.map((x) => (x.key === "details" ? { ...x, on: false } : x)),
      },
    }));
    if (quiet) { apply(); return; }
    const ok = await Swal.fire({ icon: "question", title: "¿Traer la información del producto?", text: "Se copian las fotos, el video, la descripción, las características y las especificaciones. Reemplaza las fotos, beneficios e historia de la landing; después puedes cambiar todo.", showCancelButton: true, confirmButtonText: "Sí, traer", cancelButtonText: "Cancelar", ...swalTheme });
    if (ok.isConfirmed) apply();
  }

  // Al abrir o escribir en una sección, la vista previa baja sola a esa parte.
  const lastFocus = useRef("");
  useEffect(() => {
    const box = blocksBox.current;
    if (!box) return;
    const tell = (ev: Event, force = false) => {
      const d = (ev.target instanceof Element ? ev.target.closest<HTMLDetailsElement>("details[data-key]") : null);
      const k = d?.dataset.key;
      if (!k || (!force && k === lastFocus.current)) return;
      if (ev.type === "toggle" && !d.open) return;
      lastFocus.current = k;
      frame.current?.contentWindow?.postMessage({ type: "remhub-landing-focus", target: k }, window.location.origin);
    };
    const onToggle = (ev: Event) => tell(ev, true);
    const onFocus = (ev: Event) => tell(ev);
    box.addEventListener("toggle", onToggle, true);
    box.addEventListener("focusin", onFocus, true);
    box.addEventListener("input", onFocus, true);
    return () => {
      box.removeEventListener("toggle", onToggle, true);
      box.removeEventListener("focusin", onFocus, true);
      box.removeEventListener("input", onFocus, true);
    };
  }, []);

  // Modo editar: la vista previa dice qué parte se tocó y aquí se abre su sección.
  const sendCmd = (cmd: string) => frame.current?.contentWindow?.postMessage({ type: "remhub-landing-cmd", cmd }, window.location.origin);
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: "remhub-landing-mode", mode }, window.location.origin);
  }, [mode]);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const m = e.data as { type?: string; target?: string; field?: string; value?: string } | null;
      // Texto editado directo en la vista previa: se guarda en su lugar de la configuración.
      if (m?.type === "remhub-landing-set" && typeof m.field === "string" && typeof m.value === "string" && INLINE_FIELD.test(m.field)) {
        const path = m.field.split(".");
        const value = m.value.slice(0, 1500);
        setRow((r) => ({ ...r, config: setPath(r.config, path, value) }));
        return;
      }
      if (m?.type !== "remhub-landing-edit" || !m.target) return;
      setFull(false);
      setShowPreview(false);
      window.setTimeout(() => {
        const el = blocksBox.current?.querySelector<HTMLDetailsElement>(`details[data-key="${m.target}"]`);
        if (!el) return;
        el.open = true;
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        el.classList.remove("lp-flash");
        void el.offsetWidth;
        el.classList.add("lp-flash");
      }, 60);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // Plantillas propias de la tienda.
  const loadMine = useCallback(async () => {
    const { data } = await supabaseBrowser().rpc("erp_landing_templates_list", { p_store: store.id });
    const r = data as { ok?: boolean; items?: typeof mine } | null;
    if (r?.ok) setMine(r.items ?? []);
  }, [store.id]);
  useEffect(() => { void loadMine(); }, [loadMine]);

  function applyMine(t: (typeof mine)[number]) {
    setRow((r) => ({
      ...r,
      config: normalizeLanding({
        ...t.config,
        images: r.config.images, option_names: r.config.option_names, compare_at_price: r.config.compare_at_price, promo_ends_at: r.config.promo_ends_at,
        sale_price: r.config.sale_price, option_prices: r.config.option_prices,
        upsell: r.config.upsell, meta_pixel_id: r.config.meta_pixel_id, tiktok_pixel_id: r.config.tiktok_pixel_id,
        poster_images: t.config.poster_images?.length ? t.config.poster_images : r.config.poster_images,
        template: `mine:${t.id}`,
      }),
    }));
  }

  async function saveMine() {
    const res = await Swal.fire({ title: "Guardar como plantilla", input: "text", inputLabel: "Nombre de la plantilla", inputValue: row.name ? `Estilo ${row.name}` : "", showCancelButton: true, confirmButtonText: "Guardar", cancelButtonText: "Cancelar", ...swalTheme, inputValidator: (v) => (v.trim() ? null : "Escribe un nombre") });
    if (!res.isConfirmed) return;
    const { data, error } = await supabaseBrowser().rpc("erp_landing_template_save", { p_store: store.id, p_name: String(res.value), p_emoji: "⭐", p_config: { ...normalizeLanding(cfg), sale_price: null, option_prices: {} } });
    if (error || !(data as { ok?: boolean })?.ok) { void Swal.fire({ icon: "error", title: "No se pudo", text: error?.message ?? (data as { message?: string })?.message, ...swalTheme }); return; }
    void Swal.fire({ icon: "success", title: "Plantilla guardada", text: "La encuentras en «Plantilla» al crear otra landing.", timer: 1800, showConfirmButton: false, ...swalTheme });
    void loadMine();
  }

  async function removeMine(id: string) {
    await supabaseBrowser().rpc("erp_landing_template_delete", { p_store: store.id, p_id: id });
    void loadMine();
  }

  /** Crear desde el enlace de otra tienda: trae título, descripción, fotos y características. */
  async function importLink(fromHtml = false) {
    if (!fromHtml && !importUrl.trim()) return;
    if (fromHtml && pasteHtml.trim().length < 200) {
      void Swal.fire({ icon: "info", title: "Pega el código completo", text: "En la página del producto presiona Ctrl+U, luego Ctrl+A y Ctrl+C, y pégalo aquí.", ...swalTheme });
      return;
    }
    setImporting(true);
    try {
      // Con el código pegado, la dirección sale del propio código si no se escribió el enlace.
      const canonical = /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)/i.exec(pasteHtml)?.[1] ?? "";
      const pageUrl = importUrl.trim() || (canonical.startsWith("//") ? `https:${canonical}` : canonical) || "https://tienda.com/";
      const { product } = await fiscalApi<{ product: ImportedProduct }>("/api/landing/import", { store_id: store.id, url: pageUrl, ...(fromHtml ? { html: pasteHtml } : {}) });
      if (fromHtml) { setPasteHtml(""); setShowPaste(false); }
      setImported(product);
      const text = product.description.trim();
      const firstLine = text.split(/\n|(?<=\.)\s/)[0]?.slice(0, 300) ?? "";
      setRow((r) => ({
        ...r,
        name: r.name || product.title.slice(0, 80),
        slug: slugTouched || r.slug ? r.slug : catalogSlug(product.title).slice(0, 60),
        config: {
          ...r.config,
          images: product.images.length ? product.images : r.config.images,
          video_url: product.video && /^https:/.test(product.video) ? product.video : r.config.video_url,
          subheadline: firstLine || r.config.subheadline,
          benefits: product.bullets.length ? product.bullets.slice(0, 8).map((b) => ({ icon: "✨", title: b.slice(0, 60), text: b.length > 60 ? b.slice(60, 260) : "" })) : r.config.benefits,
          stories: text.length > firstLine.length + 20 ? [{ title: "¿Por qué te va a encantar?", text: text.slice(0, 1500), image: product.images[1] ?? "" }] : r.config.stories,
        },
      }));
    } catch (e) {
      void Swal.fire({ icon: "error", title: "No se pudo leer el enlace", text: errorText(e), ...swalTheme });
      if (!fromHtml) setShowPaste(true);
    } finally {
      setImporting(false);
    }
  }

  /** Crea el producto en RemHub con lo traído del enlace (las existencias y el costo entran luego por un ingreso o traslado). */
  async function createFromImport() {
    if (!imported) return;
    const price = Number(newPrice.replace(/\D/g, "")) || 0;
    const sb = supabaseBrowser();
    const details = { ...EMPTY_PRODUCT_DETAILS, long_description: imported.description.slice(0, 3000), gallery_urls: imported.images.slice(1, 12), highlights: imported.bullets.slice(0, 8), video_url: imported.video && /^https:/.test(imported.video) ? imported.video : "" };
    const base = { store_id: store.id, name: (row.name || imported.title).trim().toUpperCase().slice(0, 120), description: imported.description.slice(0, 500), cost_price: 0, stock: 0, active: true, image_url: imported.images[0] ?? null, product_details: details, min_wholesale: 1 };
    const prices = price ? { price_1: price, price_2: price, price_3: price, price_4: price, price_5: price, price_retail: price, price_wholesale: price } : {};
    let { data, error } = await sb.from("products").insert({ ...base, ...prices }).select("id,name,image_url,sku,stock").single();
    if (error && price && /permission|price/i.test(error.message)) ({ data, error } = await sb.from("products").insert(base).select("id,name,image_url,sku,stock").single());
    if (error || !data) { void Swal.fire({ icon: "error", title: "No se pudo crear el producto", text: errorText(error), ...swalTheme }); return; }
    addOption(data as ProductHit);
    setImported(null);
    void Swal.fire({ icon: "success", title: "Producto creado", html: "Ya está en tu lista de productos y en esta landing.<br/><b>Falta:</b> darle precio si no lo pusiste y entrarle existencias con un <b>ingreso</b> (o un traslado al punto de ventas online).", ...swalTheme });
  }

  async function resetCounters() {
    const ok = await Swal.fire({ icon: "question", title: "¿Reiniciar contadores?", text: "Lo que se ve en la página (personas viendo, vendidos y pedidos recientes) vuelve a contar desde cero. Tus estadísticas, pedidos y ganancia no se borran.", showCancelButton: true, confirmButtonText: "Sí, reiniciar", cancelButtonText: "Cancelar", ...swalTheme });
    if (!ok.isConfirmed || !row.id) return;
    const { data, error } = await supabaseBrowser().rpc("erp_landing_reset_counters", { p_store: store.id, p_id: row.id });
    if (error || !(data as { ok?: boolean })?.ok) { void Swal.fire({ icon: "error", title: "No se pudo", text: error?.message?.includes("erp_landing_reset_counters") ? "Falta ejecutar la migración 20261253_landing_contadores.sql." : error?.message, ...swalTheme }); return; }
    void Swal.fire({ icon: "success", title: "Contadores en cero", timer: 1400, showConfirmButton: false, ...swalTheme });
  }

  function addOption(p: ProductHit) {
    setNames((n) => ({ ...n, [p.id]: p }));
    setRow((r) => {
      const ids = [...r.product_ids, p.id];
      const name = r.name || p.name;
      return { ...r, product_ids: ids, name, slug: slugTouched ? r.slug : catalogSlug(name).slice(0, 60) };
    });
    // Primer producto: se trae su información para empezar (fotos, video, textos).
    if (!row.product_ids.length && !cfg.images.length && !cfg.stories.length) void importProduct(p.id, true);
  }

  async function save(status: LandingRow["status"]) {
    const clean = normalizeLanding(cfg);
    const payload = { ...row, status, config: clean, slug: row.slug.trim().toLowerCase() };
    if (!LANDING_SLUG.test(payload.slug)) { void Swal.fire({ icon: "warning", title: "Revisa el enlace", text: "Solo letras minúsculas, números y guiones (mínimo 2).", ...swalTheme }); return; }
    if (status === "published" && clean.compare_at_price && items[0] && clean.compare_at_price <= (clean.option_prices[items[0].id] || clean.sale_price || items[0].price)) {
      void Swal.fire({ icon: "warning", title: "El precio «antes» debe ser mayor", text: "Si no tuviste un precio anterior real, déjalo vacío.", ...swalTheme });
      return;
    }
    setSaving(true);
    try {
      const { data, error } = await supabaseBrowser().rpc("erp_landing_save", { p_store: store.id, p_id: row.id ?? null, p: payload });
      if (error) throw new Error(/Could not find the function|schema cache/i.test(error.message) ? "Falta ejecutar la migración 20261252_landing_pages.sql en Supabase." : error.message);
      const r = data as { ok: boolean; id?: string; message?: string };
      if (!r.ok || !r.id) throw new Error(r.message ?? "No se pudo guardar.");
      setRow((x) => ({ ...x, id: r.id, status }));
      onSaved(r.id);
      const url = publicUrl(payload.slug);
      void Swal.fire({
        icon: "success", title: status === "published" ? "¡Landing publicada! 🚀" : "Guardada",
        html: status === "published" ? `Ya puedes usarla en tus anuncios:<br/><a href="${url}" target="_blank" rel="noopener" style="word-break:break-all;font-weight:700">${url}</a>` : "Quedó como borrador (nadie la ve todavía).",
        ...swalTheme,
      });
    } catch (e) {
      void Swal.fire({ icon: "error", title: "No se pudo guardar", text: errorText(e), ...swalTheme });
    } finally {
      setSaving(false);
    }
  }

  const missingPay = (cfg.payments.online && !pay.wompi) || (cfg.payments.addi && !pay.addi) || (cfg.payments.bold && !boldCharger);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onClose} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold" style={softBox}><ArrowLeft size={15} /> Volver</button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-black">{row.id ? `Editar · ${row.name}` : "Nueva landing"}</h2>
        {row.status === "published" ? <Pill tone="good">● Publicada</Pill> : <Pill>Borrador</Pill>}
        <button type="button" onClick={() => setShowPreview((v) => !v)} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold lg:hidden" style={softBox}><Eye size={15} /> {showPreview ? "Editar" : "Ver cómo se ve"}</button>
        <button type="button" disabled={saving} onClick={() => void save(row.status === "published" ? "published" : "draft")} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold" style={softBox}><Save size={15} /> Guardar</button>
        {row.status !== "published" ? <button type="button" disabled={saving} onClick={() => void save("published")} className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold text-white" style={{ background: "var(--t-cta)" }}><Rocket size={15} /> Publicar</button> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div ref={blocksBox} className={`space-y-3 ${showPreview ? "hidden lg:block" : ""}`}>
          <style>{BLOCK_CSS}</style>
          <div className="flex items-center justify-between gap-2 px-1">
            <p className="text-xs font-semibold" style={{ color: "var(--t-muted)" }}>Toca cada sección para abrirla o cerrarla</p>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => toggleAll(true)} className="rounded-full border px-3 py-1 text-xs font-bold" style={softBox}>Abrir todo</button>
              <button type="button" onClick={() => toggleAll(false)} className="rounded-full border px-3 py-1 text-xs font-bold" style={softBox}>Cerrar todo</button>
            </div>
          </div>
          <Block id="link" title="Crear desde un enlace" emoji="🔗" hint="Pega el enlace de AliExpress, Amazon, Shopify, Mercado Libre u otra tienda: traemos título, fotos, descripción y características" open={!row.id}>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input value={importUrl} onChange={(e) => setImportUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void importLink(false); }} placeholder="https://es.aliexpress.com/item/…" className={inputCls} style={inputStyle} inputMode="url" />
              <button type="button" disabled={importing || !importUrl.trim()} onClick={() => void importLink(false)} className="shrink-0 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50" style={{ background: "var(--t-cta)" }}>{importing ? "Leyendo…" : "Traer información"}</button>
            </div>
            <button type="button" onClick={() => setShowPaste((v) => !v)} className="text-left text-xs font-semibold underline" style={{ color: "var(--t-muted)" }}>¿No funcionó? Pegar el código de la página</button>
            {showPaste ? (
              <div className="space-y-2 rounded-2xl border p-3" style={softBox}>
                <p className="text-xs font-bold">Plan B, siempre funciona (algunas tiendas como AliExpress o Amazon no dejan leer sus páginas desde un servidor):</p>
                <ol className="list-decimal space-y-0.5 pl-5 text-xs" style={{ color: "var(--t-muted)" }}>
                  <li>Abre la página del producto en tu computador (Chrome o Edge).</li>
                  <li>Presiona <b>Ctrl + U</b>: se abre una pestaña con el código de la página.</li>
                  <li>En esa pestaña presiona <b>Ctrl + A</b> y luego <b>Ctrl + C</b>.</li>
                  <li>Vuelve aquí, pega con <b>Ctrl + V</b> y toca «Traer desde el código».</li>
                </ol>
                <textarea value={pasteHtml} onChange={(e) => setPasteHtml(e.target.value)} rows={4} placeholder="<!DOCTYPE html>…" className={`${inputCls} font-mono text-[11px]`} style={inputStyle} />
                <button type="button" disabled={importing || pasteHtml.trim().length < 200} onClick={() => void importLink(true)} className="rounded-xl px-4 py-2 text-sm font-bold text-white disabled:opacity-50" style={{ background: "var(--t-cta)" }}>{importing ? "Leyendo…" : "Traer desde el código"}</button>
              </div>
            ) : null}
            {imported ? (
              <div className="rounded-2xl border p-3 text-sm" style={softBox}>
                <p className="font-bold">✅ Traído de {imported.source}: {imported.images.length} fotos{imported.bullets.length ? `, ${imported.bullets.length} características` : ""}{imported.video ? ", video" : ""}.</p>
                {imported.price ? <p className="text-xs" style={{ color: "var(--t-muted)" }}>Precio en esa página: {imported.currency ?? ""} {imported.price.toLocaleString("es-CO")} (solo referencia; tu precio sale de tu catálogo).</p> : null}
                {imported.options.length ? <p className="text-xs" style={{ color: "var(--t-muted)" }}>Opciones que tiene allá: {imported.options.slice(0, 8).join(", ")}{imported.options.length > 8 ? "…" : ""}</p> : null}
                {!row.product_ids.length ? (
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input inputMode="numeric" value={newPrice ? Number(newPrice.replace(/\D/g, "")).toLocaleString("es-CO") : ""} onChange={(e) => setNewPrice(e.target.value)} placeholder="Tu precio de venta (opcional)" className={inputCls} style={inputStyle} />
                    <button type="button" onClick={() => void createFromImport()} className="shrink-0 rounded-xl border px-3 py-2 text-sm font-bold" style={softBox}>➕ Crear el producto en RemHub con estos datos</button>
                  </div>
                ) : null}
                <p className="mt-2 text-[11px]" style={{ color: "var(--t-muted)" }}>Usa solo fotos y textos que tengas derecho a usar (las de tu proveedor normalmente sí). Revisa y ajusta los textos antes de publicar.</p>
              </div>
            ) : null}
          </Block>

          <Block id="template" title="Plantilla" emoji="🎨" hint="Empieza con textos, beneficios y preguntas pensados para tu tipo de producto" open={!row.id}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {LANDING_TEMPLATES.map((t) => (
                <button key={t.key} type="button" onClick={() => setRow((r) => ({ ...r, config: applyTemplate(r.config, t.key) }))}
                  className="rounded-2xl border-2 p-3 text-left transition hover:-translate-y-0.5" style={{ ...softBox, borderColor: cfg.template === t.key ? "var(--t-accent)" : "var(--t-card-border)" }}>
                  <span className="text-2xl">{t.emoji}</span>
                  <span className="mt-1 block text-sm font-bold">{t.name}</span>
                  <span className="block text-[11px] leading-4" style={{ color: "var(--t-muted)" }}>{t.hint}</span>
                  <span className="mt-2 block h-1.5 w-10 rounded-full" style={{ background: t.config.accent }} />
                </button>
              ))}
            </div>
            {mine.length ? (
              <>
                <p className="pt-1 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>Mis plantillas</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {mine.map((t) => (
                    <div key={t.id} className="relative rounded-2xl border-2 p-3" style={{ ...softBox, borderColor: cfg.template === `mine:${t.id}` ? "var(--t-accent)" : "var(--t-card-border)" }}>
                      <button type="button" onClick={() => applyMine(t)} className="block w-full text-left">
                        <span className="text-2xl">{t.emoji}</span>
                        <span className="mt-1 block truncate text-sm font-bold">{t.name}</span>
                        <span className="mt-2 block h-1.5 w-10 rounded-full" style={{ background: t.config.accent ?? "var(--t-accent)" }} />
                      </button>
                      <button type="button" onClick={() => void removeMine(t.id)} className="absolute right-2 top-2 text-xs text-red-500" title="Borrar plantilla">✕</button>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs" style={{ color: "var(--t-muted)" }}>Cambiar de plantilla reemplaza los textos, pero conserva tus fotos, opciones, precio anterior, adicional y píxeles.</p>
              <button type="button" onClick={() => void saveMine()} className="rounded-xl border px-3 py-1.5 text-xs font-bold" style={softBox}>⭐ Guardar esta como plantilla</button>
            </div>

          </Block>

          <Block id="product" title="Producto y opciones" emoji="🛍️" hint="El catálogo pone el precio y las existencias reales" open>
            <Field label="Catálogo (precio y existencias)">
              <select value={row.catalog_id} onChange={(e) => setRow((r) => ({ ...r, catalog_id: e.target.value }))} className={inputCls} style={inputStyle}>
                {catalogs.map((c) => <option key={c.id} value={c.id}>{c.name}{c.active ? "" : " (inactivo)"}</option>)}
              </select>
            </Field>
            <p className="rounded-xl p-2 text-xs" style={{ ...softBox, color: "var(--t-muted)" }}>
              📦 {catalog?.point_id ? <>El inventario sale del punto <b style={{ color: "var(--t-text)" }}>{catalog.point_name ?? "del catálogo"}</b>.</> : <>Este catálogo usa el inventario general de la tienda.</>}
              {" "}Para manejar la pauta <b style={{ color: "var(--t-text)" }}>por aparte</b>, crea un punto «Ventas online», pásale mercancía con un traslado y crea un catálogo con ese punto: la landing vende y descuenta solo de ahí.
            </p>
            <ProductPicker storeId={store.id} exclude={row.product_ids} onPick={addOption} placeholder={row.product_ids.length ? "Agregar otra opción (color, talla…)" : "Busca el producto por nombre o código"} />
            {row.product_ids.length ? (
              <>
                <button type="button" onClick={() => void importProduct(row.product_ids[0], false)} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold" style={softBox}>📥 Traer fotos, video y textos del producto</button>
                <Field label="¿Cómo se llaman las opciones?" hint="Ej. Color, Talla, Modelo. Para dos selectores (estilo y color) escribe «Estilo / Color» y nombra cada opción «Manga larga / Negro»">
                  <input value={cfg.option_label} onChange={(e) => setCfg({ option_label: e.target.value })} className={inputCls} style={inputStyle} />
                </Field>
                <div className="space-y-2">
                  {row.product_ids.map((id, i) => {
                    const p = names[id];
                    const it = items.find((x) => x.id === id);
                    return (
                      <div key={id} className="flex items-center gap-2 rounded-2xl border p-2" style={softBox}>
                        {p?.image_url ? <img src={p.image_url} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <span className="grid h-10 w-10 place-items-center rounded-lg">📦</span>}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs" style={{ color: "var(--t-muted)" }}>{p?.name ?? "…"}{it ? ` · $${Math.round(it.price).toLocaleString("es-CO")} · ${it.stock === null ? "sin control" : `${it.stock} disp.`}` : ""}</p>
                          <input value={cfg.option_names[id] ?? ""} onChange={(e) => setCfg({ option_names: { ...cfg.option_names, [id]: e.target.value } })} placeholder={`Nombre corto (ej. Negro)`} className="w-full bg-transparent text-sm font-semibold outline-none" />
                        </div>
                        {row.product_ids.length > 1 ? (
                          <input inputMode="numeric" title="Precio solo de esta opción (vacío = el precio de la landing)" value={cfg.option_prices[id] ? cfg.option_prices[id].toLocaleString("es-CO") : ""}
                            onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "")); const next = { ...cfg.option_prices }; if (n > 0) next[id] = n; else delete next[id]; setCfg({ option_prices: next }); }}
                            placeholder="$ precio" className="w-24 rounded-lg border bg-transparent px-2 py-1.5 text-right text-xs font-bold outline-none" style={{ borderColor: "var(--t-card-border)" }} />
                        ) : null}
                        <button type="button" disabled={!i} onClick={() => setRow((r) => { const n = [...r.product_ids]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return { ...r, product_ids: n }; })} className="p-1 disabled:opacity-30"><ArrowUp size={14} /></button>
                        <button type="button" onClick={() => setRow((r) => ({ ...r, product_ids: r.product_ids.filter((x) => x !== id) }))} className="p-1 text-red-500"><Trash2 size={14} /></button>
                      </div>
                    );
                  })}
                </div>
                {optionDims(row.product_ids.map((id) => cfg.option_names[id] || names[id]?.name || ""), cfg.option_label) ? <p className="rounded-xl bg-emerald-500/15 p-2 text-xs font-semibold">✅ Opciones dobles activas: el cliente elige {cfg.option_label} en dos selectores por cada unidad.</p> : null}
                {items.length && items.every((i) => !i.price) ? <p className="rounded-xl bg-amber-500/15 p-2 text-xs font-semibold">⚠️ Este catálogo no le da precio a estos productos. Elige otro catálogo o ponles precio.</p> : null}
              </>
            ) : null}
          </Block>

          <Block id="design" title="Diseño: orden de las secciones, letra y barras" emoji="🧩" hint="Sube, baja u oculta cada parte. Personaliza todo">
            <div className="space-y-1.5">
              {cfg.sections.map((sec, i) => (
                <div key={sec.key} className="flex items-center gap-2 rounded-xl border px-3 py-2" style={{ ...softBox, opacity: sec.on ? 1 : 0.55 }}>
                  <span className="w-5 text-xs font-black" style={{ color: "var(--t-muted)" }}>{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{SECTION_NAMES[sec.key]}</span>
                  <button type="button" disabled={!i} onClick={() => { const n = [...cfg.sections]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setCfg({ sections: n }); }} className="p-1 disabled:opacity-30" title="Subir" aria-label="Subir"><ArrowUp size={14} /></button>
                  <button type="button" disabled={i === cfg.sections.length - 1} onClick={() => { const n = [...cfg.sections]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setCfg({ sections: n }); }} className="p-1 disabled:opacity-30" title="Bajar" aria-label="Bajar"><ArrowDown size={14} /></button>
                  <Switch checked={sec.on} onChange={(on) => setCfg({ sections: cfg.sections.map((x, k) => (k === i ? { ...x, on } : x)) })} label={SECTION_NAMES[sec.key]} />
                </div>
              ))}
            </div>
            <Field label="Animaciones de la página" hint="Contadores que giran, íconos que flotan, fuego, barra de existencias, secciones que aparecen al bajar y confeti al pedir">
              <div className="grid grid-cols-3 gap-2">
                {([["show", "🎆 Espectáculo"], ["soft", "✨ Suaves"], ["off", "⏸️ Sin animación"]] as const).map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setCfg({ effects: k })} className="rounded-xl border-2 px-2 py-2 text-xs font-bold" style={{ ...softBox, borderColor: cfg.effects === k ? "var(--t-accent)" : "var(--t-card-border)" }}>{l}</button>
                ))}
              </div>
            </Field>
            <Field label="Tipo de letra">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(Object.keys(LANDING_FONTS) as LandingFont[]).map((k) => (
                  <button key={k} type="button" onClick={() => setCfg({ font: k })} className="rounded-xl border-2 px-3 py-2 text-sm font-bold" style={{ ...softBox, borderColor: cfg.font === k ? "var(--t-accent)" : "var(--t-card-border)", fontFamily: k === "elegante" ? "Georgia, serif" : k === "fuerte" ? "Impact, 'Arial Black', sans-serif" : k === "amable" ? "'Trebuchet MS', sans-serif" : undefined }}>{LANDING_FONTS[k]}</button>
                ))}
              </div>
            </Field>
            <Field label="Arriba de la landing" hint="Debajo de la barra de la promo">
              <div className="grid grid-cols-3 gap-2">
                {([["logo", "🖼️ Logo"], ["name", "🔤 Solo el nombre"], ["none", "🚫 Nada"]] as const).map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setCfg({ header: k })} className="rounded-xl border-2 px-2 py-2 text-xs font-bold" style={{ ...softBox, borderColor: cfg.header === k ? "var(--t-accent)" : "var(--t-card-border)" }}>{l}</button>
                ))}
              </div>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Texto de la barra de arriba" hint="Vacío = envío y «paga al recibir». Con fecha de promo sale la cuenta regresiva"><input value={cfg.topbar_text} onChange={(e) => setCfg({ topbar_text: e.target.value })} className={inputCls} style={inputStyle} /></Field>
              <Field label="Botón de la barra fija (abajo)"><input value={cfg.sticky_text} onChange={(e) => setCfg({ sticky_text: e.target.value })} className={inputCls} style={inputStyle} /></Field>
            </div>
          </Block>

          <Block id="poster" title="Afiche (imágenes largas)" emoji="🖼️" hint="Como las landings tipo combo: diseña en Canva y súbelas en orden">
            <Field label="Título antes de las imágenes (opcional)"><input value={cfg.poster_title} onChange={(e) => setCfg({ poster_title: e.target.value })} className={inputCls} style={inputStyle} /></Field>
            <PhotoPicker photos={productPhotos} selected={cfg.poster_images} max={30} onChange={(poster_images) => setCfg({ poster_images })} />
            <ListEditor items={cfg.poster_images} max={30} onChange={(poster_images) => setCfg({ poster_images })} make={() => ""} addLabel="Agregar imagen" render={(src, set) => <ImageInput value={src} onChange={set} label="Imagen" />} />
            <Field label="Botón de compra cada" hint="0 = solo al final"><Num value={cfg.poster_cta_every} max={10} suffix="imágenes" onChange={(poster_cta_every) => setCfg({ poster_cta_every })} /></Field>
            <p className="text-xs" style={{ color: "var(--t-muted)" }}>Consejo: imágenes de 1080 px de ancho, livianas (menos de 400 KB). Al subirlas aquí se optimizan solas.</p>
          </Block>

          <Block id="texts" title="Nombre, enlace y textos" emoji="✍️" hint="Lo primero que ve el cliente">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nombre del producto en la landing"><input value={row.name} onChange={(e) => setRow((r) => ({ ...r, name: e.target.value, slug: slugTouched ? r.slug : catalogSlug(e.target.value).slice(0, 60) }))} className={inputCls} style={inputStyle} /></Field>
              <Field label="Enlace" hint={publicUrl(row.slug || "…")}><input value={row.slug} onChange={(e) => { setSlugTouched(true); setRow((r) => ({ ...r, slug: catalogSlug(e.target.value).slice(0, 60) })); }} className={inputCls} style={inputStyle} /></Field>
            </div>
            <Field label="Titular" hint="{producto} se reemplaza por el nombre"><input value={cfg.headline} onChange={(e) => setCfg({ headline: e.target.value })} className={inputCls} style={inputStyle} /></Field>
            <Field label="Subtítulo"><textarea value={cfg.subheadline} onChange={(e) => setCfg({ subheadline: e.target.value })} rows={2} className={inputCls} style={inputStyle} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Etiqueta (arriba del titular)"><input value={cfg.badge} onChange={(e) => setCfg({ badge: e.target.value })} className={inputCls} style={inputStyle} /></Field>
              <Field label="Texto del botón"><input value={cfg.cta_text} onChange={(e) => setCfg({ cta_text: e.target.value })} className={inputCls} style={inputStyle} /></Field>
            </div>
            <Field label="Color principal">
              <div className="flex flex-wrap items-center gap-2">
                {ACCENTS.map((c) => <button key={c} type="button" onClick={() => setCfg({ accent: c })} className="h-8 w-8 rounded-full border-2" style={{ background: c, borderColor: cfg.accent === c ? "var(--t-text)" : "transparent" }} aria-label={c} />)}
                <input type="color" value={cfg.accent} onChange={(e) => setCfg({ accent: e.target.value })} className="h-8 w-10 cursor-pointer rounded" aria-label="Otro color" />
              </div>
            </Field>
          </Block>

          <Block id="price" title="Precio, promo y cuenta regresiva" emoji="💲" hint="Tu precio de venta en esta landing, el «antes» y hasta cuándo va la promo">
            <Field label="Precio de venta en esta landing" hint={items[0] ? `En el catálogo vale $${Math.round(items[0].price).toLocaleString("es-CO")}. Vacío = ese precio. Puedes ponerlo más alto o más bajo; el precio de tu tienda no cambia. Los paquetes y descuentos se aplican sobre este.` : "Vacío = el precio del catálogo."}>
              <input inputMode="numeric" value={cfg.sale_price ? cfg.sale_price.toLocaleString("es-CO") : ""} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "")); setCfg({ sale_price: n > 0 ? n : null }); }} placeholder={items[0] ? `$ ${Math.round(items[0].price).toLocaleString("es-CO")}` : "$ precio"} className={`${inputCls} text-lg font-black`} style={inputStyle} />
            </Field>
            {row.product_ids.length > 1 ? <p className="text-[11px]" style={{ color: "var(--t-muted)" }}>Si una opción vale distinto, ponle su precio en «Producto y opciones» (casilla «$ precio» de cada una).</p> : null}
            <Field label="Precio «antes» (opcional)" hint="Solo si de verdad lo vendías a ese precio. Si no, déjalo vacío y no sale «Antes».">
              <input inputMode="numeric" value={cfg.compare_at_price ?? ""} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "")); setCfg({ compare_at_price: n > 0 ? n : null }); }} placeholder="Ej. 199800" className={inputCls} style={inputStyle} />
            </Field>
            <Field label="Texto de la promo"><input value={cfg.promo_text} onChange={(e) => setCfg({ promo_text: e.target.value })} className={inputCls} style={inputStyle} /></Field>
            <Field label="La promo termina (hora Colombia)" hint="Cuando llegue la fecha, la cuenta regresiva desaparece sola. Nunca se reinicia para engañar.">
              <DateField withTime value={bogotaLocal(cfg.promo_ends_at)} onChange={(v) => setCfg({ promo_ends_at: fromBogota(v) })} />
            </Field>
          </Block>

          <Block id="bundles" title="Paquetes: lleva más y ahorra" emoji="📦" hint="El paquete 2x sube mucho el valor de cada venta">
            <ListEditor items={cfg.bundles} max={4} onChange={(bundles) => setCfg({ bundles })} addLabel="Agregar paquete"
              make={() => ({ qty: (cfg.bundles.at(-1)?.qty ?? 0) + 1, pct: 10, label: `Lleva ${(cfg.bundles.at(-1)?.qty ?? 0) + 1}`, highlight: false })}
              render={(b, set) => (
                <div className="grid gap-2 sm:grid-cols-[90px_110px_1fr_auto] sm:items-end">
                  <Field label="Unidades"><Num value={b.qty} min={1} max={10} onChange={(qty) => set({ ...b, qty })} /></Field>
                  <Field label="Descuento"><Num value={b.pct} max={90} suffix="%" onChange={(pct) => set({ ...b, pct })} /></Field>
                  <Field label="Texto"><input value={b.label} onChange={(e) => set({ ...b, label: e.target.value })} className={inputCls} style={inputStyle} /></Field>
                  <label className="flex items-center gap-2 pb-2 text-xs font-semibold"><input type="checkbox" checked={b.highlight} onChange={(e) => set({ ...b, highlight: e.target.checked })} /> Destacar</label>
                </div>
              )} />
          </Block>

          <Block id="payments" title="Formas de pago" emoji="💳" hint="Contraentrega, paga ya con Bold, Wompi y cuotas con Addi">
            <Toggle label="💵 Contraentrega (paga al recibir)" hint="La que más vende en Colombia" checked={cfg.payments.cod} onChange={(v) => setCfg({ payments: { ...cfg.payments, cod: v } })} />
            <BoldBlock cfg={cfg} bold={bold} charger={boldCharger} onChange={(p) => setCfg({ payments: { ...cfg.payments, ...p } })} />
            <Toggle label="💳 Pagar en línea (Wompi)" hint={pay.wompi ? "Tarjeta, PSE, Nequi, Bancolombia" : "Primero actívalo en Mi tienda → Facturación → Métodos de pago"} checked={cfg.payments.online} onChange={(v) => setCfg({ payments: { ...cfg.payments, online: v } })} />
            {cfg.payments.online ? <Field label="Descuento por pagar en línea"><Num value={cfg.payments.online_pct} max={30} suffix="%" onChange={(online_pct) => setCfg({ payments: { ...cfg.payments, online_pct } })} /></Field> : null}
            <Toggle label="🗓️ A cuotas con Addi" hint={pay.addi ? "Sujeto a aprobación de Addi" : "Primero conéctalo en Mi tienda → Facturación → Métodos de pago"} checked={cfg.payments.addi} onChange={(v) => setCfg({ payments: { ...cfg.payments, addi: v } })} />
            {missingPay ? <p className="rounded-xl bg-amber-500/15 p-2 text-xs font-semibold">⚠️ Algún pago no está activo en la tienda: no aparecerá en la landing hasta que lo actives.</p> : null}
            <p className="text-xs" style={{ color: "var(--t-muted)" }}>El pago en línea y con Addi se hace desde el enlace del pedido, cuando lo confirmas (así nunca cobras algo que no tienes).</p>
          </Block>

          <Block id="shipping" title="Envío y entrega" emoji="🚚">
            <Toggle label="Envío gratis" checked={cfg.shipping.free} onChange={(v) => setCfg({ shipping: { ...cfg.shipping, free: v } })} />
            <Field label="Texto del envío"><input value={cfg.shipping.text} onChange={(e) => setCfg({ shipping: { ...cfg.shipping, text: e.target.value } })} className={inputCls} style={inputStyle} /></Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Entrega desde"><Num value={cfg.shipping.days_min} max={30} suffix="días" onChange={(days_min) => setCfg({ shipping: { ...cfg.shipping, days_min } })} /></Field>
              <Field label="Hasta"><Num value={cfg.shipping.days_max} max={60} suffix="días" onChange={(days_max) => setCfg({ shipping: { ...cfg.shipping, days_max } })} /></Field>
              <Field label="Despacho hoy si piden antes de"><Num value={cfg.shipping.cutoff_hour} max={23} suffix="h" onChange={(cutoff_hour) => setCfg({ shipping: { ...cfg.shipping, cutoff_hour } })} /></Field>
            </div>
          </Block>

          <Block id="form" title="Formulario del pedido" emoji="📝" hint="Menos campos = más ventas">
            <Toggle label="Pedir cédula" hint="Útil para la guía de la transportadora" checked={cfg.form.ask_document} onChange={(v) => setCfg({ form: { ...cfg.form, ask_document: v } })} />
            <Toggle label="Pedir correo (obligatorio)" checked={cfg.form.ask_email} onChange={(v) => setCfg({ form: { ...cfg.form, ask_email: v } })} />
            <Toggle label="Pedir barrio" checked={cfg.form.ask_neighborhood} onChange={(v) => setCfg({ form: { ...cfg.form, ask_neighborhood: v } })} />
            <Toggle label="«Confirmo la dirección de entrega»" hint="Baja las devoluciones en contraentrega" checked={cfg.form.confirm_address} onChange={(v) => setCfg({ form: { ...cfg.form, confirm_address: v } })} />
          </Block>

          <Block id="urgency" title="Urgencia y prueba social (real)" emoji="🔥" hint="Todo sale de la base: nada inventado">
            <Toggle label="👁️ Personas viendo" hint="El número se mueve solo a medida que entra la gente (se actualiza cada 25 s)" checked={cfg.urgency.live_viewers} onChange={(v) => setCfg({ urgency: { ...cfg.urgency, live_viewers: v } })} />
            {cfg.urgency.live_viewers ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="¿Qué periodo cuenta?" hint={`Se verá: «👁️ 128 ${VIEWERS_WINDOWS[cfg.urgency.viewers_window].text}»`}>
                  <select value={cfg.urgency.viewers_window} onChange={(e) => setCfg({ urgency: { ...cfg.urgency, viewers_window: e.target.value as ViewersWindow } })} className={inputCls} style={inputStyle}>
                    {(Object.keys(VIEWERS_WINDOWS) as ViewersWindow[]).map((k) => <option key={k} value={k}>{VIEWERS_WINDOWS[k].label}</option>)}
                  </select>
                </Field>
                <Field label="Mostrar desde" hint="Si hay menos, no aparece"><Num value={cfg.urgency.viewers_min} min={1} max={10000} suffix="personas" onChange={(viewers_min) => setCfg({ urgency: { ...cfg.urgency, viewers_min } })} /></Field>
              </div>
            ) : null}
            <Toggle label="🛍️ «Fulana de Pereira pidió hace 5 min»" hint="Pedidos reales: solo primer nombre y ciudad" checked={cfg.urgency.recent_orders} onChange={(v) => setCfg({ urgency: { ...cfg.urgency, recent_orders: v } })} />
            {cfg.urgency.recent_orders ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Pedidos de los últimos">
                  <select value={cfg.urgency.recent_hours} onChange={(e) => setCfg({ urgency: { ...cfg.urgency, recent_hours: Number(e.target.value) } })} className={inputCls} style={inputStyle}>
                    {[[24, "1 día"], [72, "3 días"], [168, "7 días"], [720, "30 días"]].map(([h, l]) => <option key={h} value={h}>{l}</option>)}
                  </select>
                </Field>
                <Field label="Mostrar un aviso cada"><Num value={cfg.urgency.recent_every} min={8} max={120} suffix="segundos" onChange={(recent_every) => setCfg({ urgency: { ...cfg.urgency, recent_every } })} /></Field>
              </div>
            ) : null}
            <Toggle label="📦 «¡Solo quedan N!»" hint="Existencias reales del catálogo" checked={cfg.urgency.stock} onChange={(v) => setCfg({ urgency: { ...cfg.urgency, stock: v } })} />
            {cfg.urgency.stock ? <Field label="Mostrar cuando queden"><Num value={cfg.urgency.low_stock_at} max={1000} suffix="o menos" onChange={(low_stock_at) => setCfg({ urgency: { ...cfg.urgency, low_stock_at } })} /></Field> : null}
            <Toggle label="📈 Vendidos" hint="Sale desde 3 vendidos" checked={cfg.urgency.sold_week} onChange={(v) => setCfg({ urgency: { ...cfg.urgency, sold_week: v } })} />
            {cfg.urgency.sold_week ? (
              <Field label="Contar los vendidos de">
                <select value={cfg.urgency.sold_window} onChange={(e) => setCfg({ urgency: { ...cfg.urgency, sold_window: e.target.value as SoldWindow } })} className={inputCls} style={inputStyle}>
                  {(Object.keys(SOLD_WINDOWS) as SoldWindow[]).map((k) => <option key={k} value={k}>{SOLD_WINDOWS[k].label} («N {SOLD_WINDOWS[k].text}»)</option>)}
                </select>
              </Field>
            ) : null}
            <Toggle label="⏰ Cuenta regresiva" checked={cfg.urgency.countdown} onChange={(v) => setCfg({ urgency: { ...cfg.urgency, countdown: v } })} />
            {cfg.urgency.countdown ? (
              <Field label="¿Hasta cuándo?" hint={cfg.urgency.countdown_mode === "midnight" ? "Úsalo si la oferta de verdad es del día: el precio de promo vale hasta medianoche." : "Pon la fecha en «Precio, promo y cuenta regresiva»."}>
                <select value={cfg.urgency.countdown_mode} onChange={(e) => setCfg({ urgency: { ...cfg.urgency, countdown_mode: e.target.value === "midnight" ? "midnight" : "date" } })} className={inputCls} style={inputStyle}>
                  <option value="date">Hasta la fecha de fin de la promo</option>
                  <option value="midnight">Oferta del día: termina hoy a medianoche</option>
                </select>
              </Field>
            ) : null}
            {row.id ? (
              <button type="button" onClick={() => void resetCounters()} className="rounded-xl border px-3 py-2 text-sm font-semibold" style={softBox}>🔄 Reiniciar contadores (personas viendo, vendidos y pedidos recientes)</button>
            ) : null}
          </Block>

          <Block id="trust" title="Compra con confianza" emoji="🤝" hint="Credibilidad con datos reales de tu tienda: lo que más convence a comprar">
            <Toggle label="Mostrar «Compra con confianza»" hint="Siempre incluye el derecho de retracto y cómo se paga" checked={cfg.trust.enabled} onChange={(v) => setCfg({ trust: { ...cfg.trust, enabled: v } })} />
            {cfg.trust.enabled ? (
              <>
                <Toggle label="🏢 Empresa y NIT" hint="De Mi tienda → Facturación (si los tienes)" checked={cfg.trust.business} onChange={(v) => setCfg({ trust: { ...cfg.trust, business: v } })} />
                <Toggle label="📍 Tiendas físicas" hint="Los puntos que tienen dirección" checked={cfg.trust.points} onChange={(v) => setCfg({ trust: { ...cfg.trust, points: v } })} />
                <Toggle label="📦 Pedidos entregados y año de inicio" hint="Se cuentan los pedidos confirmados reales (sale desde 20)" checked={cfg.trust.orders} onChange={(v) => setCfg({ trust: { ...cfg.trust, orders: v } })} />
                <Toggle label="📸 Redes sociales" hint="Las de Mi tienda → Enlaces" checked={cfg.trust.links} onChange={(v) => setCfg({ trust: { ...cfg.trust, links: v } })} />
              </>
            ) : null}
          </Block>

          <Block id="cta" title="Llamado a comprar («¿Listo para pedir el tuyo?»)" emoji="📣" hint="Textos, animación, fondo y cada cuánto se repite entre las secciones">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Título"><input value={cfg.cta_block.title} onChange={(e) => setCfg({ cta_block: { ...cfg.cta_block, title: e.target.value } })} className={inputCls} style={inputStyle} /></Field>
              <Field label="Etiqueta de arriba" hint="Vacío = sin etiqueta"><input value={cfg.cta_block.badge} onChange={(e) => setCfg({ cta_block: { ...cfg.cta_block, badge: e.target.value } })} className={inputCls} style={inputStyle} /></Field>
            </div>
            <Field label="Texto" hint="Vacío = el envío y la forma de pago"><input value={cfg.cta_block.text} onChange={(e) => setCfg({ cta_block: { ...cfg.cta_block, text: e.target.value } })} className={inputCls} style={inputStyle} /></Field>
            <Field label="Texto del botón" hint={`Vacío = «${cfg.cta_text}»`}><input value={cfg.cta_block.button} onChange={(e) => setCfg({ cta_block: { ...cfg.cta_block, button: e.target.value } })} className={inputCls} style={inputStyle} /></Field>
            <Field label="¿Cómo llama la atención el botón?">
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-7">
                {(Object.keys(CTA_STYLES) as CtaStyle[]).map((k) => (
                  <button key={k} type="button" onClick={() => setCfg({ cta_block: { ...cfg.cta_block, style: k } })} className="rounded-xl border-2 px-2 py-2 text-xs font-bold" style={{ ...softBox, borderColor: cfg.cta_block.style === k ? "var(--t-accent)" : "var(--t-card-border)" }}>
                    {k === "boom" ? "💥" : k === "pulse" ? "💓" : k === "bounce" ? "⬆️" : k === "shake" ? "📳" : k === "glow" ? "✨" : k === "shine" ? "⚡" : "⏸️"} {CTA_STYLES[k]}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Fondo">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(Object.keys(CTA_BACKGROUNDS) as CtaBackground[]).map((k) => (
                  <button key={k} type="button" onClick={() => setCfg({ cta_block: { ...cfg.cta_block, background: k } })} className="flex items-center gap-2 rounded-xl border-2 px-2 py-2 text-xs font-bold" style={{ ...softBox, borderColor: cfg.cta_block.background === k ? "var(--t-accent)" : "var(--t-card-border)" }}>
                    <span className="h-4 w-4 rounded-full border" style={{ background: k === "light" ? "#fff" : k === "soft" ? `color-mix(in oklab, ${cfg.accent} 15%, #fff)` : k === "accent" ? cfg.accent : "#0f172a" }} />{CTA_BACKGROUNDS[k]}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="¿Dónde aparece?">
              <select value={cfg.cta_block.repeat} onChange={(e) => setCfg({ cta_block: { ...cfg.cta_block, repeat: e.target.value as "end" | "every" | "after" } })} className={inputCls} style={inputStyle}>
                <option value="end">Solo una vez (donde está en el orden de secciones)</option>
                <option value="every">Se repite cada cierto número de secciones</option>
                <option value="after">Después de las secciones que yo elija</option>
              </select>
            </Field>
            {cfg.cta_block.repeat === "every" ? <Field label="Repetir cada"><Num value={cfg.cta_block.every} min={1} max={6} suffix="secciones" onChange={(every) => setCfg({ cta_block: { ...cfg.cta_block, every } })} /></Field> : null}
            {cfg.cta_block.repeat === "after" ? (
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {(SECTION_KEYS.filter((k) => k !== "hero" && k !== "final_cta") as SectionKey[]).map((k) => (
                  <label key={k} className="flex items-center gap-2 rounded-xl border px-2 py-1.5 text-xs font-semibold" style={softBox}>
                    <input type="checkbox" checked={cfg.cta_block.after.includes(k)} onChange={(e) => setCfg({ cta_block: { ...cfg.cta_block, after: e.target.checked ? [...cfg.cta_block.after, k] : cfg.cta_block.after.filter((x) => x !== k) } })} />
                    {SECTION_NAMES[k]}
                  </label>
                ))}
              </div>
            ) : null}
            <Toggle label="👇 Flecha que salta encima del botón" checked={cfg.cta_block.arrow} onChange={(v) => setCfg({ cta_block: { ...cfg.cta_block, arrow: v } })} />
            <Toggle label="⏰ Mostrar la cuenta regresiva o las personas viendo" hint="Lo que tengas activo en urgencia" checked={cfg.cta_block.urgency} onChange={(v) => setCfg({ cta_block: { ...cfg.cta_block, urgency: v } })} />
          </Block>

          <Block id="upsell" title="Adicional de último momento" emoji="➕" hint="«¡Espera! Agrégalo con descuento» antes de enviar el pedido">
            <Toggle label="Ofrecer un adicional" checked={cfg.upsell.enabled} onChange={(v) => setCfg({ upsell: { ...cfg.upsell, enabled: v } })} />
            {cfg.upsell.enabled ? (
              <>
                {cfg.upsell.product_id && names[cfg.upsell.product_id] ? <p className="text-sm font-semibold">Producto: {names[cfg.upsell.product_id].name}</p> : null}
                <ProductPicker storeId={store.id} exclude={row.product_ids} onPick={(p) => { setNames((n) => ({ ...n, [p.id]: p })); setCfg({ upsell: { ...cfg.upsell, product_id: p.id } }); }} placeholder="Busca el producto adicional (ej. una correa, un accesorio)" />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Descuento"><Num value={cfg.upsell.pct} max={90} suffix="%" onChange={(pct) => setCfg({ upsell: { ...cfg.upsell, pct } })} /></Field>
                  <Field label="Segundos para decidir" hint="0 = sin tiempo"><Num value={cfg.upsell.seconds} max={180} suffix="s" onChange={(seconds) => setCfg({ upsell: { ...cfg.upsell, seconds } })} /></Field>
                </div>
                <Field label="Título"><input value={cfg.upsell.title} onChange={(e) => setCfg({ upsell: { ...cfg.upsell, title: e.target.value } })} className={inputCls} style={inputStyle} /></Field>
                <Field label="Texto"><input value={cfg.upsell.text} onChange={(e) => setCfg({ upsell: { ...cfg.upsell, text: e.target.value } })} className={inputCls} style={inputStyle} /></Field>
              </>
            ) : null}
          </Block>

          <Block id="exit" title="Oferta de salida" emoji="🎁" hint="Si alguien se va a ir sin comprar, le ofreces un descuento extra (real)">
            <Toggle label="Activar oferta de salida" hint="Computador: al mover el mouse para cerrar. Celular: tras 45 s sin abrir el pedido. Una vez por visita." checked={cfg.exit_offer.enabled} onChange={(v) => setCfg({ exit_offer: { ...cfg.exit_offer, enabled: v } })} />
            {cfg.exit_offer.enabled ? (
              <>
                <Field label="Descuento adicional"><Num value={cfg.exit_offer.pct} min={1} max={30} suffix="%" onChange={(pct) => setCfg({ exit_offer: { ...cfg.exit_offer, pct } })} /></Field>
                <Field label="Título"><input value={cfg.exit_offer.title} onChange={(e) => setCfg({ exit_offer: { ...cfg.exit_offer, title: e.target.value } })} className={inputCls} style={inputStyle} /></Field>
                <Field label="Texto"><input value={cfg.exit_offer.text} onChange={(e) => setCfg({ exit_offer: { ...cfg.exit_offer, text: e.target.value } })} className={inputCls} style={inputStyle} /></Field>
              </>
            ) : null}
          </Block>

          <Block id="media" title="Fotos, video y guía de tallas" emoji="📸" hint="Si no pones fotos, se usan las del producto">
            <PhotoPicker photos={productPhotos} selected={cfg.images} max={20} onChange={(images) => setCfg({ images })} />
            <ListEditor items={cfg.images} max={20} onChange={(images) => setCfg({ images })} make={() => ""} addLabel="Agregar foto" render={(src, set) => <ImageInput value={src} onChange={set} />} />
            <Field label="Video (YouTube, TikTok descargado en .mp4 o enlace .mp4)" hint="Un video de 15 s con el producto en uso vende muchísimo"><input value={cfg.video_url} onChange={(e) => setCfg({ video_url: e.target.value.trim() })} placeholder="https://…" className={inputCls} style={inputStyle} /></Field>
            <Field label="Guía de tallas (imagen)"><ImageInput value={cfg.size_guide_image} onChange={(size_guide_image) => setCfg({ size_guide_image })} label="Guía" /></Field>
          </Block>

          <Block id="benefits" title="Beneficios" emoji="✨">
            <ListEditor items={cfg.benefits} max={8} onChange={(benefits) => setCfg({ benefits })} make={() => ({ icon: "✨", title: "", text: "" })} addLabel="Agregar beneficio"
              render={(b, set) => (
                <div className="grid gap-2 sm:grid-cols-[70px_1fr]">
                  <IconPicker value={b.icon} onChange={(icon) => set({ ...b, icon })} />
                  <div className="space-y-2"><input value={b.title} onChange={(e) => set({ ...b, title: e.target.value })} placeholder="Título" className={inputCls} style={inputStyle} /><input value={b.text} onChange={(e) => set({ ...b, text: e.target.value })} placeholder="Texto corto" className={inputCls} style={inputStyle} /></div>
                </div>
              )} />
          </Block>

          <Block id="stories" title="Bloques de historia (foto + texto)" emoji="📖" hint="Cuenta por qué lo necesitan; cada bloque trae su botón de compra">
            <ListEditor items={cfg.stories} max={8} onChange={(stories) => setCfg({ stories })} make={() => ({ title: "", text: "", image: "" })} addLabel="Agregar bloque"
              render={(s, set) => (
                <div className="space-y-2">
                  <input value={s.title} onChange={(e) => set({ ...s, title: e.target.value })} placeholder="Título (ej. ¿Por qué te vas a enamorar?)" className={inputCls} style={inputStyle} />
                  <textarea value={s.text} onChange={(e) => set({ ...s, text: e.target.value })} rows={3} placeholder="Texto" className={inputCls} style={inputStyle} />
                  <ImageInput value={s.image} onChange={(image) => set({ ...s, image })} />
                </div>
              )} />
          </Block>

          <Block id="compare" title="Comparación «Nosotros vs. otros»" emoji="🆚">
            <ListEditor items={cfg.compare_rows} max={8} onChange={(compare_rows) => setCfg({ compare_rows })} make={() => ({ label: "", us: "✅", them: "❌" })} addLabel="Agregar fila"
              render={(r, set) => (
                <div className="grid grid-cols-3 gap-2">
                  <input value={r.label} onChange={(e) => set({ ...r, label: e.target.value })} placeholder="Ej. Paga al recibir" className={inputCls} style={inputStyle} />
                  <input value={r.us} onChange={(e) => set({ ...r, us: e.target.value })} placeholder="Nosotros" className={inputCls} style={inputStyle} />
                  <input value={r.them} onChange={(e) => set({ ...r, them: e.target.value })} placeholder="Otros" className={inputCls} style={inputStyle} />
                </div>
              )} />
          </Block>

          <Block id="testimonials" title="Opiniones de clientes" emoji="⭐" hint="Solo opiniones reales, con permiso de la persona">
            <ListEditor items={cfg.testimonials} max={12} onChange={(testimonials) => setCfg({ testimonials })} make={() => ({ name: "", city: "", text: "", stars: 5, image: "" })} addLabel="Agregar opinión"
              render={(t, set) => (
                <div className="space-y-2">
                  <div className="grid grid-cols-[1fr_1fr_90px] gap-2">
                    <input value={t.name} onChange={(e) => set({ ...t, name: e.target.value })} placeholder="Nombre" className={inputCls} style={inputStyle} />
                    <input value={t.city} onChange={(e) => set({ ...t, city: e.target.value })} placeholder="Ciudad" className={inputCls} style={inputStyle} />
                    <select value={t.stars} onChange={(e) => set({ ...t, stars: Number(e.target.value) })} className={inputCls} style={inputStyle}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{"★".repeat(n)}</option>)}</select>
                  </div>
                  <textarea value={t.text} onChange={(e) => set({ ...t, text: e.target.value })} rows={2} placeholder="Lo que dijo" className={inputCls} style={inputStyle} />
                  <ImageInput value={t.image} onChange={(image) => set({ ...t, image })} label="Foto (opcional)" />
                </div>
              )} />
          </Block>

          <Block id="faq" title="Preguntas frecuentes y garantías" emoji="❓">
            <ListEditor items={cfg.faqs} max={15} onChange={(faqs) => setCfg({ faqs })} make={() => ({ q: "", a: "" })} addLabel="Agregar pregunta"
              render={(f, set) => <div className="space-y-2"><input value={f.q} onChange={(e) => set({ ...f, q: e.target.value })} placeholder="Pregunta" className={inputCls} style={inputStyle} /><textarea value={f.a} onChange={(e) => set({ ...f, a: e.target.value })} rows={2} placeholder="Respuesta" className={inputCls} style={inputStyle} /></div>} />
            <Field label="Garantías (franja oscura)" hint="Una por línea, máximo 6">
              <textarea value={cfg.guarantees.join("\n")} onChange={(e) => setCfg({ guarantees: e.target.value.split("\n").slice(0, 6) })} rows={3} className={inputCls} style={inputStyle} />
            </Field>
          </Block>

          <Block id="whatsapp" title="WhatsApp, compartir, políticas y gracias" emoji="💬">
            <Field label="WhatsApp de esta landing" hint={`Vacío = el de la tienda${store.whatsapp ? ` (${store.whatsapp})` : ""}. Úsalo si los pedidos de esta pauta los atiende otra persona o línea. Es el del botón flotante y el de «Confirmar mi pedido».`}>
              <input inputMode="tel" value={cfg.whatsapp_number} onChange={(e) => setCfg({ whatsapp_number: e.target.value.replace(/\D/g, "").slice(0, 13) })} placeholder={store.whatsapp || "300 123 4567"} className={inputCls} style={inputStyle} autoComplete="off" />
            </Field>
            {cfg.whatsapp_number && !/^\d{10,13}$/.test(cfg.whatsapp_number) ? <p className="text-xs font-semibold text-red-500">Escribe el número completo (10 dígitos, ej. 3001234567).</p> : null}
            <Toggle label="Botón flotante de WhatsApp" hint={(cfg.whatsapp_number || store.whatsapp) ? `Al ${cfg.whatsapp_number || store.whatsapp}` : "Escribe un número arriba o ponlo en Mi tienda"} checked={cfg.whatsapp_button} onChange={(v) => setCfg({ whatsapp_button: v })} />
            <Field label="Mensaje que llega por WhatsApp"><input value={cfg.whatsapp_text} onChange={(e) => setCfg({ whatsapp_text: e.target.value })} className={inputCls} style={inputStyle} /></Field>
            <Toggle label="«Recomiéndalo a un amigo»" hint="Lo comparten por WhatsApp: ventas gratis" checked={cfg.share_button} onChange={(v) => setCfg({ share_button: v })} />
            <Field label="Políticas propias (cambios, garantía)" hint="Siempre se agregan el derecho de retracto y la reversión del pago que exige la ley"><textarea value={cfg.policies} onChange={(e) => setCfg({ policies: e.target.value })} rows={3} className={inputCls} style={inputStyle} /></Field>
            <Field label="Mensaje de gracias"><textarea value={cfg.thank_you} onChange={(e) => setCfg({ thank_you: e.target.value })} rows={2} className={inputCls} style={inputStyle} /></Field>
          </Block>

          <Block id="pixels" title="Píxeles propios de esta landing" emoji="📊" hint="Opcional: el píxel de la tienda (Mi tienda → Marketing) ya mide todo">
            <Field label="ID de otro píxel de Meta" hint="Si esta campaña usa una cuenta publicitaria distinta"><input inputMode="numeric" value={cfg.meta_pixel_id} onChange={(e) => setCfg({ meta_pixel_id: e.target.value.replace(/\D/g, "") })} className={inputCls} style={inputStyle} /></Field>
            <Field label="ID del píxel de TikTok" hint="TikTok Ads → Herramientas → Eventos → Píxel (ej. C1ABC2DEF3GHI4JK)"><input value={cfg.tiktok_pixel_id} onChange={(e) => setCfg({ tiktok_pixel_id: e.target.value.trim().toUpperCase() })} className={inputCls} style={inputStyle} /></Field>
          </Block>
        </div>

        <div className={`${showPreview ? "" : "hidden lg:block"}`}>
          <div className={full ? "fixed inset-0 z-90 flex flex-col gap-3 bg-slate-950/95 p-4" : "sticky top-4 space-y-2"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1 rounded-xl border p-1" style={full ? { borderColor: "rgba(255,255,255,.2)", color: "#fff" } : softBox}>
                {DEVICES.map((d) => (
                  <button key={d.key} type="button" onClick={() => setDevice(d.key)} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold" style={{ background: device === d.key ? "color-mix(in oklab, var(--t-accent) 30%, transparent)" : undefined }} title={`${d.label} (${d.w} px)`}>
                    {d.key === "phone" ? <Smartphone size={15} /> : d.key === "tablet" ? <Tablet size={15} /> : d.key === "laptop" ? <Laptop size={15} /> : <Monitor size={15} />}
                    <span className={full ? "" : "hidden xl:inline"}>{d.label}</span>
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2" style={full ? { color: "#fff" } : undefined}>
                <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} /> Simular visitas</label>
                <button type="button" onClick={() => setFull((v) => !v)} className="grid h-8 w-8 place-items-center rounded-lg border" style={full ? { borderColor: "rgba(255,255,255,.3)" } : softBox} title={full ? "Salir de pantalla completa" : "Pantalla completa"}>{full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <div className="flex gap-1 rounded-xl border p-1" style={full ? { borderColor: "rgba(255,255,255,.2)", color: "#fff" } : softBox}>
                <button type="button" onClick={() => setMode("edit")} className="rounded-lg px-3 py-1.5 text-xs font-bold" style={{ background: mode === "edit" ? "var(--t-cta)" : undefined, color: mode === "edit" ? "#fff" : undefined }}>✏️ Editar</button>
                <button type="button" onClick={() => setMode("test")} className="rounded-lg px-3 py-1.5 text-xs font-bold" style={{ background: mode === "test" ? "var(--t-cta)" : undefined, color: mode === "test" ? "#fff" : undefined }}>▶️ Probar</button>
              </div>
              {mode === "test" ? (
                <div className="flex flex-wrap gap-1.5" style={full ? { color: "#fff" } : undefined}>
                  <button type="button" onClick={() => sendCmd("sheet")} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold" style={full ? { borderColor: "rgba(255,255,255,.3)" } : softBox}>🛒 Abrir pedido</button>
                  {cfg.exit_offer.enabled ? <button type="button" onClick={() => sendCmd("exit")} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold" style={full ? { borderColor: "rgba(255,255,255,.3)" } : softBox}>🎁 Oferta de salida</button> : null}
                  <button type="button" onClick={() => post(true)} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold" style={full ? { borderColor: "rgba(255,255,255,.3)" } : softBox}>🔄 Reiniciar</button>
                </div>
              ) : null}
            </div>
            <p className="text-center text-[11px] font-semibold" style={{ color: full ? "rgba(255,255,255,.75)" : "var(--t-muted)" }}>
              {mode === "edit" ? "✏️ Toca cualquier parte de la página y te llevo a donde se edita" : "▶️ Úsala como el cliente: toca, baja, abre el pedido (no se crean pedidos reales)"}
            </p>

            <DeviceFrame device={device} full={full}>
              <iframe ref={frame} src="/documento/landing-vista" title="Vista previa de la landing" className="h-full w-full border-0 bg-white" />
            </DeviceFrame>
            <p className="text-center text-[11px]" style={{ color: full ? "rgba(255,255,255,.7)" : "var(--t-muted)" }}>Vista previa en vivo · {DEVICES.find((d) => d.key === device)?.label} de {DEVICES.find((d) => d.key === device)?.w} px{sample ? " · visitas y pedidos de ejemplo" : ""}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

type Device = "phone" | "tablet" | "laptop" | "desktop";
const DEVICES: Array<{ key: Device; label: string; w: number; h: number }> = [
  { key: "phone", label: "Celular", w: 390, h: 844 },
  { key: "tablet", label: "Tablet", w: 820, h: 1180 },
  { key: "laptop", label: "Portátil", w: 1280, h: 800 },
  { key: "desktop", label: "Computador", w: 1536, h: 900 },
];

/** Marco del equipo: la página se dibuja a su ancho real y se escala para que quepa. */
function DeviceFrame({ device, full, children }: { device: Device; full: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 400, h: 800 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setRoom({ w: el.clientWidth, h: full ? el.clientHeight : window.innerHeight - 140 });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [full]);
  const d = DEVICES.find((x) => x.key === device)!;
  const bezel = device === "phone" ? 12 : device === "tablet" ? 16 : 10;
  const outerW = d.w + bezel * 2, outerH = d.h + bezel * 2 + (device === "laptop" || device === "desktop" ? 18 : 0);
  const scale = Math.min(1, room.w / outerW, Math.max(0.2, room.h / outerH));
  return (
    <div ref={box} className={full ? "flex min-h-0 flex-1 items-start justify-center overflow-auto" : "flex justify-center"}>
      <div style={{ width: outerW * scale, height: outerH * scale }}>
        <div style={{ width: outerW, height: outerH, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
          <div className="overflow-hidden bg-slate-900 shadow-2xl" style={{ padding: bezel, borderRadius: device === "phone" ? 48 : device === "tablet" ? 32 : 14 }}>
            {device === "laptop" || device === "desktop" ? <div className="mb-2 flex h-2.5 items-center gap-1.5 pl-1"><span className="h-2 w-2 rounded-full bg-red-400" /><span className="h-2 w-2 rounded-full bg-amber-400" /><span className="h-2 w-2 rounded-full bg-emerald-400" /></div> : null}
            <div className="overflow-hidden bg-white" style={{ width: d.w, height: d.h, borderRadius: device === "phone" ? 36 : device === "tablet" ? 18 : 6 }}>{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
