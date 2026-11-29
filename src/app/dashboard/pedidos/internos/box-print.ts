/**
 * Impresión de cajas de un pedido interno: carta, tirilla o ADHESIVO de guía de la medida que tenga
 * cada tienda (lo elige el usuario: 10×15, 10×10… o la que escriba). Se recuerda en este equipo.
 * Sin dependencias (lo usan el panel y la hoja /documento/pedido-interno/[id]/cajas).
 */

export type GuidePrefs = {
  /** Ancho y alto del adhesivo en mm. */
  w: number;
  h: number;
  /** Qué lleva la etiqueta. */
  contenido: boolean;
  qr: boolean;
  logo: boolean;
  origen: boolean;
};

export const GUIDE_DEFAULT: GuidePrefs = { w: 100, h: 150, contenido: true, qr: true, logo: true, origen: true };
export const GUIDE_PRESETS: Array<{ w: number; h: number; label: string }> = [
  { w: 100, h: 150, label: "10 × 15 cm" },
  { w: 100, h: 100, label: "10 × 10 cm" },
  { w: 100, h: 50, label: "10 × 5 cm" },
  { w: 75, h: 50, label: "7,5 × 5 cm" },
];
/** Límites razonables: más chico no se lee; más grande que una carta no cabe en la impresora. */
export const GUIDE_MIN = 40;
export const GUIDE_MAX_W = 216;
export const GUIDE_MAX_H = 300;

const KEY = "rh.boxGuide";

export function clampGuide(p: Partial<GuidePrefs>): GuidePrefs {
  const n = (v: unknown, d: number, max: number) => {
    const x = Math.round(Number(v));
    return Number.isFinite(x) && x > 0 ? Math.min(max, Math.max(GUIDE_MIN, x)) : d;
  };
  return {
    w: n(p.w, GUIDE_DEFAULT.w, GUIDE_MAX_W),
    h: n(p.h, GUIDE_DEFAULT.h, GUIDE_MAX_H),
    contenido: p.contenido ?? GUIDE_DEFAULT.contenido,
    qr: p.qr ?? GUIDE_DEFAULT.qr,
    logo: p.logo ?? GUIDE_DEFAULT.logo,
    origen: p.origen ?? GUIDE_DEFAULT.origen,
  };
}

/** null = todavía no se ha elegido la medida en este equipo (la hoja no imprime sola: primero se ajusta). */
export function loadGuide(): GuidePrefs | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? clampGuide(JSON.parse(raw) as Partial<GuidePrefs>) : null;
  } catch {
    return null;
  }
}

export function saveGuide(p: GuidePrefs) {
  try { window.localStorage.setItem(KEY, JSON.stringify(clampGuide(p))); } catch { /* sin almacenamiento */ }
}

/**
 * Cuántas líneas del contenido caben en el adhesivo (las fuentes se escalan con la medida).
 * Lo que no cabe sale como «…y N más»: la lista completa va en la hoja carta.
 */
export function guideLayout(w: number, h: number, opts: { qr: boolean; contenido: boolean; fragile: boolean; logo: boolean }) {
  const u = Math.min(w, h) / 100; // mm por «unidad»: todo crece o se achica con el adhesivo
  const pad = Math.max(2, 3 * u);
  const fs = {
    title: Math.max(5, 13 * u),
    to: Math.max(3.4, 8 * u),
    from: Math.max(2.6, 4.6 * u),
    info: Math.max(2.4, 3.9 * u),
    list: Math.max(2.3, 3.4 * u),
    foot: Math.max(2, 2.8 * u),
  };
  const qr = opts.qr ? Math.min(w * 0.36, h * 0.32, 44) : 0;
  const titleBlock = fs.title * 1.05 + fs.info * 1.3 * 2 + (opts.logo ? fs.info * 1.3 : 0);
  const head = Math.max(qr, titleBlock)
    + fs.to * 1.15 * 1.6 + fs.from * 1.3 + fs.info * 1.3
    + (opts.fragile ? fs.to * 1.5 : 0) + fs.foot * 1.4 + 4;
  const avail = h - pad * 2 - head;
  const lines = opts.contenido ? Math.max(0, Math.floor(avail / (fs.list * 1.3)) - 1) : 0;
  return { u, pad, fs, qr, lines };
}

export type BoxPrintFormat = "carta" | "pos80" | "pos58" | "guia";

/** Enlace a la hoja de impresión (abre en otra pestaña e imprime sola si ya hay medida). */
export function boxPrintUrl(requestId: string, opts: { que: "todo" | "cajas" | "sin-caja" | "consolidado" | "etiquetas"; formato: BoxPrintFormat; cajas?: number[]; extra?: Record<string, string> }) {
  const u = new URLSearchParams({ que: opts.que, formato: opts.formato, auto: "1", ...(opts.extra ?? {}) });
  if (opts.cajas?.length) u.set("cajas", opts.cajas.join(","));
  return `/documento/pedido-interno/${requestId}/cajas?${u.toString()}`;
}
