"use client";

import type { LabelLine } from "./products";

/**
 * Borrador de Etiquetas (pedido del usuario 30/11/2026: «que guarde como un borrador lo último»).
 * La lista (productos y cantidades), de dónde vino y el punto de los precios se guardan solos en este equipo y por
 * tienda con cada cambio; al volver a Etiquetas sin un enlace nuevo, se recupera tal cual. Se borra con «Vaciar»
 * o a los 30 días. Solo guarda identificadores y cantidades: los nombres y los precios se leen otra vez de la base.
 */
export type LabelDraft = {
  at: string;
  lines: LabelLine[];
  source: string | null;
  point: string;
  /** Si vino de un pedido interno: para volver a pedir los precios del punto que lo recibe (20261358). */
  ref: { pedido: string; point: string } | null;
};

const MAX_AGE_MS = 30 * 24 * 3600_000;
const MAX_LINES = 2000;
const key = (storeId: string) => `remhub:label-draft:${storeId}`;
const UUID = /^[0-9a-f-]{36}$/i;

export function readLabelDraft(storeId: string): LabelDraft | null {
  try {
    const raw = window.localStorage.getItem(key(storeId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<LabelDraft>;
    if (!d || !Array.isArray(d.lines) || !d.at) return null;
    if (Date.now() - new Date(d.at).getTime() > MAX_AGE_MS) { window.localStorage.removeItem(key(storeId)); return null; }
    const lines = d.lines
      .filter((l) => l && UUID.test(String(l.product_id ?? "")))
      .map((l) => ({ product_id: String(l.product_id), qty: Math.max(1, Math.min(5000, Math.round(Number(l.qty) || 1))) }))
      .slice(0, MAX_LINES);
    if (!lines.length) return null;
    const ref = d.ref && UUID.test(String(d.ref.pedido ?? "")) ? { pedido: String(d.ref.pedido), point: String(d.ref.point ?? "") } : null;
    return { at: d.at, lines, source: typeof d.source === "string" ? d.source : null, point: typeof d.point === "string" ? d.point : "", ref };
  } catch {
    return null;
  }
}

export function saveLabelDraft(storeId: string, draft: Omit<LabelDraft, "at">) {
  try {
    if (!draft.lines.length) window.localStorage.removeItem(key(storeId));
    else window.localStorage.setItem(key(storeId), JSON.stringify({ ...draft, lines: draft.lines.slice(0, MAX_LINES), at: new Date().toISOString() }));
  } catch {
    /* sin almacenamiento (ventana privada, lleno): la pantalla sigue funcionando */
  }
}
