"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Swal from "@/lib/swal";
import { supabaseBrowser } from "@/lib/supabase/client";
import { UPD_FIELDS } from "@/lib/data/product-update";

/**
 * Historial de Data Studio: cada actualización masiva de productos por Excel (erp_product_bulk_runs, 20261353), con
 * quién, cuándo, el archivo y lo que pasó; de cada una se baja el antes → después en Excel (para revisar o deshacer a
 * mano). Las descargas y todo lo demás quedan en Auditoría.
 */

type Access = { storeId: string; storeName: string; can: (p: string) => boolean };
type Run = { id: string; created_at: string; file_name: string | null; updated: number; user_id: string | null; result: { same?: number; conflicts?: unknown[]; errors?: unknown[]; fields?: string[] } | null };
type Change = { id: string; name?: string; before: Record<string, unknown>; after: Record<string, unknown> };

const card = { borderColor: "var(--t-card-border)", background: "color-mix(in oklab, var(--t-card-bg) 92%, transparent)" };
const swal = { background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6" } as const;
const FIELD: Record<string, string> = {
  name: "Nombre", barcode: "Código de barras", category_id: "Categoría", description: "Descripción",
  ...Object.fromEntries(UPD_FIELDS.filter((f) => /^p[1-5]$/.test(f.key)).map((f) => [`price_${f.key.slice(1)}`, f.label])),
};
const when = (iso: string) => new Date(iso).toLocaleString("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function HistoryPanel({ access }: { access: Access }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [state, setState] = useState<"ok" | "missing" | "denied">("ok");
  const [names, setNames] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    void (async () => {
      const sb = supabaseBrowser();
      const [r, u, s] = await Promise.all([
        sb.from("erp_product_bulk_runs").select("id,created_at,file_name,updated,user_id,result").eq("store_id", access.storeId).order("created_at", { ascending: false }).limit(50),
        sb.from("store_users").select("user_id,display_name,username").eq("store_id", access.storeId),
        sb.from("stores").select("owner_id").eq("id", access.storeId).maybeSingle(),
      ]);
      if (r.error) { setState(/erp_product_bulk_runs|schema cache|does not exist/i.test(r.error.message) ? "missing" : "denied"); setRuns([]); return; }
      const m = new Map<string, string>();
      for (const x of (u.data ?? []) as Array<{ user_id: string; display_name: string | null; username: string | null }>) m.set(x.user_id, x.display_name || x.username || "Usuario");
      const owner = (s.data as { owner_id?: string } | null)?.owner_id;
      if (owner) m.set(owner, "Dueño");
      setNames(m);
      setRuns((r.data ?? []) as Run[]);
    })();
  }, [access.storeId]);

  async function download(run: Run) {
    const { data, error } = await supabaseBrowser().from("erp_product_bulk_runs").select("changes").eq("id", run.id).maybeSingle();
    if (error || !data) return void Swal.fire({ ...swal, icon: "error", title: "No se pudo bajar", text: error?.message ?? "No está" });
    const changes = ((data as { changes: Change[] }).changes ?? []);
    const { data: cats } = await supabaseBrowser().from("product_categories").select("id,name").eq("store_id", access.storeId).range(0, 4999);
    const cat = new Map(((cats ?? []) as Array<{ id: string; name: string }>).map((c) => [c.id, c.name]));
    const show = (k: string, v: unknown) => (v === null || v === undefined || v === "" ? "(vacío)" : k === "category_id" ? cat.get(String(v)) ?? String(v) : typeof v === "number" ? v : String(v));
    const rows = changes.flatMap((c) => Object.keys(c.after ?? {}).map((k) => [c.name ?? "", FIELD[k] ?? k, show(k, c.before?.[k]), show(k, c.after?.[k]), c.id]));
    const { downloadXlsx } = await import("@/lib/data/xlsx");
    await downloadXlsx(`cambios-productos-${run.created_at.slice(0, 10)}.xlsx`, {
      meta: { company: access.storeName, title: "Actualización de productos por Excel", subtitle: "Lo que cambió, campo por campo",
        filters: [["Fecha", when(run.created_at)], ["Archivo", run.file_name ?? ""], ["Quién", names.get(run.user_id ?? "") ?? "—"]],
        kpis: [{ label: "Productos actualizados", value: run.updated, type: "int" }, { label: "Campos cambiados", value: rows.length, type: "int" }],
        notes: ["Para deshacer: copia la columna «Antes» sobre el Excel de productos y vuelve a subirlo en Productos → Importar (verás el antes y el después otra vez)."] },
      sheets: [{ name: "Cambios", head: ["Producto", "Campo", "Antes", "Después", "ID RemHub"], rows, columns: [undefined, undefined, undefined, undefined, { type: "code" }] }],
    });
  }

  if (!runs) return <p className="rounded-2xl border p-4 text-sm" style={card}>Cargando…</p>;
  return (
    <section className="space-y-3">
      <div className="rounded-2xl border p-4 text-sm" style={card}>
        <p className="font-black">🕘 Actualizaciones de productos por Excel</p>
        <p className="text-xs" style={{ color: "var(--t-muted)" }}>Las últimas 50. Las descargas y todo lo demás quedan en <Link prefetch={false} href="/dashboard/auditoria" className="underline">Auditoría</Link>.</p>
      </div>
      {state === "missing" ? <p className="rounded-2xl border p-4 text-sm text-amber-500" style={card}>Falta correr en Supabase la migración 20261353_actualizar_productos_excel.sql.</p> : null}
      {state === "denied" ? <p className="rounded-2xl border p-4 text-sm" style={card}>Para ver el historial necesitas el permiso <b>Importar productos</b>.</p> : null}
      {state === "ok" && !runs.length ? <p className="rounded-2xl border p-4 text-sm" style={card}>Todavía no hay actualizaciones por Excel.</p> : null}
      {runs.length ? (
        <div className="overflow-x-auto rounded-2xl border" style={card}>
          <table className="rt w-full min-w-[620px] text-sm">
            <thead><tr className="text-left text-[11px] uppercase" style={{ color: "var(--t-muted)" }}>
              <th className="p-2">Cuándo</th><th className="p-2">Quién</th><th className="p-2">Archivo</th><th className="p-2">Qué pasó</th><th className="p-2" />
            </tr></thead>
            <tbody>
              {runs.map((r) => {
                const conflicts = r.result?.conflicts?.length ?? 0, errors = r.result?.errors?.length ?? 0;
                return (
                  <tr key={r.id} className="border-t" style={{ borderColor: "var(--t-card-border)" }}>
                    <td className="p-2 whitespace-nowrap">{when(r.created_at)}</td>
                    <td className="p-2">{names.get(r.user_id ?? "") ?? "—"}</td>
                    <td className="p-2 max-w-[14rem] truncate" title={r.file_name ?? ""}>{r.file_name || "—"}</td>
                    <td className="p-2 text-xs">
                      <b>{r.updated}</b> actualizado(s){r.result?.same ? ` · ${r.result.same} ya estaban así` : ""}
                      {conflicts ? <span className="text-amber-500"> · {conflicts} cambiaron mientras tanto</span> : null}
                      {errors ? <span className="text-red-500"> · {errors} con error</span> : null}
                      {r.result?.fields?.length ? <span className="block" style={{ color: "var(--t-muted)" }}>{r.result.fields.map((f) => FIELD[f] ?? f).join(", ")}</span> : null}
                    </td>
                    <td className="p-2 text-right">{r.updated ? <button type="button" onClick={() => void download(r)} className="rounded-lg border px-2.5 py-1 text-xs font-semibold" style={{ borderColor: "var(--t-card-border)" }}>⬇️ Antes y después</button> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
