/**
 * Generador de Data Matrix, PDF417 y GS1-128 (bwip-js, MIT). Es grande, así que se carga SOLO cuando
 * una etiqueta usa uno de esos códigos; QR y los demás códigos de barras no lo necesitan.
 *
 * El motor (codes.ts) es síncrono: si el generador aún no llegó, dice «preparando» y la pantalla
 * vuelve a dibujar cuando termina de cargar (useBwipReady). Antes de imprimir se espera con loadBwip().
 */
import type { LabelDesign } from "./types";

export type BwipRaw = Array<{ pixs?: number[]; pixx?: number; pixy?: number; sbs?: number[] }>;
export type BwipModule = { raw: (bcid: string, text: string, opts?: Record<string, unknown>) => BwipRaw };

let mod: BwipModule | null = null;
let loading: Promise<BwipModule> | null = null;
const listeners = new Set<() => void>();

export function bwipNow(): BwipModule | null {
  return mod;
}

/** Para pruebas en Node: entrega el módulo ya cargado. */
export function setBwip(m: BwipModule | null) {
  mod = m;
  listeners.forEach((l) => l());
}

export function loadBwip(): Promise<BwipModule> {
  if (mod) return Promise.resolve(mod);
  loading ??= import("bwip-js/browser")
    .then((m) => {
      const x = ((m as { default?: unknown }).default ?? m) as BwipModule;
      setBwip(x);
      return x;
    })
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}

export function subscribeBwip(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** ¿Este diseño lleva un código que necesita el generador? */
export function needsBwip(design: LabelDesign | null | undefined): boolean {
  return Boolean(design?.elements.some((e) =>
    (e.type === "qr" && (e.symbology ?? "qr") !== "qr") || (e.type === "barcode" && e.format === "GS1_128")));
}
