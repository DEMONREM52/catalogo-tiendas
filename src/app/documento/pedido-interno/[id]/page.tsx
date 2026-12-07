"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { getDashboardStore } from "@/lib/store-utils";
import { useListPricesState } from "@/lib/print/list-prices";
import { exportTable } from "@/lib/data/export-file";
import { MovementDocument, PrintToolbar, type DocSignature } from "@/components/print/MovementDocument";
import { SR_STATUS, type SrDetail } from "@/app/dashboard/pedidos/internos/types";
import { SIGN_STEPS } from "@/app/dashboard/pedidos/internos/RequestSignatures";

const dt = (v: string | null | undefined) => (v ? new Date(v).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" }) : "");

type PricePoint = { point_id: string; name: string; role: "recibe" | "despacha" | "otro" };
type PointPrices = Map<string, [number, number, number, number, number]>;
const LEVELS = [1, 2, 3, 4, 5] as const;

/**
 * Hoja imprimible de un pedido interno (con sesión): qué se pidió, qué se envió, qué llegó, precios y firmas.
 * Desde 20261362 (pedido del usuario 07/12/2026) la lista se personaliza: precios de cualquier punto (el que
 * recibe, el que despacha u otro con acceso), el nivel de precio (1 a 5) y un segundo precio, qué columnas salen,
 * y se descarga en Excel. ?punto=<id>&precio=<1-5> llega desde «Imprimir lista» del pedido.
 */
export default function RequestPrintPage() {
  return <Suspense fallback={null}><RequestPrint /></Suspense>;
}

function RequestPrint() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const [data, setData] = useState<SrDetail | null>(null);
  const [store, setStore] = useState<{ name: string; logo_url: string | null } | null>(null);
  const [error, setError] = useState("");
  const [format, setFormat] = useState<"carta" | "tirilla">(search.get("formato") === "tirilla" ? "tirilla" : "carta");
  const [showPrices, setShowPrices] = useState(search.get("precios") !== "0");
  const [showRetail, setShowRetail] = useState(false);
  const [showImages, setShowImages] = useState(search.get("fotos") !== "0");
  const [showSku, setShowSku] = useState(true);
  const [showSignatures, setShowSignatures] = useState(true);
  const [showExtra, setShowExtra] = useState(true);
  // Precios de un punto: "" = los de siempre (precio general por mayor y detal).
  const [point, setPoint] = useState(search.get("punto") ?? "");
  const levelParam = Number(search.get("precio"));
  const [level, setLevel] = useState<number>(LEVELS.includes(levelParam as 1) ? levelParam : 2);
  const [level2, setLevel2] = useState<number>(0);
  const [points, setPoints] = useState<{ list: PricePoint[]; error: string | null } | null>(null);
  const [pointPrices, setPointPrices] = useState<{ point: string; prices: PointPrices | null; error: string | null } | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    void (async () => {
      const { data: session } = await supabaseBrowser().auth.getSession();
      if (!session.session) return setError("Inicia sesión en la tienda para imprimir este pedido.");
      const [{ data: res, error: err }, access, pts] = await Promise.all([
        supabaseBrowser().rpc("erp_stock_request_detail", { p_request: id }),
        getDashboardStore().catch(() => null),
        supabaseBrowser().rpc("erp_sr_price_points", { p_request: id }),
      ]);
      if (err || !res) return setError(err?.message ?? "No se encontró el pedido.");
      setData(res as SrDetail);
      if (access?.store) setStore({ name: access.store.name, logo_url: access.store.logo_url });
      setPoints(pts.error
        ? { list: [], error: /Could not find the function|schema cache/i.test(pts.error.message) ? "Para elegir los precios de cada punto, ejecuta en Supabase la migración 20261362_pedido_lista_precios_punto.sql." : pts.error.message }
        : { list: (pts.data ?? []) as PricePoint[], error: null });
    })();
  }, [id]);

  // Precios del punto elegido (solo los productos de este pedido; la base revisa que puedas verlos).
  useEffect(() => {
    if (!point) return;
    let alive = true;
    void supabaseBrowser().rpc("erp_sr_point_prices", { p_request: id, p_point: point }).then(({ data: rows, error: e }) => {
      if (!alive) return;
      if (e) return setPointPrices({ point, prices: null, error: e.message });
      const map: PointPrices = new Map();
      for (const x of (rows ?? []) as Array<{ product_id: string; price_1: number; price_2: number; price_3: number; price_4: number; price_5: number }>) {
        map.set(x.product_id, [Number(x.price_1 ?? 0), Number(x.price_2 ?? 0), Number(x.price_3 ?? 0), Number(x.price_4 ?? 0), Number(x.price_5 ?? 0)]);
      }
      setPointPrices({ point, prices: map, error: null });
    });
    return () => { alive = false; };
  }, [id, point]);

  const { prices, reason: pricesReason } = useListPricesState(data?.items.map((i) => i.product_id) ?? []);

  useEffect(() => {
    if (!data || search.get("auto") !== "1") return;
    const t = window.setTimeout(() => window.print(), 600);
    return () => window.clearTimeout(t);
  }, [data, prices, search]);

  if (error) return <p style={{ padding: 32, textAlign: "center", fontFamily: "system-ui" }}>🔒 {error}</p>;
  if (!data) return <p style={{ padding: 32, textAlign: "center", fontFamily: "system-ui" }}>Preparando el documento…</p>;

  const r = data.request;
  const sent = data.items.some((i) => i.qty_approved !== null);
  const received = data.items.some((i) => i.qty_received !== null);
  const signed = new Map((data.signatures ?? []).map((s) => [s.step, s]));
  const signatures: DocSignature[] = SIGN_STEPS.map((s) => {
    const sig = signed.get(s.key);
    return { title: s.title, who: s.who, name: sig?.signer_name, doc: sig?.signer_doc, image: sig?.signature, at: sig?.signed_at };
  });
  const extraLabels = sent && showExtra ? ["Pidió", ...(received ? ["Recibido"] : [])] : [];

  // Con punto elegido: sus precios en el nivel elegido (y el segundo, si se pidió). Sin punto: los de siempre.
  const pointName = points?.list.find((x) => x.point_id === point)?.name ?? "";
  const usePoint = Boolean(point && pointPrices?.point === point && pointPrices.prices);
  const pp = usePoint ? pointPrices!.prices! : null;
  const priceOf = (productId: string, lvl: number) => pp?.get(productId)?.[lvl - 1] ?? null;
  const priceLabel = usePoint ? `Precio ${level} ${pointName}` : undefined;
  const retailLabel = usePoint && level2 ? `Precio ${level2} ${pointName}` : undefined;
  const pricesShown = usePoint ? showPrices : Boolean(prices) && showPrices;
  const retailShown = usePoint ? level2 > 0 : showRetail;

  const items = data.items.map((i) => ({
    key: i.id, name: i.name, sku: i.sku ?? prices?.get(i.product_id)?.sku ?? null,
    qty: sent ? i.qty_approved ?? 0 : i.qty_requested,
    extra: sent && showExtra ? [i.qty_requested, ...(received ? [i.qty_received] : [])] : [],
    price2: usePoint ? priceOf(i.product_id, level) : prices?.get(i.product_id)?.price2 ?? null,
    price3: usePoint ? (level2 ? priceOf(i.product_id, level2) : null) : prices?.get(i.product_id)?.price3 ?? null,
    image: i.image_url ?? null,
  }));

  async function downloadExcel() {
    if (exporting) return;
    setExporting(true);
    try {
      const qtyLabel = sent ? "Enviado" : "Pedido";
      const p1 = priceLabel ?? "Precio por mayor";
      const p2 = retailShown ? retailLabel ?? "Precio detal" : null;
      const head = ["#", "Producto", ...(showSku ? ["Referencia"] : []), ...extraLabels, qtyLabel, ...(pricesShown ? [p1, ...(p2 ? [p2] : []), "Subtotal"] : [])];
      const rows = items.map((i, k) => [
        k + 1, i.name, ...(showSku ? [i.sku ?? ""] : []), ...(i.extra ?? []), i.qty,
        ...(pricesShown ? [i.price2 ?? null, ...(p2 ? [i.price3 ?? null] : []), i.price2 ? i.qty * i.price2 : null] : []),
      ]);
      const money = { type: "money" as const };
      const columns = head.map((h) => (pricesShown && (h === p1 || h === p2 || h === "Subtotal") ? money : h === "Referencia" ? { type: "code" as const } : undefined));
      await exportTable(`Pedido interno ${r.number}${usePoint ? ` - ${pointName}` : ""}`, {
        title: `Pedido interno #${r.number}`, head, rows, columns, company: store?.name,
        filters: [["Despacha", r.to_name], ["Pidió / recibe", r.from_name], ...(usePoint ? [["Precios de", `${pointName} (precio ${level}${level2 ? ` y ${level2}` : ""})`] as [string, string]] : [])],
      });
    } finally {
      setExporting(false);
    }
  }

  const bar = { border: "1px solid #ccc", borderRadius: 999, padding: "6px 10px", fontSize: 13, fontWeight: 700, background: "#fff", color: "#111" } as const;
  const chip = (on: boolean) => ({ ...bar, cursor: "pointer", background: on ? "#111" : "#fff", color: on ? "#fff" : "#111" });

  return (
    <div style={{ minHeight: "100vh", background: "#e5e7eb" }}>
      <PrintToolbar format={format} onFormat={setFormat} showPrices={showPrices} onShowPrices={setShowPrices} pricesAvailable={usePoint || Boolean(prices)} pricesReason={pricesReason}
        showRetail={showRetail} onShowRetail={setShowRetail} backHref={`/dashboard/pedidos?tab=internos&pedido=${r.id}`} showImages={showImages} onShowImages={setShowImages} />
      {/* Personalizar la lista: de qué punto son los precios, cuáles, qué columnas, y Excel. */}
      <div className="no-print" style={{ background: "#fafafa", borderBottom: "1px solid #ddd", padding: "8px 12px", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "center", fontFamily: "system-ui" }}>
        <label style={{ fontSize: 13, fontWeight: 700 }}>
          Precios de{" "}
          <select value={point} onChange={(e) => setPoint(e.target.value)} style={bar} aria-label="Precios de qué punto">
            <option value="">General (por mayor y detal)</option>
            {(points?.list ?? []).map((x) => (
              <option key={x.point_id} value={x.point_id}>{x.name}{x.role === "recibe" ? " (recibe)" : x.role === "despacha" ? " (despacha)" : ""}</option>
            ))}
          </select>
        </label>
        {point ? (
          <>
            <label style={{ fontSize: 13, fontWeight: 700 }}>
              Precio{" "}
              <select value={level} onChange={(e) => setLevel(Number(e.target.value))} style={bar} aria-label="Nivel de precio">
                {LEVELS.map((l) => <option key={l} value={l}>Precio {l}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 13, fontWeight: 700 }}>
              y también{" "}
              <select value={level2} onChange={(e) => setLevel2(Number(e.target.value))} style={bar} aria-label="Segundo precio">
                <option value={0}>nada más</option>
                {LEVELS.filter((l) => l !== level).map((l) => <option key={l} value={l}>Precio {l}</option>)}
              </select>
            </label>
          </>
        ) : null}
        <button type="button" style={chip(showSku)} onClick={() => setShowSku((v) => !v)}>{showSku ? "✓ " : ""}Referencia</button>
        {sent ? <button type="button" style={chip(showExtra)} onClick={() => setShowExtra((v) => !v)}>{showExtra ? "✓ " : ""}Pidió / recibido</button> : null}
        <button type="button" style={chip(showSignatures)} onClick={() => setShowSignatures((v) => !v)}>{showSignatures ? "✓ " : ""}Firmas</button>
        <button type="button" style={{ ...bar, cursor: "pointer", background: "#16a34a", borderColor: "#16a34a", color: "#fff" }} onClick={() => void downloadExcel()} disabled={exporting}>
          {exporting ? "Preparando…" : "⬇️ Descargar Excel"}
        </button>
        {points?.error ? <span style={{ fontSize: 12.5, color: "#b45309", fontWeight: 700 }}>⚠️ {points.error}</span> : null}
        {point && pointPrices?.point === point && pointPrices.error ? <span style={{ fontSize: 12.5, color: "#b45309", fontWeight: 700 }}>⚠️ {pointPrices.error}</span> : null}
        {point && pointPrices?.point !== point ? <span style={{ fontSize: 12.5, color: "#555" }}>Cargando precios…</span> : null}
      </div>
      <div style={{ padding: "16px 0" }}>
        <MovementDocument
          kind="Pedido interno"
          number={r.number}
          status={`${SR_STATUS[r.status]?.short ?? r.status}${r.priority === "urgent" ? " · URGENTE" : ""}`}
          store={store}
          // La mercancía sale de quien atiende y llega a quien pidió.
          fromLabel="Despacha"
          from={{ name: r.to_name }}
          toLabel="Pidió / recibe"
          to={{ name: r.from_name }}
          meta={[
            ["Fecha", dt(r.created_at)],
            ["Pidió", r.requested_by_name ?? ""],
            ["Atendió", r.handled_by_name ?? ""],
            ["Para el", r.needed_by ? new Date(`${r.needed_by}T12:00:00`).toLocaleDateString("es-CO") : ""],
            ["Traslado", data.transfer ? `#${data.transfer.number}` : ""],
            ["Transporta", data.transfer?.carrier_name ?? ""],
          ]}
          qtyLabel={sent ? "Enviado" : "Pedido"}
          extraLabels={extraLabels}
          items={items}
          showImages={showImages}
          showPrices={pricesShown}
          showRetail={retailShown}
          priceLabel={priceLabel}
          retailLabel={retailLabel}
          subtitle={usePoint && pricesShown ? `Precios de ${pointName}` : undefined}
          showSku={showSku}
          showSignatures={showSignatures}
          notes={[["Nota del pedido", r.note ?? ""], ["Motivo de cierre", r.close_reason ?? ""]]}
          signatures={signatures}
          qrUrl={data.transfer?.track_token && typeof window !== "undefined" ? `${window.location.origin}/traslado/${data.transfer.track_token}` : null}
          format={format}
        />
      </div>
    </div>
  );
}
