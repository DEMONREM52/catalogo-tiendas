/**
 * Hoja para verificar el inventario de un punto o bodega (Inventario → Existencias → «Imprimir / PDF»):
 * lo que dice RemHub que hay, con una casilla «Contado» y un ✓ por producto. Nunca lleva costos; si se pide,
 * lleva el precio de venta del punto en la lista elegida (P1 a P5) y el valor de lo que hay a ese precio.
 */

export type SheetRow = {
  name: string; sku: string | null; barcode: string | null; active: boolean;
  /** Foto original y su miniatura (si hay); si la miniatura falla, se usa la original. */
  image: string | null; thumb: string | null;
  qty: number;
  /** Precio de venta del punto en la lista elegida (solo si la hoja va con precios). */
  price?: number | null;
};

/** Tamaños de la foto en la hoja (lado, en px de pantalla; al imprimir 96 px ≈ 2,5 cm). */
export const PHOTO_SIZES = [
  { px: 30, label: "pequeñas" },
  { px: 56, label: "medianas" },
  { px: 90, label: "grandes" },
] as const;
export const DEFAULT_PHOTO_PX = 30;
/** Un tamaño válido: si llega otro (guardado viejo o inventado), el pequeño. */
export const photoPx = (v: unknown) => PHOTO_SIZES.find((s) => s.px === Number(v))?.px ?? DEFAULT_PHOTO_PX;

export type SheetInput = {
  place: string; store: string; now: string; filters: string; photos: boolean; rows: SheetRow[];
  /** Lado de la foto (ver PHOTO_SIZES). */
  photoSize?: number;
  /** Con precios del punto: la lista (1 a 5). Sin esto, la hoja no lleva precios. */
  priceLevel?: number | null;
};

const e = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const num = (n: number) => n.toLocaleString("es-CO");
const money = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");

export function stockSheetHtml({ place, store, now, filters, photos, rows, priceLevel, photoSize }: SheetInput): string {
  const px = photoPx(photoSize);
  const units = rows.reduce((t, r) => t + r.qty, 0);
  const negative = rows.filter((r) => r.qty < 0).length;
  const priced = Boolean(priceLevel);
  // El valor suma solo lo que hay (los negativos no restan) y solo lo que tiene precio.
  const value = rows.reduce((t, r) => t + Math.max(r.qty, 0) * Number(r.price ?? 0), 0);
  const noPrice = priced ? rows.filter((r) => !(Number(r.price) > 0)).length : 0;
  const priceCells = (r: SheetRow) => {
    if (!priced) return "";
    const p = Number(r.price ?? 0);
    return p > 0 ? `<td class="r">${money(p)}</td><td class="r">${money(Math.max(r.qty, 0) * p)}</td>` : '<td class="r m">—</td><td class="r m">—</td>';
  };
  const photo = (r: SheetRow) => {
    if (!r.image) return '<td class="ph"></td>';
    const src = r.thumb ?? r.image;
    return `<td class="ph"><img src="${e(src)}" alt=""${r.thumb ? ` onerror="this.onerror=null;this.src='${e(r.image)}'"` : ""}></td>`;
  };
  const body = rows.map((r, i) => `<tr><td class="m">${i + 1}</td>${photos ? photo(r) : ""}<td><b>${e(r.name)}</b>${r.active ? "" : ' <span class="m">(inactivo)</span>'}${r.barcode ? `<div class="m">${e(r.barcode)}</div>` : ""}</td><td>${e(r.sku)}</td><td class="r n${r.qty < 0 ? " neg" : ""}">${num(r.qty)}</td>${priceCells(r)}<td class="c"><span class="box"></span></td><td class="c"><span class="chk"></span></td></tr>`).join("");
  const before = photos ? 4 : 3; // columnas antes de «Hay»
  const table = rows.length
    ? `<table><thead><tr><th>#</th>${photos ? '<th class="ph"></th>' : ""}<th>Producto</th><th>Ref.</th><th class="r">Hay</th>${priced ? `<th class="r">Precio P${priceLevel}</th><th class="r">Total</th>` : ""}<th class="c">Contado</th><th class="c">✓</th></tr></thead>
      <tbody>${body}</tbody><tfoot><tr><td colspan="${before}">Total</td><td class="r">${num(units)}</td>${priced ? `<td></td><td class="r">${money(value)}</td>` : ""}<td></td><td></td></tr></tfoot></table>`
    : "<p><b>No hay productos con unidades en este lugar con estos filtros.</b></p>";
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Inventario-${e(place.replace(/\s+/g, "-"))}</title><style>
  @page{size:letter;margin:12mm}
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{font-family:system-ui,Segoe UI,Arial,sans-serif;color:#111;margin:0;padding:24px;font-size:11px}
  .top{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:8px}
  h1{font-size:18px;margin:0}.m{color:#555}.r{text-align:right;white-space:nowrap}.c{text-align:center}
  .sum{display:flex;flex-wrap:wrap;gap:18px;margin:8px 0 4px}.sum b{font-size:15px}
  table{width:100%;border-collapse:collapse;margin-top:8px}thead{display:table-header-group}tfoot{display:table-row-group}
  th{text-align:left;font-size:9px;text-transform:uppercase;color:#444;background:#f1f5f9;border-bottom:1.5px solid #111;padding:5px 4px}
  td{border-bottom:1px solid #e2e8f0;padding:3px 4px;vertical-align:middle}tr{break-inside:avoid}
  .n{font-weight:900;font-size:13px}.neg{color:#b91c1c}
  .box{display:inline-block;width:46px;height:20px;border:1.3px solid #111;border-radius:3px}
  .chk{display:inline-block;width:14px;height:14px;border:1.5px solid #111;border-radius:2px}
  .ph{width:1%}
  img{width:${px}px;height:${px}px;object-fit:cover;border-radius:${px > 40 ? 6 : 4}px;display:block}
  tfoot td{border-top:2px solid #111;border-bottom:0;font-weight:900}
  @media print{body{padding:0}}
</style></head><body>
  <div class="top"><div><h1>Inventario de ${e(place)}</h1><div class="m">${e(store)}${store ? " · " : ""}Hoja para verificar que esté completo</div></div>
  <div class="r m">${e(now)}${filters ? `<br>${e(filters)}` : ""}</div></div>
  <div class="sum"><span>Productos <b>${num(rows.length)}</b></span><span>Unidades <b>${num(units)}</b></span>${priced ? `<span>Valor a precio P${priceLevel} <b>${money(value)}</b></span>` : ""}${noPrice ? `<span class="neg">Sin precio <b>${noPrice}</b></span>` : ""}${negative ? `<span class="neg">En negativo <b>${negative}</b></span>` : ""}</div>
  ${priced ? `<p class="m">Precios de venta de ${e(place)} en la lista P${priceLevel}, como los cobra su POS (sin promociones). «Total» = unidades × precio.</p>` : ""}
  <p class="m">«Hay» es lo que dice RemHub. Cuenta lo que hay de verdad: si coincide, marca ✓; si no, escribe en «Contado» lo que contaste.</p>
  ${table}
  <p class="m" style="margin-top:10px;font-size:9px">RemHub · ${e(store)} · ${e(place)} · ${e(now)} · Documento para revisar existencias (${priced ? `con precios P${priceLevel} del punto, sin costos` : "sin precios ni costos"}).</p>
  <script>window.onload=function(){setTimeout(function(){window.print()},300)}</script>
</body></html>`;
}
