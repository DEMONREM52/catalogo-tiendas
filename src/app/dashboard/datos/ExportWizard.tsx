"use client";

import { useEffect, useMemo, useState } from "react";
import Swal from "@/lib/swal";
import { supabaseBrowser } from "@/lib/supabase/client";
import { logExport } from "@/lib/permission-runtime";
import { DateField } from "@/components/forms/Fields";
import { downloadXlsx, XTHEMES, type XCell, type XSheet } from "@/lib/data/xlsx";
import { applyLayout, cleanLayout, mergeColumns, reimportWarning, type ExportLayout, type LayoutCol } from "@/lib/data/export-layout";
import type { ExportDef, ExportFilterDef, Range } from "./exports";

/**
 * Asistente de exportación (Data Studio §4): filtros → preparar → columnas (elegir, ordenar, renombrar) → tema y portada
 * → descargar. El diseño se guarda como plantilla (propia o compartida con la tienda: erp_export_templates, 20261354).
 * Las plantillas no guardan datos, solo cómo sale el archivo.
 */

type Access = { storeId: string; slug: string; storeName: string; can: (p: string) => boolean };
type Template = { id: string; name: string; shared: boolean; user_id: string; config: unknown };

const swal = { background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6" } as const;
const card = { borderColor: "var(--t-card-border)", background: "color-mix(in oklab, var(--t-card-bg) 92%, transparent)" };
const sel = { borderColor: "var(--t-card-border)", background: "var(--t-card-bg)", color: "var(--t-text)" };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dmy = (d: string) => d.split("-").reverse().join("/");
const show = (v: XCell): string => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toLocaleDateString("es-CO");
  if (typeof v === "object") return "image" in v ? "🖼️" : "f" in v ? String(v.v ?? "") : String(v.v);
  if (typeof v === "number") return v.toLocaleString("es-CO");
  return String(v);
};
const missingTable = (m: string) => /erp_export_templates|schema cache|does not exist|Could not find the table/i.test(m);

export default function ExportWizard({ def, access, range, onClose }: { def: ExportDef; access: Access; range: Range; onClose: () => void }) {
  const [filterDefs, setFilterDefs] = useState<ExportFilterDef[]>([]);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [photos, setPhotos] = useState(false);
  const [sheets, setSheets] = useState<XSheet[] | null>(null);
  const [builtWith, setBuiltWith] = useState("");
  const [layout, setLayout] = useState<Record<string, LayoutCol[]>>({});
  const [active, setActive] = useState("");
  const [theme, setTheme] = useState("amethyst");
  const [summary, setSummary] = useState(true);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [tplState, setTplState] = useState<"loading" | "ok" | "missing">("loading");
  const [tplId, setTplId] = useState("");
  const [pending, setPending] = useState<ExportLayout | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [me, setMe] = useState("");

  const wanted = JSON.stringify({ filters, photos, from: def.usesRange ? from : "", to: def.usesRange ? to : "" });
  const stale = sheets !== null && builtWith !== wanted;

  useEffect(() => {
    void (async () => {
      const sb = supabaseBrowser();
      const [fd, tp, user] = await Promise.all([
        def.filters ? def.filters(access.storeId).catch(() => []) : Promise.resolve([]),
        sb.from("erp_export_templates").select("id,name,shared,user_id,config").eq("store_id", access.storeId).eq("export_key", def.key).order("name"),
        sb.auth.getUser(),
      ]);
      setFilterDefs(fd);
      setMe(user.data.user?.id ?? "");
      if (tp.error) setTplState(missingTable(tp.error.message) ? "missing" : "ok");
      else { setTemplates((tp.data ?? []) as Template[]); setTplState("ok"); }
    })();
  }, [def, access.storeId]);

  /** Las columnas de cada hoja con la plantilla elegida encima (las nuevas salen al final). */
  function layoutFor(built: XSheet[], cfg: ExportLayout | null, keep: Record<string, LayoutCol[]>) {
    return Object.fromEntries(built.map((s) => [s.name, cfg?.sheets?.[s.name] ? mergeColumns(s, cfg.sheets[s.name]) : keep[s.name] ? mergeColumns(s, { cols: keep[s.name] }) : mergeColumns(s)]));
  }

  async function prepare(cfg: ExportLayout | null = pending) {
    if (def.usesRange && from > to) return void Swal.fire({ ...swal, icon: "warning", title: "Revisa las fechas", text: "La fecha «desde» va antes de «hasta»." });
    setBusy(true);
    try {
      const built = await def.build({ storeId: access.storeId, can: access.can, range: { from, to }, step: setStep, filters, photos });
      setSheets(built);
      setBuiltWith(wanted);
      setLayout((cur) => layoutFor(built, cfg, cur));
      setPending(null);
      setActive((a) => (built.some((s) => s.name === a) ? a : built[0]?.name ?? ""));
      setStep(`${built.reduce((a, s) => a + s.rows.length, 0).toLocaleString("es-CO")} filas listas.`);
    } catch (e) {
      setStep("");
      void Swal.fire({ ...swal, icon: "error", title: "No se pudo preparar", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  function pickTemplate(id: string) {
    setTplId(id);
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    const cfg = cleanLayout(t.config);
    if (cfg.theme && (cfg.theme in XTHEMES || /^[0-9a-f]{6}$/i.test(cfg.theme))) setTheme(cfg.theme);
    if (typeof cfg.summary === "boolean") setSummary(cfg.summary);
    if (typeof cfg.photos === "boolean" && def.photos) setPhotos(cfg.photos);
    if (cfg.filters) setFilters(Object.fromEntries(Object.entries(cfg.filters).filter(([k]) => filterDefs.some((f) => f.key === k))));
    if (sheets) setLayout(layoutFor(sheets, cfg, {}));
    else setPending(cfg);
  }

  const config = (): ExportLayout => ({
    sheets: Object.fromEntries(Object.entries(layout).map(([k, cols]) => [k, { cols }])),
    theme, summary, ...(def.photos ? { photos } : {}), filters: Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
  });

  async function saveTemplate(asNew: boolean) {
    const cur = templates.find((t) => t.id === tplId);
    const sb = supabaseBrowser();
    if (!asNew && cur) {
      const { error } = await sb.from("erp_export_templates").update({ config: config() }).eq("id", cur.id);
      if (error) return void Swal.fire({ ...swal, icon: "error", title: "No se guardó", text: error.message });
      setTemplates((ts) => ts.map((t) => (t.id === cur.id ? { ...t, config: config() } : t)));
      return void Swal.fire({ ...swal, icon: "success", title: "Plantilla actualizada", timer: 1400, showConfirmButton: false });
    }
    const r = await Swal.fire({
      ...swal, title: "Guardar como plantilla", input: "text", inputValue: cur && asNew ? `${cur.name} (copia)` : "", inputPlaceholder: "Ej.: Lista de precios para vendedores",
      html: `<label style="display:flex;gap:8px;align-items:center;justify-content:center;font-size:14px"><input id="tpl-shared" type="checkbox"> Compartir con la tienda (la ve quien puede exportar)</label>`,
      showCancelButton: true, confirmButtonText: "Guardar", cancelButtonText: "Cancelar",
      inputValidator: (v: string) => (!v.trim() ? "Ponle un nombre" : v.trim().length > 60 ? "Máximo 60 letras" : undefined),
      preConfirm: (v: string) => ({ name: v.trim(), shared: (document.getElementById("tpl-shared") as HTMLInputElement | null)?.checked ?? false }),
    });
    if (!r.isConfirmed || !r.value) return;
    const { name, shared } = r.value as { name: string; shared: boolean };
    const { data, error } = await sb.from("erp_export_templates").insert({ store_id: access.storeId, export_key: def.key, name, config: config(), shared }).select("id,name,shared,user_id,config").single();
    if (error) return void Swal.fire({ ...swal, icon: "error", title: "No se guardó", text: /unique|duplicate/i.test(error.message) ? "Ya tienes una plantilla con ese nombre." : error.message });
    setTemplates((ts) => [...ts, data as Template].sort((a, b) => a.name.localeCompare(b.name)));
    setTplId((data as Template).id);
  }

  async function deleteTemplate() {
    const cur = templates.find((t) => t.id === tplId);
    if (!cur) return;
    const ok = await Swal.fire({ ...swal, icon: "warning", title: `¿Borrar «${cur.name}»?`, text: cur.shared ? "Es compartida: deja de verse para toda la tienda." : "Solo borra la plantilla, no datos.", showCancelButton: true, confirmButtonText: "Borrar", cancelButtonText: "No", confirmButtonColor: "#ef4444" });
    if (!ok.isConfirmed) return;
    const { error } = await supabaseBrowser().from("erp_export_templates").delete().eq("id", cur.id);
    if (error) return void Swal.fire({ ...swal, icon: "error", title: "No se borró", text: error.message });
    setTemplates((ts) => ts.filter((t) => t.id !== cur.id));
    setTplId("");
  }

  const finalSheets = useMemo(() => (sheets ?? []).map((s) => applyLayout(s, layout[s.name] ? { cols: layout[s.name] } : undefined)), [sheets, layout]);

  async function download() {
    if (!sheets || stale) return;
    const out = finalSheets.filter((s) => s.head.length);
    if (!out.length) return void Swal.fire({ ...swal, icon: "info", title: "Elige al menos una columna" });
    setBusy(true);
    try {
      const rows = out.reduce((a, s) => a + s.rows.length, 0);
      const fl = filterDefs.filter((f) => filters[f.key]).map((f) => [f.label, f.type === "select" ? f.options?.find((o) => o[0] === filters[f.key])?.[1] ?? filters[f.key] : filters[f.key]] as [string, string]);
      const tpl = templates.find((t) => t.id === tplId);
      await downloadXlsx(`${def.key}-${access.slug}-${iso(new Date())}${def.usesRange ? `_${from}_a_${to}` : ""}.xlsx`, {
        sheets: out,
        meta: {
          company: access.storeName, title: def.title, subtitle: "Exportado desde RemHub · Importar y exportar", theme, summary,
          filters: [...fl, ...(def.usesRange ? [["Desde", dmy(from)], ["Hasta", dmy(to)]] as Array<[string, string]> : []), ...(tpl ? [["Plantilla", tpl.name]] as Array<[string, string]> : [])],
          kpis: def.kpis?.(out, sheets),
          notes: ["Para volver a importar: edita la hoja y súbela en RemHub. Las columnas «(solo lectura)» no se importan."],
        },
      });
      logExport(`datos.${def.key}`, rows, { filtros: filters, fotos: photos, plantilla: tpl?.name ?? null, columnas: Object.fromEntries(out.map((s) => [s.name, s.head.length])) });
      setStep(`✅ Descargado: ${rows.toLocaleString("es-CO")} filas.`);
    } finally {
      setBusy(false);
    }
  }

  const cols = layout[active] ?? [];
  const activeSheet = sheets?.find((s) => s.name === active);
  const preview = finalSheets.find((s) => s.name === active);
  const warn = activeSheet ? reimportWarning(activeSheet, { cols }, def.keyCols) : null;
  const setCols = (next: LayoutCol[]) => setLayout((l) => ({ ...l, [active]: next }));
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= cols.length) return; const n = [...cols]; [n[i], n[j]] = [n[j], n[i]]; setCols(n); };
  const tpl = templates.find((t) => t.id === tplId);
  const canEditTpl = Boolean(tpl && tpl.user_id === me);

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`Exportar ${def.title}`}>
      <div className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden border sm:rounded-3xl" style={{ ...card, background: "var(--t-bg-base)" }}>
        <header className="flex items-center gap-3 border-b px-4 py-3" style={{ borderColor: "var(--t-card-border)" }}>
          <h2 className="text-lg font-black">{def.icon} Exportar {def.title}</h2>
          <button type="button" onClick={onClose} className="ml-auto rounded-lg border px-3 py-1.5 text-sm font-semibold" style={{ borderColor: "var(--t-card-border)" }} aria-label="Cerrar">✕</button>
        </header>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {/* Plantillas */}
          <section className="flex flex-wrap items-center gap-2 rounded-2xl border p-3 text-sm" style={card}>
            <span className="font-bold">📐 Plantilla</span>
            {tplState === "missing" ? <span className="text-xs text-amber-500">Para guardar plantillas falta correr en Supabase la migración 20261354_plantillas_exportacion.sql. Lo demás funciona.</span> : (
              <>
                <select value={tplId} onChange={(e) => pickTemplate(e.target.value)} className="rounded-lg border px-2 py-1.5" style={sel} aria-label="Plantilla">
                  <option value="">Sin plantilla (todo como sale)</option>
                  {templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.shared ? " · compartida" : ""}{t.user_id !== me ? " (de otra persona)" : ""}</option>)}
                </select>
                {canEditTpl ? <button type="button" disabled={!sheets} onClick={() => void saveTemplate(false)} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ borderColor: "var(--t-card-border)" }}>💾 Actualizar</button> : null}
                <button type="button" disabled={!sheets} onClick={() => void saveTemplate(true)} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ borderColor: "var(--t-card-border)" }} title={sheets ? undefined : "Prepara primero para elegir las columnas"}>➕ Guardar como plantilla</button>
                {canEditTpl ? <button type="button" onClick={() => void deleteTemplate()} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-red-500" style={{ borderColor: "var(--t-card-border)" }}>🗑️</button> : null}
                {pending ? <span className="w-full text-xs" style={{ color: "var(--t-muted)" }}>La plantilla se aplica al preparar.</span> : null}
              </>
            )}
          </section>

          {/* 1. Qué sale */}
          <section className="space-y-2 rounded-2xl border p-3 text-sm" style={card}>
            <p className="font-bold">1. Qué registros salen</p>
            <div className="flex flex-wrap items-end gap-3">
              {filterDefs.map((f) => (
                <label key={f.key} className="text-xs font-semibold">{f.label}
                  {f.type === "select" ? (
                    <select value={filters[f.key] ?? ""} onChange={(e) => setFilters((c) => ({ ...c, [f.key]: e.target.value }))} className="mt-1 block max-w-[16rem] rounded-lg border px-2 py-1.5 text-sm" style={sel}>
                      {(f.options ?? []).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  ) : (
                    <input value={filters[f.key] ?? ""} onChange={(e) => setFilters((c) => ({ ...c, [f.key]: e.target.value }))} placeholder={f.placeholder} className="mt-1 block w-48 rounded-lg border px-2 py-1.5 text-sm" style={sel} />
                  )}
                </label>
              ))}
              {def.usesRange ? (
                <>
                  <label className="text-xs font-semibold">Desde<DateField value={from} onChange={setFrom} className="mt-1 w-40" ariaLabel="Desde" /></label>
                  <label className="text-xs font-semibold">Hasta<DateField value={to} onChange={setTo} className="mt-1 w-40" ariaLabel="Hasta" /></label>
                </>
              ) : null}
              {def.photos ? <label className="flex items-center gap-1.5 text-xs font-semibold"><input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} /> 🖼️ Con fotos (tarda más)</label> : null}
              {!filterDefs.length && !def.usesRange && !def.photos ? <span className="text-xs" style={{ color: "var(--t-muted)" }}>Sale todo lo que puedes ver.</span> : null}
              <button type="button" disabled={busy} onClick={() => void prepare()} className="ml-auto rounded-xl px-4 py-2 text-sm font-black disabled:opacity-50" style={{ background: "var(--t-cta)", color: "#0b0b0b" }}>
                {busy && !sheets ? "Preparando…" : sheets ? (stale ? "🔄 Volver a preparar" : "🔄 Preparar de nuevo") : "▶️ Preparar"}
              </button>
            </div>
            {stale ? <p className="text-xs text-amber-500">Cambiaste los filtros: vuelve a preparar para descargar con ellos.</p> : null}
            {step ? <p className="text-xs" style={{ color: "var(--t-muted)" }}>{step}</p> : null}
          </section>

          {/* 2. Columnas */}
          {sheets ? (
            <section className="space-y-2 rounded-2xl border p-3 text-sm" style={card}>
              <p className="font-bold">2. Columnas</p>
              {sheets.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  {sheets.map((s) => (
                    <button key={s.name} type="button" onClick={() => setActive(s.name)} className="rounded-full border px-3 py-1 text-xs font-bold"
                      style={active === s.name ? { background: "var(--t-cta)", color: "#0b0b0b", borderColor: "transparent" } : { borderColor: "var(--t-card-border)" }}>
                      {s.name} · {s.rows.length.toLocaleString("es-CO")}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span style={{ color: "var(--t-muted)" }}>Salen {cols.filter((c) => !c.hide).length} de {cols.length} columnas · {(activeSheet?.rows.length ?? 0).toLocaleString("es-CO")} filas</span>
                <button type="button" onClick={() => setCols(cols.map((c) => ({ ...c, hide: undefined })))} className="rounded-lg border px-2 py-1" style={{ borderColor: "var(--t-card-border)" }}>Todas</button>
                <button type="button" onClick={() => activeSheet && setCols(mergeColumns(activeSheet))} className="rounded-lg border px-2 py-1" style={{ borderColor: "var(--t-card-border)" }}>Como sale</button>
              </div>
              {warn ? <p className="text-xs text-amber-500">⚠️ {warn}</p> : null}
              <ol className="grid gap-1 sm:grid-cols-2">
                {cols.map((c, i) => (
                  <li key={c.src} className="flex items-center gap-1.5 rounded-lg border px-2 py-1" style={{ borderColor: "var(--t-card-border)", opacity: c.hide ? 0.5 : 1 }}>
                    <input type="checkbox" checked={!c.hide} onChange={() => setCols(cols.map((x, k) => (k === i ? { ...x, hide: x.hide ? undefined : true } : x)))} aria-label={`Incluir ${c.src}`} />
                    <input value={c.label ?? ""} placeholder={c.src} onChange={(e) => setCols(cols.map((x, k) => (k === i ? { ...x, label: e.target.value || undefined } : x)))} maxLength={60}
                      className="min-w-0 flex-1 rounded border px-1.5 py-0.5 text-xs" style={sel} aria-label={`Nombre de ${c.src}`} title={c.label ? `Original: ${c.src}` : "Escribe para cambiar el nombre"} />
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded px-1 text-xs disabled:opacity-30" aria-label="Subir">▲</button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === cols.length - 1} className="rounded px-1 text-xs disabled:opacity-30" aria-label="Bajar">▼</button>
                  </li>
                ))}
              </ol>
              {preview && preview.head.length ? (
                <div className="overflow-x-auto rounded-xl border" style={{ borderColor: "var(--t-card-border)" }}>
                  <table className="w-full text-xs">
                    <thead><tr>{preview.head.map((h) => <th key={h} className="whitespace-nowrap px-2 py-1 text-left font-bold" style={{ background: `#${XTHEMES[theme as keyof typeof XTHEMES]?.primary ?? "6D28D9"}`, color: "#fff" }}>{h}</th>)}</tr></thead>
                    <tbody>{preview.rows.slice(0, 5).map((r, k) => <tr key={k} className="border-t" style={{ borderColor: "var(--t-card-border)" }}>{r.map((v, j) => <td key={j} className="max-w-[14rem] truncate px-2 py-1">{show(v)}</td>)}</tr>)}</tbody>
                  </table>
                  <p className="px-2 py-1 text-[11px]" style={{ color: "var(--t-muted)" }}>Vista previa: las primeras 5 filas.</p>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* 3. Cómo se ve */}
          <section className="flex flex-wrap items-center gap-3 rounded-2xl border p-3 text-sm" style={card}>
            <p className="font-bold">3. Cómo se ve</p>
            <label className="flex items-center gap-2 text-xs font-semibold">Tema
              <select value={theme} onChange={(e) => setTheme(e.target.value)} className="rounded-lg border px-2 py-1.5 text-sm" style={sel}>
                {Object.entries(XTHEMES).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs font-semibold"><input type="checkbox" checked={summary} onChange={(e) => setSummary(e.target.checked)} /> Portada con resumen e indicadores</label>
          </section>
        </div>
        <footer className="flex flex-wrap items-center gap-2 border-t px-4 py-3" style={{ borderColor: "var(--t-card-border)" }}>
          <span className="text-xs" style={{ color: "var(--t-muted)" }}>Cada descarga queda en la auditoría.</span>
          <button type="button" onClick={onClose} className="ml-auto rounded-xl border px-4 py-2 text-sm font-semibold" style={{ borderColor: "var(--t-card-border)" }}>Cerrar</button>
          <button type="button" disabled={busy || !sheets || stale} onClick={() => void download()} className="rounded-xl px-4 py-2 text-sm font-black disabled:opacity-50" style={{ background: "var(--t-cta)", color: "#0b0b0b" }}>
            {busy && sheets ? "Armando…" : "⬇️ Descargar Excel"}
          </button>
        </footer>
      </div>
    </div>
  );
}
