"use client";

import { useEffect, useMemo, useState } from "react";
import Swal from "@/lib/swal";
import { Hash, Loader2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Sheet } from "@/components/forms/Sheet";
import { PREFIX_RE, cleanPrefix, codesSetup, forgetAutoCodes, loadAutoCodes, type CodesPreview } from "@/lib/products/auto-codes";
import { swalTheme } from "../rentabilidad/shared";

type Cat = { id: string; name: string; prefix: string };

const inputCls = "h-10 w-full rounded-xl border px-3 text-sm uppercase outline-none";
const inputStyle = { borderColor: "var(--t-card-border)", background: "var(--t-card-bg)", color: "var(--t-text)" };

/**
 * Códigos automáticos (20261355): el código de cada producto = PREFIJO + N.º interno. Prefijo de la
 * tienda, por categoría o propio de un producto (este último en la ficha del producto). Primero se ve
 * qué cambia; los códigos escritos a mano pasan al código de barras o quedan como anteriores.
 */
export function AutoCodesSheet({ storeId, onClose, onChanged }: { storeId: string; onClose: () => void; onChanged: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const [wasEnabled, setWasEnabled] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [prefix, setPrefix] = useState("");
  const [cats, setCats] = useState<Cat[]>([]);
  const [initialCats, setInitialCats] = useState<Record<string, string>>({});
  const [previewed, setPreviewed] = useState<{ sig: string; data: CodesPreview } | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const s = await loadAutoCodes(storeId, true);
      const sb = supabaseBrowser();
      let res = await sb.from("product_categories").select("id,name,code_prefix").eq("store_id", storeId).order("name");
      if (res.error) res = (await sb.from("product_categories").select("id,name").eq("store_id", storeId).order("name")) as typeof res;
      if (!alive) return;
      const list = ((res.data ?? []) as Array<{ id: string; name: string; code_prefix?: string | null }>).map((c) => ({ id: c.id, name: c.name, prefix: c.code_prefix ?? "" }));
      setCats(list);
      setInitialCats(Object.fromEntries(list.map((c) => [c.id, c.prefix])));
      setWasEnabled(s.enabled);
      // Quien abre esta ventana viene a usarlos: la casilla empieza marcada.
      setEnabled(true);
      setPrefix(s.prefix ?? "");
      setLoaded(true);
    })();
    return () => { alive = false; };
  }, [storeId]);

  // Solo se mandan las categorías que cambiaron.
  const changedCats = useMemo(() => cats.filter((c) => (initialCats[c.id] ?? "") !== c.prefix).map((c) => ({ id: c.id, prefix: c.prefix })), [cats, initialCats]);
  const badPrefix = (prefix && !PREFIX_RE.test(prefix)) || cats.some((c) => c.prefix && !PREFIX_RE.test(c.prefix));

  // La vista previa vale solo para la configuración con que se pidió.
  const sig = JSON.stringify([enabled, prefix, changedCats]);
  const preview = previewed && previewed.sig === sig ? previewed.data : null;

  async function runPreview(): Promise<CodesPreview | null> {
    setBusy("preview");
    setError(null);
    try {
      const r = await codesSetup(storeId, { enabled, prefix, categories: changedCats, apply: false });
      if (!r.ok) { setError(r.message ?? "No se pudo revisar."); return null; }
      setPreviewed({ sig, data: r });
      return r;
    } finally {
      setBusy(null);
    }
  }

  async function apply() {
    // «Aplicar» sin haber mirado antes: primero revisa (la confirmación muestra cuántos cambian).
    const preview = (previewed && previewed.sig === sig ? previewed.data : null) ?? (await runPreview());
    if (!preview?.ok) return;
    const text = enabled
      ? `<p style="font-size:14px">${preview.change ?? 0} producto${preview.change === 1 ? "" : "s"} toman su código automático.`
        + `${preview.to_barcode ? ` ${preview.to_barcode} código${preview.to_barcode === 1 ? "" : "s"} escrito${preview.to_barcode === 1 ? "" : "s"} a mano pasan al <b>código de barras</b>.` : ""}`
        + `${preview.to_legacy ? ` ${preview.to_legacy} quedan como <b>código anterior</b> (ya tenían código de barras).` : ""}`
        + ` Las etiquetas ya impresas se siguen encontrando con la casilla «Código». Desde ahora nadie edita el código.</p>`
      : `<p style="font-size:14px">Los códigos quedan como están y se vuelven a poder editar a mano.</p>`;
    const ok = await Swal.fire({ ...swalTheme, icon: "question", title: enabled ? "¿Activar los códigos automáticos?" : "¿Apagar los códigos automáticos?", html: text, showCancelButton: true, confirmButtonText: enabled ? "Sí, activar" : "Sí, apagar", cancelButtonText: "Volver" });
    if (!ok.isConfirmed) return;
    setBusy("apply");
    setError(null);
    try {
      const key = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
      const r = await codesSetup(storeId, { enabled, prefix, categories: changedCats, apply: true, key });
      if (!r.ok) { setError(r.message ?? "No se pudo guardar."); return; }
      forgetAutoCodes(storeId);
      onChanged();
      await Swal.fire({ ...swalTheme, icon: "success", title: enabled ? "Códigos automáticos activos" : "Códigos automáticos apagados", text: enabled ? `${r.change ?? 0} producto${r.change === 1 ? "" : "s"} con su código nuevo.` : undefined });
      onClose();
    } finally {
      setBusy(null);
    }
  }

  const example = (p: string) => `${p || ""}1359`;

  return (
    <Sheet title="Códigos automáticos" icon={<Hash size={18} />} onClose={onClose} wide
      subtitle="El código de cada producto lo arma el sistema: PREFIJO + su N.º interno (fijo, nunca cambia). Nadie lo edita; quien quiera otro código lo pone en «Código de barras»."
      footer={<>
        <span className="flex-1 text-xs" style={{ color: "var(--t-muted)" }}>
          {busy === "apply" ? "Guardando… no cierres esta ventana." : preview ? "Revisa la lista y aplica." : badPrefix ? "El prefijo lleva solo letras, de 1 a 5." : "Antes de guardar te muestra cuántos productos cambian."}
        </span>
        <button type="button" disabled={!loaded || !!busy || badPrefix} onClick={() => void runPreview()}
          className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold disabled:opacity-40" style={{ borderColor: "var(--t-card-border)" }}>
          {busy === "preview" ? <Loader2 size={15} className="animate-spin" /> : null} Ver qué cambia
        </button>
        <button type="button" disabled={!loaded || !!busy || badPrefix} onClick={() => void apply()}
          className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-white shadow-lg disabled:opacity-40" style={{ background: "var(--t-cta, var(--t-accent))" }}>
          {busy === "apply" ? <Loader2 size={15} className="animate-spin" /> : null} {enabled ? "Aplicar" : "Apagar"}
        </button>
      </>}>
      {!loaded ? <p className="text-sm" style={{ color: "var(--t-muted)" }}>Cargando…</p> : (
        <div className="space-y-4">
          <label className="flex items-start gap-3 rounded-2xl border p-3" style={{ borderColor: "var(--t-card-border)" }}>
            <input type="checkbox" className="mt-1 h-5 w-5" style={{ minHeight: 0, padding: 0 }} checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span className="text-sm">
              <b>Usar códigos automáticos en esta tienda</b>
              <span className="block text-xs" style={{ color: "var(--t-muted)" }}>
                {wasEnabled ? "Están activos. Si los apagas, los códigos quedan como están y se vuelven a poder editar." : "Hoy cada producto tiene el código que alguien escribió (o su número)."}
              </span>
            </span>
          </label>

          {enabled ? (
            <>
              <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:items-end">
                <label className="text-xs font-bold">Prefijo de la tienda
                  <input className={`${inputCls} mt-1`} style={inputStyle} value={prefix} maxLength={5} placeholder="Ej: RV" onChange={(e) => setPrefix(cleanPrefix(e.target.value))} />
                </label>
                <p className="text-xs" style={{ color: "var(--t-muted)" }}>
                  Solo letras, de 1 a 5. El producto #1359 queda <b className="font-mono">{example(prefix)}</b>. Vacío: solo el número (<b className="font-mono">1359</b>).
                </p>
              </div>

              <details className="rounded-2xl border p-3" style={{ borderColor: "var(--t-card-border)" }} open={cats.some((c) => c.prefix)}>
                <summary className="cursor-pointer text-sm font-bold">Prefijo por categoría (opcional)</summary>
                <p className="mt-1 text-xs" style={{ color: "var(--t-muted)" }}>Manda sobre el de la tienda para los productos cuya categoría principal sea esa. El prefijo propio de un producto se pone en su ficha.</p>
                <ul className="mt-2 grid max-h-64 gap-1.5 overflow-auto pr-1 sm:grid-cols-2">
                  {cats.map((c) => (
                    <li key={c.id} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span>
                      <input className="h-9 w-24 rounded-lg border px-2 text-sm uppercase outline-none" style={inputStyle} value={c.prefix} maxLength={5} placeholder={prefix || "—"}
                        onChange={(e) => setCats((cur) => cur.map((x) => (x.id === c.id ? { ...x, prefix: cleanPrefix(e.target.value) } : x)))} aria-label={`Prefijo de ${c.name}`} />
                    </li>
                  ))}
                  {!cats.length ? <li className="text-xs" style={{ color: "var(--t-muted)" }}>No hay categorías.</li> : null}
                </ul>
              </details>
            </>
          ) : null}

          {error ? <p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">{error}</p> : null}

          {preview?.ok && enabled ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="Productos" value={preview.total ?? 0} />
                <Stat label="Cambian de código" value={preview.change ?? 0} />
                <Stat label="Su código va a barras" value={preview.to_barcode ?? 0} />
                <Stat label="Quedan como anteriores" value={preview.to_legacy ?? 0} />
              </div>
              {preview.samples?.length ? (
                <div className="overflow-auto rounded-2xl border" style={{ borderColor: "var(--t-card-border)" }}>
                  <table className="rt w-full text-xs">
                    <thead><tr className="text-left" style={{ color: "var(--t-muted)" }}><th className="p-2">Producto</th><th className="p-2">Antes</th><th className="p-2">Ahora</th><th className="p-2">El de antes</th></tr></thead>
                    <tbody>
                      {preview.samples.map((s) => (
                        <tr key={s.no} className="border-t" style={{ borderColor: "var(--t-card-border)" }}>
                          <td className="p-2">{s.name} <span style={{ color: "var(--t-muted)" }}>#{s.no}</span></td>
                          <td className="p-2 font-mono">{s.before ?? "—"}</td>
                          <td className="p-2 font-mono font-bold">{s.after}</td>
                          <td className="p-2">{s.kept === "barcode" ? "📊 Código de barras" : s.kept === "legacy" ? "🗂️ Código anterior" : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {(preview.change ?? 0) > preview.samples.length ? <p className="p-2 text-[11px]" style={{ color: "var(--t-muted)" }}>…y {(preview.change ?? 0) - preview.samples.length} más.</p> : null}
                </div>
              ) : <p className="text-sm" style={{ color: "var(--t-muted)" }}>Ningún producto cambia de código.</p>}
            </div>
          ) : preview?.ok && !enabled ? (
            <p className="rounded-2xl border p-3 text-sm" style={{ borderColor: "var(--t-card-border)" }}>Al apagarlos, los códigos quedan como están y se vuelven a poder editar a mano.</p>
          ) : null}
        </div>
      )}
    </Sheet>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border p-2 text-center" style={{ borderColor: "var(--t-card-border)" }}>
      <p className="text-lg font-black">{value.toLocaleString("es-CO")}</p>
      <p className="text-[11px]" style={{ color: "var(--t-muted)" }}>{label}</p>
    </div>
  );
}
