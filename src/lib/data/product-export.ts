/**
 * Las hojas de «Exportar productos» (sin tocar la base): Productos (con fórmulas, alertas y, si se pide, fotos) y
 * «Por categoría» (con gráfico), más los indicadores de la portada. Lo usan «Importar y exportar»
 * (src/app/dashboard/datos/exports.ts), los ejemplos (npm run excel:samples) y las pruebas.
 *
 * Los encabezados son los que reconoce «Importar productos»: lo exportado se edita y se vuelve a subir.
 * El ID va al final: con él, la importación actualiza el producto exacto (aunque cambie la referencia).
 */
import { colName, safeLink, tableCol, xDate, type XCell, type XImageCell, type XKpi, type XSheet } from "./xlsx";

export type ProductExportRow = Record<string, unknown>;

const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const s = (v: unknown): XCell => (v === null || v === undefined ? "" : String(v));
const yes = (v: unknown) => (v === false ? "No" : "Sí");

export const UNITS = "Unidades (solo lectura)";
export const VALUE = "Valor inventario (solo lectura)";

export function productSheets(rows: ProductExportRow[], cat: Map<string, string>, opts: { withCost: boolean; pics?: Array<XImageCell | null> }): XSheet[] {
  const { withCost } = opts;
  const photos = Boolean(opts.pics);
  const head = [...(photos ? ["Imagen"] : []), "Referencia", "Código de barras", "Nombre", "Categoría", "Precio 1", "Precio 2", "Precio 3", "Precio 4", "Precio 5",
    UNITS, ...(withCost ? ["Costo (solo lectura)", VALUE, "Margen P3 (solo lectura)"] : []),
    "Activo", "Descripción", "Foto", "Creado", "ID RemHub (no cambiar)"];
  const L = (h: string) => colName(head.indexOf(h));
  const [cU, cC, cP3] = [L(UNITS), L("Costo (solo lectura)"), L("Precio 3")];
  const productos: XSheet = {
    name: "Productos",
    head,
    totals: true,
    imageRowHeight: photos ? 64 : undefined,
    columns: head.map((h) => (h === "Margen P3 (solo lectura)" ? { type: "percent" as const, cond: [{ when: "lt" as const, value: 0.15, tone: "bad" as const }] }
      : h === UNITS ? { cond: [{ when: "lte" as const, value: 0, tone: "warn" as const }] }
      : h === "Imagen" ? { width: 11 } : undefined)),
    rows: rows.map((p, i) => {
      const r = i + 2;
      const units = n(p.stock) ?? 0, cost = n(p.cost_price) ?? 0, p3 = n(p.price_3) ?? 0;
      const url = typeof p.image_url === "string" ? safeLink(p.image_url) : null;
      return [...(photos ? [opts.pics![i] ?? null] : []), s(p.sku), s(p.barcode), s(p.name), cat.get(String(p.category_id)) ?? "", n(p.price_1), n(p.price_2), n(p.price_3), n(p.price_4), n(p.price_5),
        n(p.stock), ...(withCost ? [n(p.cost_price), { f: `${cU}${r}*${cC}${r}`, v: units * cost }, { f: `IF(${cP3}${r}=0,"",(${cP3}${r}-${cC}${r})/${cP3}${r})`, v: p3 ? (p3 - cost) / p3 : "" }] : []),
        yes(p.active), s(p.description), url ? { v: "Ver foto", link: url } : "", xDate(p.created_at), s(p.id)];
    }),
  };
  // Resumen por categoría, con gráfico (las unidades y el valor salen de lo exportado).
  const byCat = new Map<string, { n: number; units: number; value: number }>();
  for (const p of rows) {
    const k = cat.get(String(p.category_id)) ?? "Sin categoría";
    const a = byCat.get(k) ?? { n: 0, units: 0, value: 0 };
    const u = Math.max(0, n(p.stock) ?? 0);
    a.n++; a.units += u; a.value += u * (n(p.cost_price) ?? 0);
    byCat.set(k, a);
  }
  const catRows = [...byCat.entries()].sort((a, b) => b[1].units - a[1].units);
  const porCategoria: XSheet = {
    name: "Por categoría",
    head: ["Categoría", "Productos", "Unidades", ...(withCost ? ["Valor inventario"] : [])],
    rows: catRows.map(([k, a]) => [k, a.n, a.units, ...(withCost ? [Math.round(a.value)] : [])]),
    totals: true,
    columns: [undefined, { total: "sum" }, { total: "sum" }, ...(withCost ? [{ total: "sum" as const }] : [])],
    charts: catRows.length > 1 ? [{ kind: "bar", title: "Unidades por categoría", catCol: 0, valCols: [2], maxRows: 12, at: { col: withCost ? 5 : 4, row: 0, cols: 8, rows: 16 } }] : [],
  };
  return [productos, porCategoria];
}

/** Indicador con fórmula sobre una columna de la tabla de una hoja; si esa columna no sale, solo el valor. */
export function kpiOn(sheets: XSheet[], sheet: string, col: string, k: Omit<XKpi, "formula">, fn: (ref: string) => string): XKpi {
  const sh = sheets.find((x) => x.name === sheet);
  return sh?.head.includes(col) ? { ...k, formula: fn(tableCol(`{tabla:${sheet}}`, col)) } : k;
}

/**
 * Indicadores de la portada. Los valores salen de las hojas como se armaron (`raw`); la fórmula, de como van a salir
 * (`final`: con columnas ocultas o renombradas, el indicador queda solo con su valor).
 */
export function productKpis(final: XSheet[], raw: XSheet[] = final): XKpi[] {
  const p = raw.find((x) => x.name === "Productos");
  if (!p) return [];
  const at = (h: string) => p.head.indexOf(h);
  const num = (v: XCell) => { const x = v && typeof v === "object" && "v" in v ? Number(v.v) : Number(v); return Number.isFinite(x) ? x : 0; };
  const sum = (h: string) => (at(h) < 0 ? 0 : p.rows.reduce((a, r) => a + num(r[at(h)]), 0));
  const out: XKpi[] = [{ label: "Productos", value: p.rows.length, type: "int" }];
  if (at(UNITS) >= 0) {
    out.push(kpiOn(final, "Productos", UNITS, { label: "Unidades", value: sum(UNITS), type: "int" }, (ref) => `SUBTOTAL(109,${ref})`));
    const none = p.rows.filter((r) => num(r[at(UNITS)]) <= 0).length;
    out.push(kpiOn(final, "Productos", UNITS, { label: "Sin unidades", value: none, type: "int", hint: "Productos con 0 o menos" }, (ref) => `COUNTIF(${ref},"<=0")`));
  }
  if (at(VALUE) >= 0) out.push(kpiOn(final, "Productos", VALUE, { label: "Valor del inventario (al costo)", value: Math.round(sum(VALUE)), type: "money" }, (ref) => `SUBTOTAL(109,${ref})`));
  return out;
}
