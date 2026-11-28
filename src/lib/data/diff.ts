/**
 * Antes → después de un registro al importar (terceros, proveedores, categorías en «Importar y exportar»).
 * Solo cuentan los campos que trae el archivo: una celda vacía (null) nunca borra. Probado en tests/data/diff.test.ts.
 */
export type FieldChange = { field: string; label: string; before: unknown; after: unknown };
type Row = Record<string, unknown>;

/** Cómo se ve un valor en la revisión. */
export const showValue = (v: unknown) => (v === null || v === undefined || v === "" ? "(vacío)" : Array.isArray(v) ? v.join(", ") || "(vacío)" : typeof v === "boolean" ? (v ? "Sí" : "No") : String(v));

export function sameValue(a: unknown, b: unknown) {
  if (typeof b === "number") return a !== null && a !== undefined && a !== "" && Number(a) === b;
  const n = (v: unknown) => (Array.isArray(v) ? v.map(String).sort().join("|") : v === null || v === undefined ? "" : String(v).trim());
  return n(a) === n(b);
}

/** Los campos que cambian: solo los que trae el archivo (null = no vino) y que son distintos de lo actual. */
export function diffRow(cur: Row, data: Row, labels: Record<string, string>): FieldChange[] {
  const out: FieldChange[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (k.startsWith("_") || v === null || v === undefined || !(k in labels)) continue;
    if (!sameValue(cur[k], v)) out.push({ field: k, label: labels[k], before: cur[k] ?? null, after: v });
  }
  return out;
}
