"use client";

import { supabaseBrowser } from "@/lib/supabase/client";
import { mapLimit } from "@/lib/net/map-limit";
import type { ProductForLabel } from "@/lib/labels/data";

export type LabelProduct = ProductForLabel & { active: boolean; image_url: string | null };
export type LabelLine = { product_id: string; qty: number };

/** Los productos para las etiquetas (solo columnas públicas: nunca el costo). */
export async function loadLabelProducts(ids: string[]): Promise<Map<string, LabelProduct>> {
  const sb = supabaseBrowser();
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  const settled = await mapLimit(chunks, 4, async (chunk) => {
    const { data, error } = await sb.from("products")
      .select("id,name,sku,barcode,product_no,description,category_id,image_url,active,price_1,price_2,price_3,price_4,price_5")
      .in("id", chunk);
    if (error) throw error;
    return data ?? [];
  });
  const bad = settled.find((s) => !s.ok);
  if (bad && !bad.ok) throw bad.error instanceof Error ? bad.error : new Error("No se pudieron cargar los productos.");
  const rows = settled.flatMap((s) => (s.ok ? s.value : [])) as Array<{ id: string; name: string; sku: string | null; barcode: string | null; product_no: number | null; description: string | null; category_id: string | null; image_url: string | null; active: boolean | null; price_1: number; price_2: number; price_3: number; price_4: number; price_5: number }>;
  const catIds = [...new Set(rows.map((r) => r.category_id).filter(Boolean))] as string[];
  const cats = new Map<string, string>();
  if (catIds.length) {
    const { data } = await sb.from("product_categories").select("id,name").in("id", catIds.slice(0, 500));
    for (const c of (data ?? []) as Array<{ id: string; name: string }>) cats.set(c.id, c.name);
  }
  return new Map(rows.map((r) => [r.id, {
    id: r.id, name: r.name, sku: r.sku, barcode: r.barcode, product_no: r.product_no, description: r.description,
    category: r.category_id ? cats.get(r.category_id) ?? null : null, image_url: r.image_url, active: r.active !== false,
    prices: [r.price_1, r.price_2, r.price_3, r.price_4, r.price_5].map((v) => Number(v ?? 0)),
  }]));
}

/** Precios del punto (sus reglas, como en su POS). PostgREST corta en 1.000: se pagina. */
export async function loadPointPrices(storeId: string, pointId: string): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await supabaseBrowser().rpc("erp_point_prices", { p_store: storeId, p_point: pointId }).range(from, from + 999);
    if (error || !Array.isArray(data)) break;
    for (const r of data as Array<{ product_id: string; price_1: number; price_2: number; price_3: number; price_4: number; price_5: number }>) {
      out.set(r.product_id, [r.price_1, r.price_2, r.price_3, r.price_4, r.price_5].map((v) => Number(v ?? 0)));
    }
    if (data.length < 1000) break;
  }
  return out;
}

/** Llave del QR inteligente del punto (o «sin punto»): se crea sola la primera vez (20261357). */
export type QrKeyInfo = { key: string; has_rules: boolean; catalog: { slug: string; name: string; level: number } | null; retail: boolean } | { key: null; message: string };
export async function loadQrKey(storeId: string, pointId: string | null): Promise<QrKeyInfo> {
  const { data, error } = await supabaseBrowser().rpc("erp_qr_key", { p_store: storeId, p_point: pointId || null });
  if (error) {
    return { key: null, message: /Could not find the function|schema cache/i.test(error.message) ? "Falta correr la migración 20261357_qr_inteligente.sql en Supabase." : error.message };
  }
  const r = data as { ok?: boolean; key?: string; message?: string; has_rules?: boolean; catalog?: { slug: string; name: string; level: number } | null; retail?: boolean } | null;
  if (!r?.ok || !r.key) return { key: null, message: r?.message ?? "No se pudo preparar el QR." };
  return { key: r.key, has_rules: Boolean(r.has_rules), catalog: r.catalog ?? null, retail: r.retail !== false };
}

/** Productos y unidades de una factura de compra, un traslado o un pedido interno (para etiquetar lo que llega). */
export async function loadSourceLines(kind: "ingreso" | "traslado" | "pedido", id: string, opts: { caja?: number | null } = {}): Promise<{ lines: LabelLine[]; point: string | null; label: string; prices?: Map<string, number[]> | null }> {
  const sb = supabaseBrowser();
  if (kind === "pedido") {
    // Pedido interno: lo que se envía (o lo que llegó, si ya se recibió), con los precios del punto que lo recibe.
    const { data, error } = await sb.rpc("erp_stock_request_detail", { p_request: id });
    if (error || !data) throw new Error("No se pudo abrir el pedido interno.");
    const d = data as { request: { number: number; from_point_id: string; from_name: string }; items: Array<{ id: string; product_id: string; qty_requested: number; qty_approved: number | null; qty_received: number | null }> };
    let lines = d.items.map((i) => ({ product_id: i.product_id, qty: i.qty_received ?? i.qty_approved ?? i.qty_requested, item: i.id }));
    let label = `Pedido interno #${d.request.number} → ${d.request.from_name}`;
    if (opts.caja) {
      // Solo lo que va en esa caja, con sus unidades.
      const bx = await sb.rpc("erp_sr_boxes", { p_request: id });
      const box = (bx.data as { boxes?: Array<{ number: number; items: Array<{ item_id: string; qty: number }> }> } | null)?.boxes?.find((b) => b.number === opts.caja);
      if (bx.error || !box) throw new Error(`No se encontró la Caja ${opts.caja} del pedido.`);
      const inBox = new Map(box.items.map((x) => [x.item_id, x.qty]));
      lines = lines.filter((l) => inBox.has(l.item)).map((l) => ({ ...l, qty: inBox.get(l.item) ?? l.qty }));
      label = `Caja ${opts.caja} · ${label}`;
    }
    const prices = await loadRequestLabelPrices(id);
    return { lines: merge(lines.filter((l) => l.qty > 0).map(({ product_id, qty }) => ({ product_id, qty }))), point: d.request.from_point_id, label, prices };
  }
  if (kind === "traslado") {
    const { data, error } = await sb.from("erp_transfers").select("number,to_warehouse_id,erp_transfer_items(product_id,qty)").eq("id", id).maybeSingle();
    if (error || !data) throw new Error("No se pudo abrir el traslado.");
    const t = data as { number: number; to_warehouse_id: string; erp_transfer_items: LabelLine[] };
    return { lines: merge(t.erp_transfer_items), point: t.to_warehouse_id, label: `Traslado #${t.number}` };
  }
  const { data, error } = await sb.from("erp_purchases").select("number,invoice_ref,erp_purchase_items(product_id,qty)").eq("id", id).maybeSingle();
  if (error || !data) throw new Error("No se pudo abrir la factura de compra.");
  const p = data as { number: number; invoice_ref: string | null; erp_purchase_items: LabelLine[] };
  return { lines: merge(p.erp_purchase_items), point: null, label: `Ingreso #${p.number}${p.invoice_ref ? ` · ${p.invoice_ref}` : ""}` };
}

/** Precios de venta del punto que recibe un pedido interno, para quien puede ver el pedido (20261358; sin la migración, null). */
export async function loadRequestLabelPrices(id: string): Promise<Map<string, number[]> | null> {
  const pr = await supabaseBrowser().rpc("erp_sr_label_prices", { p_request: id });
  if (pr.error || !Array.isArray(pr.data)) return null;
  return new Map((pr.data as Array<{ product_id: string; price_1: number; price_2: number; price_3: number; price_4: number; price_5: number }>)
    .map((r) => [r.product_id, [r.price_1, r.price_2, r.price_3, r.price_4, r.price_5].map((v) => Number(v ?? 0))]));
}

/** El mismo producto en varias líneas se suma. */
function merge(lines: LabelLine[]): LabelLine[] {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.product_id, (m.get(l.product_id) ?? 0) + Math.max(0, Math.round(Number(l.qty) || 0)));
  return [...m.entries()].filter(([, q]) => q > 0).map(([product_id, qty]) => ({ product_id, qty }));
}
