"use client";

/**
 * Casilla «Código» de los buscadores de productos (pedido 29/11/2026): con ella encendida se busca SOLO
 * el código exacto. 1598 trae el producto 1598 y nunca el 15980 ni «LLAVE 1598».
 *
 * Cuenta como código exacto (sin mayúsculas, tildes ni espacios; el «#» del inicio no cuenta):
 *   el código del producto (RV1598), su N.º interno solo (1598), el código de barras, los códigos
 *   anteriores (los que tenía antes de los códigos automáticos) y los códigos de proveedor.
 *
 * La casilla se recuerda en el equipo y es la misma en todos los buscadores.
 * Este archivo no carga Supabase (lo pueden usar las páginas públicas); la consulta a la base está en code-search.ts.
 */
import { useSyncExternalStore } from "react";

// ------------------------------------------------------------------ la regla (igual a product__code_key)
const ACCENTS: Record<string, string> = { á: "a", é: "e", í: "i", ó: "o", ú: "u", ü: "u", ñ: "n", à: "a", è: "e", ì: "i", ò: "o", ù: "u" };

/** Llave de un código para comparar exacto (la misma regla de la base). */
export function codeKey(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[áéíóúüñàèìòù]/g, (c) => ACCENTS[c] ?? c)
    .replace(/^#+/, "")
    .replace(/\s+/g, "");
}

export type CodedProduct = {
  id?: string;
  sku?: string | null;
  barcode?: string | null;
  product_no?: number | null;
  legacy_codes?: string[] | null;
  supplier_code?: string | null;
};

/** ¿Este producto tiene EXACTAMENTE ese código? (para listas que ya están en el equipo). */
export function hasExactCode(p: CodedProduct, query: string): boolean {
  const k = codeKey(query);
  if (!k) return false;
  if (codeKey(p.sku) === k || codeKey(p.barcode) === k) return true;
  if (p.product_no != null && String(p.product_no) === k) return true;
  if (p.supplier_code && codeKey(p.supplier_code) === k) return true;
  return (p.legacy_codes ?? []).some((c) => codeKey(c) === k);
}

// ------------------------------------------------------------------ la casilla (una para todos los buscadores)
const STORAGE_KEY = "rh.codeSearch";
const listeners = new Set<() => void>();
let memory: boolean | null = null;

function read(): boolean {
  if (memory !== null) return memory;
  try {
    memory = window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    memory = false;
  }
  return memory;
}

export function setCodeSearch(on: boolean) {
  memory = on;
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
  } catch {
    /* sin almacenamiento: queda solo en esta pestaña */
  }
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) { memory = null; fn(); }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

/** ¿Está encendida la casilla «Código»? (misma en todos los buscadores de este equipo). */
export function useCodeSearch(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, read, () => false);
  return [on, setCodeSearch];
}

/** Para código que no es un componente (fuentes de búsqueda). */
export function codeSearchOn(): boolean {
  return typeof window !== "undefined" && read();
}
