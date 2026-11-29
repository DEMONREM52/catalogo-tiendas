"use client";

/** Búsqueda exacta por código en la base (casilla «Código»). La regla y la casilla están en code-match.ts. */
import { supabaseBrowser } from "@/lib/supabase/client";
import { codeKey, hasExactCode, type CodedProduct } from "./code-match";

export { codeKey, codeSearchOn, hasExactCode, setCodeSearch, useCodeSearch, type CodedProduct } from "./code-match";

// ------------------------------------------------------------------ búsqueda exacta en la base
export type CodeHit = { id: string; name: string; sku: string | null; barcode: string | null; product_no: number | null; active: boolean; how: string };

/** Productos con ese código exacto según la base. null: la base aún no tiene la función (migración 20261355). */
export async function lookupCode(storeId: string, code: string, activeOnly = false): Promise<CodeHit[] | null> {
  if (!codeKey(code)) return [];
  const { data, error } = await supabaseBrowser().rpc("erp_product_code_lookup", { p_store: storeId, p_code: code, p_active_only: activeOnly });
  if (error) {
    if (/Could not find the function|schema cache|does not exist/i.test(error.message)) return null;
    throw error;
  }
  const res = (data ?? {}) as { ok?: boolean; items?: CodeHit[]; message?: string };
  if (res.ok === false) throw new Error(res.message ?? "No se pudo buscar el código.");
  return res.items ?? [];
}

/**
 * Corre la búsqueda normal de un buscador y deja SOLO los productos con ese código exacto.
 * Los buscadores de la base ponen primero el código exacto; si uno solo se encuentra por un código
 * anterior (que la búsqueda normal no mira), se pide por su código actual. Sirve para cualquier
 * buscador que devuelva filas con `id`.
 */
export async function exactCodeSearch<T extends { id: string }>(
  storeId: string,
  query: string,
  run: (q: string) => Promise<T[]>,
  opts: { activeOnly?: boolean; lookup?: (q: string) => Promise<CodeHit[] | null> } = {},
): Promise<T[]> {
  const q = query.trim();
  if (!codeKey(q)) return [];
  const hits = await (opts.lookup ? opts.lookup(q) : lookupCode(storeId, q, opts.activeOnly ?? false));
  const rows = await run(q);
  // Sin la función en la base: la regla exacta sobre lo que trajo la búsqueda normal.
  if (hits === null) return rows.filter((r) => hasExactCode(r as CodedProduct, q));
  const order = new Map(hits.map((h, i) => [h.id, i]));
  const found = new Map(rows.filter((r) => order.has(r.id)).map((r) => [r.id, r]));
  const missing = hits.filter((h) => !found.has(h.id)).slice(0, 5);
  for (const h of missing) {
    const extra = await run(h.sku || h.barcode || String(h.product_no ?? ""));
    const row = extra.find((r) => r.id === h.id);
    if (row) found.set(h.id, row);
  }
  return [...found.values()].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

/** Un id que no existe: para pedir «ninguno» con `.in("id", …)`. */
const NO_ID = "00000000-0000-0000-0000-000000000000";

/** Qué productos tienen ese código: sus ids o, sin la función en la base, un filtro de PostgREST. */
export type CodeFilter = { ids: string[] } | { or: string };

export async function codeFilter(storeId: string, term: string, activeOnly = false): Promise<CodeFilter> {
  const hits = await lookupCode(storeId, term, activeOnly);
  if (hits) return { ids: hits.length ? hits.map((h) => h.id) : [NO_ID] };
  // Sin la función: código o código de barras idénticos (y el N.º interno si es un número).
  const t = term.trim().replace(/[,()*%]/g, "");
  const or = [`sku.ilike.${t}`, `barcode.eq.${t}`];
  if (/^\d{1,9}$/.test(t)) or.push(`product_no.eq.${t}`);
  return { or: or.join(",") };
}

type CodeFilterable<Q> = { in(column: string, values: readonly string[]): Q; or(filters: string): Q };

/**
 * Para consultas directas a «products»: deja solo los productos del filtro. Es síncrona a propósito:
 * una consulta de Supabase devuelta por una función async se ejecutaría sola (es «thenable»).
 */
export function applyCodeFilter<Q extends CodeFilterable<Q>>(query: Q, f: CodeFilter): Q {
  return "ids" in f ? query.in("id", f.ids) : query.or(f.or);
}
