"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ErrorBox, Skeleton } from "../fiscal/ui";
import { segBtn } from "./parts";

type Report = {
  ok: boolean;
  message?: string;
  total: number;
  points: Array<{ point: string; scans: number }>;
  rows: Array<{ product_id: string; name: string | null; sku: string | null; point: string; scans: number; last_at: string }>;
};

const pad = (n: number) => String(n).padStart(2, "0");
/** DD/MM/AAAA HH:MM (hora de Colombia, la del equipo). */
function when(iso: string) {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Cuántas veces los clientes escanean el QR inteligente de cada producto, por punto (20261357).
 * Solo conteos: RemHub no guarda quién escaneó. No cuenta robots ni vistas previas de enlaces.
 */
export default function ScanReport({ storeId }: { storeId: string }) {
  const [days, setDays] = useState(30);
  const [state, setState] = useState<{ days: number; report: Report | null; error: string | null } | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    void supabaseBrowser().rpc("erp_qr_scan_report", { p_store: storeId, p_days: days }).then(({ data, error }) => {
      if (!alive) return;
      if (error) {
        const missing = /Could not find the function|schema cache/i.test(error.message);
        setState({ days, report: null, error: missing ? "Falta correr la migración 20261357_qr_inteligente.sql en Supabase." : error.message });
        return;
      }
      const r = data as Report;
      setState({ days, report: r.ok ? r : null, error: r.ok ? null : r.message ?? "No se pudo cargar." });
    });
    return () => { alive = false; };
  }, [storeId, days, retry]);

  const loading = !state || state.days !== days;
  const r = state?.report ?? null;

  return (
    <section className="space-y-3">
      <p className="text-xs" style={{ color: "var(--t-muted)" }}>
        Cuántas veces los clientes escanean el <b>QR inteligente</b> de las etiquetas, por producto y punto. Solo se cuenta: RemHub no guarda quién lo escaneó. No cuentan los robots ni las vistas previas de enlaces, y tampoco el lector de RemHub (ese lee el código sin abrir la página).
      </p>
      <div className="flex flex-wrap gap-1.5">
        {[7, 30, 90].map((d) => (
          <button key={d} type="button" onClick={() => setDays(d)} className="h-9 rounded-xl border px-3 text-xs font-bold" style={segBtn(days === d)}>Últimos {d} días</button>
        ))}
      </div>
      {loading ? <Skeleton rows={4} /> : state?.error ? <ErrorBox message={state.error} onRetry={() => setRetry((n) => n + 1)} /> : r ? (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="rounded-2xl border px-4 py-2" style={{ borderColor: "var(--t-card-border)" }}>
              <p className="text-[11px] font-bold" style={{ color: "var(--t-muted)" }}>Escaneos</p>
              <p className="text-xl font-black tabular-nums">{Number(r.total).toLocaleString("es-CO")}</p>
            </div>
            {r.points.map((p) => (
              <div key={p.point} className="rounded-2xl border px-4 py-2" style={{ borderColor: "var(--t-card-border)" }}>
                <p className="text-[11px] font-bold" style={{ color: "var(--t-muted)" }}>{p.point}</p>
                <p className="text-xl font-black tabular-nums">{Number(p.scans).toLocaleString("es-CO")}</p>
              </div>
            ))}
          </div>
          {!r.rows.length ? (
            <p className="rounded-xl border border-dashed p-4 text-center text-sm" style={{ borderColor: "var(--t-card-border)", color: "var(--t-muted)" }}>
              Todavía nadie ha escaneado un QR inteligente en estos días. Imprime etiquetas con la plantilla «QR inteligente».
            </p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border" style={{ borderColor: "var(--t-card-border)" }}>
              <table className="rt w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase" style={{ color: "var(--t-muted)" }}>
                    <th className="px-3 py-2">Producto</th><th className="px-3 py-2">Punto</th><th className="px-3 py-2 text-right">Escaneos</th><th className="px-3 py-2">Último</th>
                  </tr>
                </thead>
                <tbody>
                  {r.rows.map((x) => (
                    <tr key={`${x.product_id}:${x.point}`} className="border-t" style={{ borderColor: "var(--t-card-border)" }}>
                      <td className="px-3 py-2"><span className="font-bold">{x.name ?? "Producto eliminado"}</span>{x.sku ? <span className="ml-1 font-mono text-xs" style={{ color: "var(--t-muted)" }}>{x.sku}</span> : null}</td>
                      <td className="px-3 py-2">{x.point}</td>
                      <td className="px-3 py-2 text-right font-black tabular-nums">{Number(x.scans).toLocaleString("es-CO")}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums" style={{ color: "var(--t-muted)" }}>{when(x.last_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
