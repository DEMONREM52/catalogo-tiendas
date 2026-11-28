/**
 * Diseño de una exportación (Data Studio §4): qué columnas salen, en qué orden y con qué nombre, el tema de color,
 * la portada, las fotos y los filtros. Es lo que se guarda en una plantilla (erp_export_templates, 20261354).
 * Probado en tests/data/export-layout.test.ts.
 *
 * Una plantilla hecha antes de que existiera una columna nueva la muestra al final (no la esconde): así nadie
 * pierde datos sin darse cuenta.
 */
import type { XSheet } from "./xlsx";

export type LayoutCol = { src: string; label?: string; hide?: boolean };
export type SheetLayout = { cols: LayoutCol[] };
export type ExportLayout = {
  sheets?: Record<string, SheetLayout>;
  theme?: string;
  /** Portada «Resumen» (por defecto sí). */
  summary?: boolean;
  photos?: boolean;
  filters?: Record<string, string>;
};

/** Las columnas de una hoja tal como salen (sin plantilla). */
export function sheetColumns(sheet: Pick<XSheet, "head">): LayoutCol[] {
  return sheet.head.map((src) => ({ src }));
}

/** Las columnas de la hoja con la plantilla encima: primero las de la plantilla (en su orden), luego las nuevas. */
export function mergeColumns(sheet: Pick<XSheet, "head">, layout?: SheetLayout): LayoutCol[] {
  const known = new Set(sheet.head);
  const used = new Set<string>();
  const out: LayoutCol[] = [];
  for (const c of layout?.cols ?? []) {
    if (!known.has(c.src) || used.has(c.src)) continue;
    used.add(c.src);
    out.push({ src: c.src, ...(c.label && c.label.trim() && c.label.trim() !== c.src ? { label: c.label.trim().slice(0, 60) } : {}), ...(c.hide ? { hide: true } : {}) });
  }
  for (const src of sheet.head) if (!used.has(src)) out.push({ src });
  return out;
}

const letters = (i: number) => { let s = ""; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const indexOf = (l: string) => [...l].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/**
 * Una fórmula por fila con las letras de las columnas en su nuevo lugar (C2*D2 → B2*C2). Null si usa una columna
 * que ya no sale, otra hoja o nombres de tabla (entonces se deja el valor calculado).
 */
export function remapFormula(f: string, pos: Map<number, number>): string | null {
  if (/[[!]/.test(f)) return null;
  let broken = false;
  // Fuera de los textos entre comillas: una letra (A-XFD) seguida del número de fila, que no sea parte de un nombre (LOG10( no).
  const out = f.split(/("[^"]*")/).map((part) => (part.startsWith('"') ? part : part.replace(/(?<![A-Za-z0-9_.])(\$?)([A-Z]{1,3})(\$?\d+)(?![A-Za-z0-9_(])/g, (_m, d: string, col: string, row: string) => {
    const to = pos.get(indexOf(col));
    if (to === undefined) { broken = true; return _m; }
    return `${d}${letters(to)}${row}`;
  }))).join("");
  return broken ? null : out;
}

/** La hoja con las columnas elegidas, ordenadas y renombradas (las fórmulas por fila siguen a sus columnas). */
export function applyLayout(sheet: XSheet, layout?: SheetLayout): XSheet {
  if (!layout?.cols?.length) return sheet;
  const cols = mergeColumns(sheet, layout).filter((c) => !c.hide);
  if (!cols.length) return { ...sheet, head: [], rows: sheet.rows.map(() => []), columns: [], widths: undefined, charts: [] };
  const idx = cols.map((c) => sheet.head.indexOf(c.src));
  const identity = idx.length === sheet.head.length && idx.every((v, i) => v === i);
  // Nombres únicos (Excel no arma la tabla con encabezados repetidos).
  const seen = new Map<string, number>();
  const head = cols.map((c) => {
    const base = c.label ?? c.src;
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    return n === 1 ? base : `${base} (${n})`;
  });
  const pos = new Map(idx.map((from, to) => [from, to]));
  const charts = (sheet.charts ?? []).flatMap((ch) => {
    const cat = pos.get(ch.catCol);
    const vals = ch.valCols.map((v) => pos.get(v));
    if (cat === undefined || vals.some((v) => v === undefined)) return [];
    return [{ ...ch, catCol: cat, valCols: vals as number[] }];
  });
  return {
    ...sheet,
    head,
    rows: sheet.rows.map((r) => idx.map((i) => {
      const v = r[i];
      if (identity || !v || typeof v !== "object" || !("f" in v)) return v;
      const f = remapFormula(v.f, pos);
      return f === null ? v.v ?? null : { ...v, f };
    })),
    columns: sheet.columns ? idx.map((i) => sheet.columns![i]) : undefined,
    widths: sheet.widths ? idx.map((i) => sheet.widths![i]) : undefined,
    charts,
  };
}

/** ¿Se podrá volver a importar? (con nombres cambiados u ocultando la columna que reconoce el registro, no). */
export function reimportWarning(sheet: Pick<XSheet, "head">, layout: SheetLayout | undefined, keyCols: string[] = []): string | null {
  const cols = mergeColumns(sheet, layout);
  if (cols.some((c) => !c.hide && c.label)) return "Con columnas renombradas, este archivo ya no se puede volver a importar tal cual.";
  const hiddenKey = cols.find((c) => c.hide && keyCols.includes(c.src));
  if (hiddenKey) return `Sin «${hiddenKey.src}», al volver a importarlo el registro se reconoce por otra columna.`;
  return null;
}

/** Limpia lo que llega de la base o de otra persona antes de usarlo (una plantilla nunca rompe la exportación). */
export function cleanLayout(v: unknown): ExportLayout {
  if (!v || typeof v !== "object") return {};
  const o = v as Record<string, unknown>;
  const out: ExportLayout = {};
  if (typeof o.theme === "string" && o.theme.length <= 20) out.theme = o.theme;
  if (typeof o.summary === "boolean") out.summary = o.summary;
  if (typeof o.photos === "boolean") out.photos = o.photos;
  if (o.filters && typeof o.filters === "object") {
    out.filters = Object.fromEntries(Object.entries(o.filters as Record<string, unknown>).filter(([k, x]) => k.length <= 40 && typeof x === "string" && x.length <= 200)) as Record<string, string>;
  }
  if (o.sheets && typeof o.sheets === "object") {
    out.sheets = {};
    for (const [name, sl] of Object.entries(o.sheets as Record<string, unknown>).slice(0, 20)) {
      const cols = Array.isArray((sl as SheetLayout)?.cols) ? (sl as SheetLayout).cols : [];
      out.sheets[name] = {
        cols: cols.slice(0, 200).filter((c) => c && typeof c.src === "string").map((c) => ({
          src: c.src, ...(typeof c.label === "string" && c.label.trim() ? { label: c.label.trim().slice(0, 60) } : {}), ...(c.hide === true ? { hide: true } : {}),
        })),
      };
    }
  }
  return out;
}
