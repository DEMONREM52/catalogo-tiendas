"use client";
/* eslint-disable @next/next/no-img-element */

import { Suspense, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { getDashboardStore } from "@/lib/store-utils";
import { qrMatrix, qrPath } from "@/lib/labels/codes";
import { SR_STATUS, type SrDetail, type SrItem } from "@/app/dashboard/pedidos/internos/types";
import { boxUnits, distribution, distributionText, type SrBox, type SrBoxes } from "@/app/dashboard/pedidos/internos/boxes";
import { GUIDE_DEFAULT, GUIDE_MAX_H, GUIDE_MAX_W, GUIDE_MIN, GUIDE_PRESETS, clampGuide, guideLayout, loadGuide, saveGuide, type GuidePrefs } from "@/app/dashboard/pedidos/internos/box-print";

type Format = "carta" | "pos80" | "pos58" | "guia";
type What = "todo" | "cajas" | "sin-caja" | "consolidado" | "etiquetas";

const dt = (v: string | null | undefined) => (v ? new Date(v).toLocaleString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
/** El QR de una caja solo lleva un enlace con su código: los datos se ven con sesión y permisos. */
const boxUrl = (token: string) => `${window.location.origin}/dashboard/pedidos?tab=internos&caja=${token}`;

function Qr({ text, size }: { text: string; size: string }) {
  const svg = useMemo(() => {
    const m = qrMatrix(text, "M");
    const n = m.size + 4;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="100%" height="100%" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${qrPath(m, 2)}" fill="#000"/></svg>`;
  }, [text]);
  return <span style={{ display: "inline-block", width: size, height: size, flexShrink: 0 }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Franja negra de los adhesivos que siguen: «CAJA 1 · sigue · hoja 2 de 3». */
function ContHead({ u, size, number, page, pages }: { u: number; size: number; number: number; page: number; pages: number }) {
  const mm = (v: number) => `${v.toFixed(2)}mm`;
  return (
    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: mm(u * 2), background: "#000", color: "#fff", padding: `${mm(u * 1.2)} ${mm(u * 2.2)}`, borderRadius: mm(u * 1.2), whiteSpace: "nowrap" }}>
      <span style={{ fontWeight: 900, fontSize: mm(size), lineHeight: 1.1 }}>CAJA {number} · sigue</span>
      <span style={{ fontWeight: 700, fontSize: mm(size * 0.6) }}>hoja {page} de {pages}</span>
    </div>
  );
}

/** Hoja de cajas de un pedido interno (con sesión): contenido de cada caja, lo que va sin caja, consolidado y etiquetas con QR. */
export default function BoxesPrintPage() {
  return <Suspense fallback={null}><BoxesPrint /></Suspense>;
}

function BoxesPrint() {
  const { id } = useParams<{ id: string }>();
  const q = useSearchParams();
  const [data, setData] = useState<SrDetail | null>(null);
  const [boxes, setBoxes] = useState<SrBox[] | null>(null);
  const [store, setStore] = useState<{ name: string; logo_url: string | null } | null>(null);
  const [error, setError] = useState("");
  const [format, setFormat] = useState<Format>(() => (["carta", "pos80", "pos58", "guia"].includes(q.get("formato") ?? "") ? (q.get("formato") as Format) : "carta"));
  // Adhesivo de guía: la medida y lo que lleva los elige cada tienda (se recuerda en este equipo).
  const [guideSaved] = useState<GuidePrefs | null>(() => (typeof window === "undefined" ? null : loadGuide()));
  const [guide, setGuideState] = useState<GuidePrefs>(() => guideSaved ?? GUIDE_DEFAULT);
  const setGuide = (p: Partial<GuidePrefs>) => setGuideState((cur) => { const n = clampGuide({ ...cur, ...p }); saveGuide(n); return n; });
  const what: What = (["todo", "cajas", "sin-caja", "consolidado", "etiquetas"].includes(q.get("que") ?? "") ? q.get("que") : "todo") as What;
  const photos = q.get("fotos") !== "0" && format === "carta";
  const withQr = q.get("qr") !== "0";
  const pagePerBox = q.get("pagina") === "1";
  const only = (q.get("cajas") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);

  useEffect(() => {
    void (async () => {
      const { data: session } = await supabaseBrowser().auth.getSession();
      if (!session.session) return setError("Inicia sesión en la tienda para imprimir las cajas.");
      const sb = supabaseBrowser();
      const [det, bx, access] = await Promise.all([
        sb.rpc("erp_stock_request_detail", { p_request: id }),
        sb.rpc("erp_sr_boxes", { p_request: id }),
        getDashboardStore().catch(() => null),
      ]);
      if (det.error || !det.data) return setError(det.error?.message ?? "No se encontró el pedido.");
      if (bx.error) return setError(/Could not find the function|schema cache/i.test(bx.error.message) ? "Falta ejecutar en Supabase la migración 20261348_cajas_pedidos.sql." : bx.error.message);
      setData(det.data as SrDetail);
      setBoxes((bx.data as SrBoxes).boxes);
      if (access?.store) setStore({ name: access.store.name, logo_url: access.store.logo_url });
    })();
  }, [id]);

  useEffect(() => {
    // El adhesivo no se imprime solo la primera vez: antes hay que elegir su medida.
    if (!data || !boxes || q.get("auto") !== "1" || (format === "guia" && !guideSaved)) return;
    let t = 0;
    // Espera a que los adhesivos estén medidos y repartidos (un instante).
    const go = () => { t = window.setTimeout(() => (document.querySelector('[data-measuring="1"]') ? go() : window.print()), 700); };
    go();
    return () => window.clearTimeout(t);
  }, [data, boxes, q, format, guideSaved]);

  // Adhesivo: se mide en pantalla cuántas líneas del contenido caben en el primer adhesivo de cada caja y en los
  // siguientes (que solo llevan «CAJA 1 · 2/3»). Lo que no cabe sigue en otro adhesivo: nunca se corta la lista.
  const [fit, setFit] = useState<{ sig: string; first: Record<string, number>; next: number } | null>(null);
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.glabels[data-measuring="1"]');
    if (!root) return;
    const sig = root.dataset.sig ?? "";
    if (fit?.sig === sig) return;
    const raf = window.requestAnimationFrame(() => {
      const h = (el: Element | null | undefined) => (el ? el.getBoundingClientRect().height : 0);
      const rowH = h(root.querySelector("[data-row]"));
      const room = (el: Element) => h(el) - h(el.querySelector("[data-list-title]")) - h(el.querySelector("[data-list-more]"));
      const first: Record<string, number> = {};
      root.querySelectorAll<HTMLElement>("[data-list]").forEach((el) => {
        first[el.dataset.list ?? ""] = rowH > 0 ? Math.max(0, Math.floor((room(el) + 0.5) / rowH)) : 0;
      });
      const probe = root.querySelector("[data-probe-list]");
      const next = rowH > 0 && probe ? Math.max(1, Math.floor((room(probe) + 0.5) / rowH)) : 1;
      setFit({ sig, first, next });
    });
    return () => window.cancelAnimationFrame(raf);
  });

  if (error) return <p style={{ padding: 32, textAlign: "center", fontFamily: "system-ui" }}>🔒 {error}</p>;
  if (!data || !boxes) return <p style={{ padding: 32, textAlign: "center", fontFamily: "system-ui" }}>Preparando el documento…</p>;

  const r = data.request;
  const items = new Map(data.items.map((i) => [i.id, i]));
  const dist = distribution(data.items.map((i) => ({ id: i.id, toSend: i.qty_approved ?? i.qty_requested })), boxes);
  const chosen = only.length ? boxes.filter((b) => only.includes(b.number)) : boxes;
  const totalBoxes = boxes.length;
  const pending = data.items.filter((i) => (dist.unboxed.get(i.id) ?? 0) > 0);
  const pos = format !== "carta";
  const width = format === "pos58" ? "48mm" : format === "pos80" ? "72mm" : "100%";
  const title = what === "etiquetas" ? "Etiquetas de caja" : what === "consolidado" ? "Consolidado de envío" : what === "sin-caja" ? "Productos sin caja" : "Lista de empaque por cajas";

  const g = format === "guia" ? guide : null;
  const css = g ? `
    @page { size: ${g.w}mm ${g.h}mm; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; background: #e5e7eb; color: #000; font-family: system-ui, -apple-system, 'Segoe UI', Arial, sans-serif; }
    .glabels { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 12px; }
    .glabel { width: ${g.w}mm; height: ${g.h}mm; background: #fff; overflow: hidden; display: flex; flex-direction: column; break-after: page; box-shadow: 0 2px 10px rgba(0,0,0,.25); }
    .glabel:last-child { break-after: auto; }
    .glabel .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 2mm; }
    .glabel .clip { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; }
    .glabel table { width: 100%; border-collapse: collapse; }
    .glabel td { padding: 0.25mm 0; vertical-align: top; border-bottom: 0.2mm solid #cbd5e1; }
    .toolbar { position: sticky; top: 0; z-index: 5; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; padding: 10px; background: #111827; color: #fff; font: 600 13px system-ui; }
    .toolbar a, .toolbar button { color: #fff; background: #374151; border: 0; border-radius: 999px; padding: 6px 12px; text-decoration: none; cursor: pointer; font: inherit; }
    .toolbar .on { background: #7c3aed; }
    .toolbar input[type=number] { width: 64px; border-radius: 8px; border: 0; padding: 5px 6px; font: inherit; color: #000; }
    .toolbar label { display: inline-flex; align-items: center; gap: 4px; }
    .hint { text-align: center; font: 600 13px system-ui; color: #92400e; background: #fef3c7; padding: 8px; }
    @media print { body { background: #fff; } .toolbar, .hint { display: none; } .glabels { display: block; padding: 0; } .glabel { box-shadow: none; } }
  ` : `
    @page { size: ${format === "carta" ? "letter" : `${format === "pos58" ? "58mm" : "80mm"} auto`}; margin: ${format === "carta" ? "12mm" : "2mm 4mm"}; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; background: #e5e7eb; color: #000; font-family: ${pos ? "'Arial Narrow', Arial, sans-serif" : "system-ui, -apple-system, 'Segoe UI', Arial, sans-serif"}; }
    .sheet { background: #fff; margin: 12px auto; padding: ${pos ? "2mm" : "10mm"}; width: ${format === "carta" ? "216mm" : format === "pos58" ? "58mm" : "80mm"}; max-width: 100%; }
    .sheet > .in { width: ${width}; margin: 0 auto; font-size: ${format === "pos58" ? "10px" : pos ? "11px" : "12px"}; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: ${pos ? "1.5px 0" : "4px 6px"}; vertical-align: middle; }
    ${pos ? "td.n, th.n { text-align: right; white-space: nowrap; font-weight: 800; }" : "th { background: #f1f5f9; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; } td { border-bottom: 1px solid #e2e8f0; } td.n, th.n { text-align: right; font-weight: 800; white-space: nowrap; }"}
    .hr { border-top: 1px dashed #000; margin: 4px 0; }
    /* Una caja corta no se parte; una larga empieza donde va y sigue en la otra hoja (si no, el navegador la manda
       entera a la hoja siguiente y deja la primera en blanco). El encabezado de la caja va siempre con sus primeras
       líneas, ninguna línea se corta y los títulos de la tabla se repiten en cada hoja. */
    .box { margin-top: ${pos ? "6px" : "14px"}; ${pos ? "" : "border: 1.5px solid #000; border-radius: 6px; overflow: hidden;"} }
    .box.keep { break-inside: avoid; }
    .boxtop { break-inside: avoid; break-after: avoid; }
    tbody.lead { break-inside: avoid; break-before: avoid; }
    tr { break-inside: avoid; }
    thead { display: table-header-group; }
    .boxhead { display: flex; align-items: center; gap: 8px; background: #000; color: #fff; padding: ${pos ? "3px 4px" : "6px 10px"}; font-weight: 900; }
    .chk { display: inline-block; width: 12px; height: 12px; border: 1.5px solid #000; border-radius: 2px; }
    .page-break { break-after: page; }
    .toolbar { position: sticky; top: 0; z-index: 5; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; padding: 10px; background: #111827; color: #fff; font: 600 13px system-ui; }
    .toolbar a, .toolbar button { color: #fff; background: #374151; border: 0; border-radius: 999px; padding: 6px 12px; text-decoration: none; cursor: pointer; font: inherit; }
    .toolbar .on { background: #7c3aed; }
    .label { break-inside: avoid; border: 2px solid #000; border-radius: ${pos ? "0" : "10px"}; padding: ${pos ? "3mm" : "8mm"}; margin-bottom: ${pos ? "6mm" : "8mm"}; ${pos ? "" : "height: 120mm;"} display: flex; flex-direction: column; gap: 4px; }
    @media print { body { background: #fff; } .toolbar { display: none; } .sheet { margin: 0; padding: 0; width: auto; box-shadow: none; } }
  `;

  const header = (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {store?.logo_url && !pos ? <img src={store.logo_url} alt="" style={{ height: 34, width: "auto", objectFit: "contain" }} /> : null}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 900, fontSize: pos ? 13 : 16 }}>{store?.name ?? "RemHub"}</div>
          <div style={{ fontWeight: 800 }}>{title} · Pedido interno #{r.number}</div>
        </div>
        {!pos ? <div style={{ textAlign: "right", fontSize: 11 }}>{SR_STATUS[r.status]?.short ?? r.status}{r.priority === "urgent" ? " · URGENTE" : ""}<br />{dt(new Date().toISOString())}</div> : null}
      </div>
      <div className={pos ? "hr" : ""} style={pos ? undefined : { marginTop: 8, display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, fontSize: 11, border: "1px solid #cbd5e1", borderRadius: 6, padding: 8 }}>
        {pos ? null : <>
          <div><b>SALE DE</b><br />{r.to_name}</div>
          <div><b>LLEGA A</b><br />{r.from_name}</div>
          <div><b>CAJAS</b><br />{totalBoxes} · {dist.totals.unitsBoxed} und. en cajas{dist.totals.unitsUnboxed ? ` · ${dist.totals.unitsUnboxed} sin caja` : ""}</div>
        </>}
      </div>
      {pos ? <div><b>Sale de:</b> {r.to_name}<br /><b>Llega a:</b> {r.from_name}<br /><b>Cajas:</b> {totalBoxes} · {dist.totals.unitsBoxed} und.{dist.totals.unitsUnboxed ? ` · ${dist.totals.unitsUnboxed} sin caja` : ""}<br />{dt(new Date().toISOString())}<div className="hr" /></div> : null}
    </div>
  );

  // Las primeras líneas van juntas con el encabezado de la caja (nunca queda el título solo al final de una hoja).
  const LEAD = 3;
  const rows = (list: Array<{ it: SrItem; qty: number; extra?: string }>) => {
    const row = ({ it, qty, extra }: { it: SrItem; qty: number; extra?: string }) => (
      <tr key={it.id}>
        {photos ? <td>{it.image_url ? <img src={it.image_url} alt="" loading="lazy" style={{ width: 34, height: 34, objectFit: "cover", borderRadius: 4 }} /> : null}</td> : null}
        <td style={{ fontWeight: 700 }}>{it.name}{pos && it.sku ? <div style={{ fontWeight: 400 }}>Ref. {it.sku}</div> : null}{extra ? <div style={{ fontWeight: 400, fontSize: "0.9em" }}>{extra}</div> : null}</td>
        {!pos ? <td>{it.sku ?? ""}</td> : null}
        <td className="n" style={{ fontSize: pos ? "1.15em" : undefined }}>{qty}</td>
        {!pos ? <td><span className="chk" /></td> : null}
      </tr>
    );
    return (
      <table>
        {!pos ? <thead><tr>{photos ? <th style={{ width: 40 }} /> : null}<th>Producto</th><th>Ref.</th><th className="n">Cant.</th><th style={{ width: 28 }}>✓</th></tr></thead> : null}
        <tbody className="lead">{list.slice(0, LEAD).map(row)}</tbody>
        {list.length > LEAD ? <tbody>{list.slice(LEAD).map(row)}</tbody> : null}
      </table>
    );
  };
  // Cuántas líneas caben en más o menos un tercio de hoja carta: hasta ahí la caja no se parte.
  const keep = (n: number) => (n <= (photos ? 6 : 12) ? " keep" : "");

  const boxBlock = (b: SrBox, i: number, arr: SrBox[]) => {
    const list = b.items.map((x) => ({ it: items.get(x.item_id)!, qty: x.qty })).filter((x) => x.it);
    return (
      <div key={b.id} className={`box${keep(list.length)}${pagePerBox && i < arr.length - 1 ? " page-break" : ""}`}>
        <div className="boxtop">
          <div className="boxhead">
            <span style={{ fontSize: pos ? 14 : 18 }}>CAJA {b.number} de {totalBoxes}</span>
            {b.name ? <span style={{ fontWeight: 700 }}>· {b.name}</span> : null}
            <span style={{ marginLeft: "auto", fontWeight: 700 }}>{b.items.length} ref. · {boxUnits(b)} und.</span>
          </div>
          <div style={{ padding: pos ? "2px 0" : "6px 10px", display: "flex", gap: 8, alignItems: "flex-start" }}>
            <div style={{ flex: 1, minWidth: 0, fontSize: "0.92em" }}>
              {b.fragile ? <b>⚠️ FRÁGIL · </b> : null}
              {b.status === "closed" ? `Cerrada por ${b.closed_by_name ?? "—"} ${dt(b.closed_at)}` : `Abierta · armó ${b.created_by_name ?? "—"}`}
              {b.seal ? ` · Sello ${b.seal}` : ""}{b.weight_kg != null ? ` · ${String(b.weight_kg).replace(".", ",")} kg` : ""}{b.dims ? ` · ${b.dims}` : ""}
              {b.notes ? <div>📝 {b.notes}</div> : null}
            </div>
            {withQr ? <Qr text={boxUrl(b.token)} size={pos ? "18mm" : "22mm"} /> : null}
          </div>
        </div>
        <div style={{ padding: pos ? 0 : "0 4px 4px" }}>{rows(list)}</div>
      </div>
    );
  };

  const unboxedBlock = pending.length ? (
    <div className={`box${keep(pending.length)}`}>
      <div className="boxhead boxtop" style={{ background: "#fff", color: "#000", borderBottom: "2px solid #000" }}>
        <span style={{ fontSize: pos ? 13 : 16 }}>SIN CAJA</span>
        <span style={{ marginLeft: "auto", fontWeight: 700 }}>{dist.totals.refsUnboxed} ref. · {dist.totals.unitsUnboxed} und.</span>
      </div>
      <div style={{ padding: pos ? 0 : "0 4px 4px" }}>{rows(pending.map((it) => ({ it, qty: dist.unboxed.get(it.id) ?? 0 })))}</div>
    </div>
  ) : null;

  const consolidated = (
    <div className={`box${keep(data.items.length)}`}>
      <div className="boxhead boxtop"><span>CONSOLIDADO</span><span style={{ marginLeft: "auto", fontWeight: 700 }}>{data.items.length} ref. · {dist.totals.unitsToSend} und.</span></div>
      <div style={{ padding: pos ? 0 : "0 4px 4px" }}>
        {rows(data.items.map((it) => ({ it, qty: it.qty_approved ?? it.qty_requested, extra: distributionText(dist.perItem.get(it.id) ?? [], dist.unboxed.get(it.id) ?? 0) || undefined })))}
      </div>
    </div>
  );

  // Sin espacio de firmas (pedido del usuario 30/11/2026): las firmas del pedido ya quedan en RemHub.

  const labels = chosen.map((b) => (
    <div key={b.id} className="label">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div>
          <div style={{ fontWeight: 900, fontSize: pos ? 22 : 44, lineHeight: 1 }}>CAJA {b.number}{totalBoxes > 1 ? <span style={{ fontSize: "0.45em" }}> de {totalBoxes}</span> : null}</div>
          {b.name ? <div style={{ fontWeight: 800, fontSize: pos ? 13 : 20 }}>{b.name}</div> : null}
          <div style={{ fontWeight: 800, fontSize: pos ? 12 : 16, marginTop: 4 }}>Pedido interno #{r.number}</div>
        </div>
        {withQr ? <Qr text={boxUrl(b.token)} size={pos ? "26mm" : "42mm"} /> : null}
      </div>
      <div style={{ fontSize: pos ? 12 : 18, marginTop: 4 }}><b>DE:</b> {r.to_name}</div>
      <div style={{ fontSize: pos ? 14 : 24, fontWeight: 900 }}><b>PARA:</b> {r.from_name}</div>
      <div style={{ fontSize: pos ? 11 : 15 }}>{b.items.length} ref. · {boxUnits(b)} und.{b.weight_kg != null ? ` · ${String(b.weight_kg).replace(".", ",")} kg` : ""}{b.seal ? ` · Sello ${b.seal}` : ""}</div>
      <div style={{ fontSize: pos ? 10 : 13 }}>{store?.name ?? ""} · {dt(b.closed_at ?? b.created_at)} · {b.closed_by_name ?? b.created_by_name ?? ""}</div>
      {b.fragile ? <div style={{ marginTop: "auto", border: "3px solid #000", textAlign: "center", fontWeight: 900, fontSize: pos ? 16 : 30, letterSpacing: 2 }}>⚠️ FRÁGIL</div> : null}
    </div>
  ));

  // Adhesivo de guía: una etiqueta por caja (y las que hagan falta para el contenido), de la medida elegida,
  // con letra que crece o se achica con el papel.
  const mm = (v: number) => `${v.toFixed(2)}mm`;
  const guideSig = g ? [g.w, g.h, g.qr, g.logo, g.origen, g.contenido, store?.logo_url ?? "", ...chosen.map((b) => `${b.id}:${b.items.length}:${b.name ?? ""}:${b.fragile}:${b.weight_kg ?? ""}:${b.seal ?? ""}`)].join("|") : "";
  const measuring = Boolean(g?.contenido) && fit?.sig !== guideSig;
  // Producto a la izquierda (con su código en gris) y la cantidad a la derecha.
  const rowsOf = (list: Array<{ it: SrItem; qty: number }>) => (
    <table><tbody>
      {list.map(({ it, qty }) => (
        <tr key={it.id} data-row="">
          <td><div className="clip" style={{ WebkitLineClamp: 1 }}>{it.name}{it.sku ? <span style={{ color: "#475569" }}> · {it.sku}</span> : null}</div></td>
          <td style={{ fontWeight: 900, whiteSpace: "nowrap", paddingLeft: "1.5mm", width: "1%", textAlign: "right" }}>{qty}</td>
        </tr>
      ))}
    </tbody></table>
  );
  const listTitle = (
    <div data-list-title="" style={{ display: "flex", justifyContent: "space-between", fontWeight: 900, borderBottom: "0.3mm solid #000" }}>
      <span>CONTENIDO</span><span>CANT.</span>
    </div>
  );
  // «sigue en la hoja 2 ➜» al final de lo que cabe (mientras se mide, siempre está: se reserva su espacio).
  const moreLine = (next: number, show: boolean) => (
    <div data-list-more="" style={{ textAlign: "right", fontWeight: 800, visibility: show ? "visible" : "hidden" }}>sigue en la hoja {next} ➜</div>
  );
  const guideLabels = g ? chosen.flatMap((b) => {
    const L = guideLayout(g.w, g.h, { qr: g.qr, contenido: g.contenido, fragile: b.fragile, logo: g.logo && Boolean(store?.logo_url) });
    const list = b.items.map((x) => ({ it: items.get(x.item_id), qty: x.qty })).filter((x): x is { it: SrItem; qty: number } => Boolean(x.it));
    // Mientras se mide, el primer adhesivo lleva toda la lista (se recorta); después, lo que cabe y el resto sigue.
    const capFirst = measuring ? list.length : Math.min(list.length, fit?.first[b.id] ?? list.length);
    const capNext = Math.max(1, fit?.next ?? 1);
    const rest = g.contenido ? list.slice(capFirst) : [];
    const chunks: Array<typeof list> = [];
    for (let i = 0; i < rest.length; i += capNext) chunks.push(rest.slice(i, i + capNext));
    const pages = 1 + chunks.length;
    const firstPage = (
      <div key={b.id} className="glabel" style={{ padding: mm(L.pad), gap: mm(L.u * 1.4) }}>
        {/* Para quién va: lo más grande. */}
        <div className="row">
          <div style={{ minWidth: 0, flex: 1 }}>
            {g.logo && store?.logo_url ? <img src={store.logo_url} alt="" style={{ height: mm(L.fs.info * 1.3), width: "auto", objectFit: "contain", display: "block", marginBottom: mm(L.u) }} /> : null}
            <div style={{ fontSize: mm(L.fs.info * 0.9), fontWeight: 800, letterSpacing: "0.08em" }}>PARA</div>
            <div className="clip" style={{ fontSize: mm(L.fs.to * 1.15), fontWeight: 900, lineHeight: 1.1, WebkitLineClamp: 2 }}>{r.from_name}</div>
            {g.origen ? <div className="clip" style={{ fontSize: mm(L.fs.from), WebkitLineClamp: 1, marginTop: mm(L.u * 0.8) }}>De {r.to_name}</div> : null}
          </div>
          {g.qr ? <Qr text={boxUrl(b.token)} size={mm(L.qr)} /> : null}
        </div>
        {/* La caja: número en un cuadro negro; lo demás en pequeño y en palabras. */}
        <div style={{ display: "flex", alignItems: "center", gap: mm(L.u * 2.5) }}>
          <span style={{ background: "#000", color: "#fff", fontWeight: 900, fontSize: mm(L.fs.title * 0.8), lineHeight: 1, padding: `${mm(L.u * 1.4)} ${mm(L.u * 2.6)}`, borderRadius: mm(L.u * 1.4), whiteSpace: "nowrap" }}>CAJA {b.number}</span>
          <div style={{ minWidth: 0, fontSize: mm(L.fs.info), lineHeight: 1.25 }}>
            <div style={{ fontWeight: 800, visibility: pages > 1 || measuring ? "visible" : "hidden" }}>hoja 1 de {measuring ? 2 : pages}</div>
            <div>Pedido {r.number}{totalBoxes > 1 ? ` · caja ${b.number} de ${totalBoxes}` : ""}</div>
            {b.name ? <div className="clip" style={{ fontWeight: 800, WebkitLineClamp: 1 }}>{b.name}</div> : null}
          </div>
        </div>
        <div style={{ fontSize: mm(L.fs.info), fontWeight: 700 }}>{b.items.length} ref. · {boxUnits(b)} und.{b.weight_kg != null ? ` · ${String(b.weight_kg).replace(".", ",")} kg` : ""}{b.seal ? ` · Sello ${b.seal}` : ""}</div>
        {b.fragile ? <div style={{ border: "0.6mm solid #000", textAlign: "center", fontWeight: 900, fontSize: mm(L.fs.to), letterSpacing: 1 }}>⚠️ FRÁGIL</div> : null}
        {g.contenido ? (
          <div data-list={b.id} style={{ flex: 1, minHeight: 0, overflow: "hidden", fontSize: mm(L.fs.list), lineHeight: 1.3 }}>
            {listTitle}
            {rowsOf(list.slice(0, capFirst))}
            {moreLine(2, measuring || pages > 1)}
          </div>
        ) : <div style={{ flex: 1 }} />}
        <div style={{ fontSize: mm(L.fs.foot) }}>{store?.name ?? ""} · {dt(b.closed_at ?? b.created_at)} · {b.closed_by_name ?? b.created_by_name ?? ""}</div>
      </div>
    );
    // Los que siguen: solo la franja «CAJA 1 · sigue · hoja 2 de 3» y el resto de la lista.
    return [firstPage, ...chunks.map((chunk, k) => (
      <div key={`${b.id}:${k + 2}`} className="glabel" style={{ padding: mm(L.pad), gap: mm(L.u * 1.4) }}>
        <ContHead u={L.u} size={L.fs.to} number={b.number} page={k + 2} pages={pages} />
        <div style={{ flex: 1, minHeight: 0, overflow: "hidden", fontSize: mm(L.fs.list), lineHeight: 1.3 }}>
          {rowsOf(chunk)}
          {k + 2 < pages ? moreLine(k + 3, true) : null}
        </div>
      </div>
    ))];
  }) : null;
  // Adhesivo de muestra (invisible) para medir cuánto cabe en los que siguen.
  const probe = g?.contenido && measuring ? (() => {
    const L = guideLayout(g.w, g.h, { qr: g.qr, contenido: true, fragile: false, logo: false });
    return (
      <div className="glabel" aria-hidden style={{ padding: mm(L.pad), gap: mm(L.u * 1.4), position: "absolute", left: -10000, top: 0, visibility: "hidden" }}>
        <ContHead u={L.u} size={L.fs.to} number={1} page={2} pages={2} />
        <div data-probe-list="" style={{ flex: 1, minHeight: 0, overflow: "hidden", fontSize: mm(L.fs.list), lineHeight: 1.3 }}>{moreLine(3, true)}</div>
      </div>
    );
  })() : null;

  const change = (f: Format) => {
    setFormat(f);
    const u = new URL(window.location.href);
    u.searchParams.set("formato", f);
    u.searchParams.delete("auto");
    window.history.replaceState(null, "", u.toString());
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div className="toolbar">
        <a href={`/dashboard/pedidos?tab=internos&pedido=${r.id}`}>← Volver al pedido</a>
        {(["carta", "pos80", "pos58", "guia"] as const).map((f) => <button key={f} type="button" className={format === f ? "on" : ""} onClick={() => change(f)}>{f === "carta" ? "Carta" : f === "pos80" ? "Tirilla 80 mm" : f === "pos58" ? "Tirilla 58 mm" : "Adhesivo (guía)"}</button>)}
        {g ? (
          <>
            {GUIDE_PRESETS.map((p) => <button key={p.label} type="button" className={g.w === p.w && g.h === p.h ? "on" : ""} onClick={() => setGuide({ w: p.w, h: p.h })}>{p.label}</button>)}
            <label>Ancho <input type="number" min={GUIDE_MIN} max={GUIDE_MAX_W} value={g.w} onChange={(e) => setGuide({ w: Number(e.target.value) })} /> mm</label>
            <label>Alto <input type="number" min={GUIDE_MIN} max={GUIDE_MAX_H} value={g.h} onChange={(e) => setGuide({ h: Number(e.target.value) })} /> mm</label>
            <label><input type="checkbox" checked={g.contenido} onChange={(e) => setGuide({ contenido: e.target.checked })} /> Contenido</label>
            <label><input type="checkbox" checked={g.qr} onChange={(e) => setGuide({ qr: e.target.checked })} /> QR</label>
            <label><input type="checkbox" checked={g.origen} onChange={(e) => setGuide({ origen: e.target.checked })} /> De dónde sale</label>
            <label><input type="checkbox" checked={g.logo} onChange={(e) => setGuide({ logo: e.target.checked })} /> Logo</label>
          </>
        ) : null}
        <button type="button" className="on" onClick={() => window.print()}>🖨️ Imprimir</button>
      </div>
      {g && !guideSaved ? <div className="hint">Elige la medida de tu adhesivo (o escríbela) y lo que debe llevar; se recuerda en este equipo. En la ventana de impresión usa márgenes «Ninguno» y escala 100 %.</div> : null}
      {g ? (
        <div className="glabels" data-measuring={measuring ? "1" : "0"} data-sig={guideSig} style={{ position: "relative" }}>
          {guideLabels?.length ? guideLabels : <p style={{ padding: 24, background: "#fff" }}>Este pedido no tiene cajas para imprimir.</p>}
          {probe}
        </div>
      ) : (
      <div className="sheet">
        <div className="in">
          {what === "etiquetas" ? labels : (
            <>
              {header}
              {what === "todo" || what === "cajas" ? chosen.map(boxBlock) : null}
              {what === "todo" || what === "sin-caja" ? unboxedBlock : null}
              {what === "sin-caja" && !pending.length ? <p style={{ marginTop: 12 }}>No queda nada sin caja.</p> : null}
              {what === "consolidado" ? consolidated : null}
              {(what === "cajas" || what === "todo") && !chosen.length ? <p style={{ marginTop: 12 }}>Este pedido no tiene cajas.</p> : null}
              <p style={{ marginTop: 10, fontSize: 9, color: "#475569" }}>RemHub · Pedido #{r.number} · {r.to_name} → {r.from_name}. Documento interno para mover mercancía (sin costos ni precios).</p>
            </>
          )}
        </div>
      </div>
      )}
    </>
  );
}

