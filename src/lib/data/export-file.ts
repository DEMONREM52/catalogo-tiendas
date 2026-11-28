/**
 * Descargas de una tabla desde cualquier pantalla (Data Studio §7).
 *  · exportTable: Excel profesional (tabla, tipos, totales, portada opcional). El motor se baja solo al exportar.
 *  · downloadCsvSafe: CSV para otros programas, con cada celda protegida contra fórmulas (=, +, -, @ al inicio).
 * Un texto nunca se vuelve fórmula: en el .xlsx va como texto literal y en el CSV con una comilla delante.
 */
import type { XCell, XColumn, XKpi } from "./xlsx";

export type TableExport = {
  title: string;
  /** Nombre de la hoja (por defecto el título). */
  sheet?: string;
  head: string[];
  rows: XCell[][];
  columns?: Array<XColumn | undefined>;
  /** Fila de totales al pie (plata y cantidades). Por defecto sí. */
  totals?: boolean;
  company?: string;
  filters?: Array<[string, string]>;
  notes?: string[];
  kpis?: XKpi[];
};

const stamp = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

/** Excel con portada (si hay filtros, notas o indicadores) y la tabla. */
export async function exportTable(fileBase: string, t: TableExport): Promise<void> {
  const { downloadXlsx } = await import("./xlsx");
  const withCover = Boolean(t.filters?.length || t.notes?.length || t.kpis?.length);
  const base = fileBase.replace(/\.(csv|xlsx)$/i, "");
  await downloadXlsx(`${/\d{4}-\d{2}-\d{2}/.test(base) ? base : `${base}-${stamp()}`}.xlsx`, {
    sheets: [{ name: (t.sheet ?? t.title).slice(0, 31), head: t.head, rows: t.rows, columns: t.columns, totals: t.totals ?? true }],
    meta: withCover ? { company: t.company, title: t.title, filters: t.filters, notes: t.notes, kpis: t.kpis } : { summary: false },
  });
}

/** Una celda de CSV: números tal cual; textos entre comillas y, si empiezan como fórmula, con una comilla delante. */
export function csvCell(v: unknown): string {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";,\n\r]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Texto CSV (con BOM para que Excel respete las tildes). */
export function csvText(head: string[], rows: unknown[][], sep = ";"): string {
  return "﻿" + [head, ...rows].map((r) => r.map(csvCell).join(sep)).join("\r\n");
}

export function downloadCsvSafe(fileName: string, head: string[], rows: unknown[][], sep = ";") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csvText(head, rows, sep)], { type: "text/csv;charset=utf-8" }));
  a.download = fileName.endsWith(".csv") ? fileName : `${fileName}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
