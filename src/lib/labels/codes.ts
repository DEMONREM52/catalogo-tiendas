/**
 * QR y códigos de barras para etiquetas, pensados para térmicas:
 *  - Cada módulo (cuadrito del QR o barra más delgada) mide un número ENTERO de puntos de la impresora
 *    (a 203 dpi, 1 punto = 0,125 mm). Así salen nítidos, sin barras de distinto grosor.
 *  - El QR siempre es cuadrado; nunca se estira.
 *  - Si no cabe de forma legible, se dice por qué y qué hacer; nunca se corta ni se cambia el contenido.
 *
 * Generan: QR con «qrcode» (el que ya usa RemHub) y barras con «jsbarcode» (sus codificaciones, sin dibujar).
 */
import { create as createQr } from "qrcode";
import JsBarcode from "jsbarcode";
import { bwipNow } from "./bwip";
import { dotsToMm, mmToDots, type BarcodeFormat, type Ecc, type Symbology } from "./types";

export type CodeIssue = { level: "error" | "warn"; message: string };

// ------------------------------------------------------------------ QR, Data Matrix y PDF417
/** Cuadrícula de módulos. En QR y Data Matrix cols = rows; PDF417 es más ancho que alto. `size` = cols. */
export type QrMatrix = { size: number; cols: number; rows: number; dark: (x: number, y: number) => boolean };

export function qrMatrix(content: string, ecc: Ecc = "M"): QrMatrix {
  const qr = createQr(content, { errorCorrectionLevel: ecc });
  const size = qr.modules.size;
  const data = qr.modules.data;
  return { size, cols: size, rows: size, dark: (x, y) => Boolean(data[y * size + x]) };
}

export const SYMBOLOGIES: Array<{ key: Symbology; label: string; hint: string }> = [
  { key: "qr", label: "QR", hint: "Lo lee cualquier celular. Enlaces, WhatsApp, texto." },
  { key: "datamatrix", label: "Data Matrix", hint: "Cuadrado y muy pequeño: ideal para piezas, joyería y frascos. Lo leen los lectores 2D (no todos los celulares)." },
  { key: "pdf417", label: "PDF417", hint: "Rectangular, de varias filas: cabe en etiquetas bajitas. Lo leen los lectores 2D (como la cédula)." },
];

/** Mensaje en español para los errores del generador (bwip-js). */
export function bwipError(e: unknown, what: string): string {
  const raw = e instanceof Error ? e.message : String(e);
  const m = /^bwipp\.(\w+)#\d+:\s*(.*)$/.exec(raw);
  const code = m?.[1] ?? "";
  const detail = m?.[2] ?? raw;
  const ai = /^AI (\d+):/.exec(detail)?.[1];
  const inAi = ai ? ` en el (${ai})` : "";
  if (code === "GS1aiMissingOpenParen" || code === "GS1missingAIs") return "GS1-128 lleva cada dato con su identificador entre paréntesis, por ejemplo (01)07701234567890(10)LOTE1(17)271231.";
  if (code === "GS1badChecksum") return `El dígito de control${inAi} no es correcto.`;
  if (code === "GS1valueTooShort") return `Faltan caracteres${inAi}.`;
  if (code === "GS1valueTooLong") return `Sobran caracteres${inAi}.`;
  if (/GS1badMonth|GS1badDay|GS1badDate/.test(code)) return `La fecha${inAi} no es válida: va como AAMMDD (271231 = 31/12/2027).`;
  if (/GS1bad\w*character|GS1bad\w*Character|CSET/.test(code + detail)) return `Hay un carácter que no se permite${inAi} (sin tildes, Ñ ni espacios).`;
  if (/GS1unknownAI|GS1badAIStructure|GS1aiNotFound/i.test(code)) return `Ese identificador${inAi} no existe en GS1. Revisa el número entre paréntesis.`;
  if (/GS1\w*(Missing|Required|Requires|Exclusive)/i.test(code)) return `Falta o sobra un dato que exige GS1${inAi}: ${detail}`;
  if (/GS1/.test(code)) return `GS1-128${inAi}: ${detail}`;
  if (/TooLong|tooLong|NoValidSymbol|noValidSymbol/i.test(code)) return `Es demasiado contenido para un ${what}. Acórtalo o usa un enlace.`;
  return `No se pudo generar el ${what}: ${detail}`;
}

const ONLY_LATIN1 = /^[\u0000-ÿ]*$/;
const cache2d = new Map<string, QrMatrix | string>();
function remember(key: string, v: QrMatrix | string) {
  if (cache2d.size > 400) cache2d.clear();
  cache2d.set(key, v);
  return v;
}

/** Matriz de un Data Matrix o PDF417 (null: el generador aún no ha cargado; string: el error). */
function bwipMatrix(content: string, sym: "datamatrix" | "pdf417", columns: number): QrMatrix | string | null {
  const key = `${sym}|${columns}|${content}`;
  const hit = cache2d.get(key);
  if (hit) return hit;
  const what = sym === "pdf417" ? "PDF417" : "Data Matrix";
  if (!ONLY_LATIN1.test(content)) return remember(key, `El ${what} no lleva emojis ni símbolos especiales (sí tildes y Ñ). Quítalos o usa un QR.`);
  const bw = bwipNow();
  if (!bw) return null;
  try {
    const r = bw.raw(sym, content, sym === "pdf417" ? { columns } : {})[0];
    // pixs trae cada fila UNA vez; pixy es el alto total (en PDF417 cada fila mide 3 módulos: se repite).
    const cols = r?.pixx ?? 0, pixs = r?.pixs ?? [];
    const base = cols ? Math.floor(pixs.length / cols) : 0;
    const mult = base ? Math.max(1, Math.round((r?.pixy ?? base) / base)) : 0;
    if (!cols || !base || base * cols !== pixs.length) return remember(key, `No se pudo generar el ${what}.`);
    return remember(key, { size: cols, cols, rows: base * mult, dark: (x, y) => pixs[Math.floor(y / mult) * cols + x] === 1 });
  } catch (e) {
    return remember(key, bwipError(e, what));
  }
}

export type QrLayout =
  | { ok: true; n: number; cols: number; rows: number; moduleDots: number; moduleMm: number; sideMm: number; widthMm: number; heightMm: number; quiet: number; matrix: QrMatrix; issues: CodeIssue[] }
  | { ok: false; pending?: boolean; issues: CodeIssue[] };

/** El generador de Data Matrix y PDF417 se está cargando (se vuelve a dibujar al llegar). */
const PENDING: QrLayout = { ok: false, pending: true, issues: [{ level: "warn", message: "Preparando el generador de códigos…" }] };

/** Cuánto mide el código 2D en una caja de boxW × boxH mm a esa resolución (módulos de puntos enteros). */
export function layoutQr(content: string, ecc: Ecc, quiet: number, boxW: number, boxH: number, dpi: number, symbology: Symbology = "qr"): QrLayout {
  const label = symbology === "datamatrix" ? "Data Matrix" : symbology === "pdf417" ? "PDF417" : "QR";
  if (!content.trim()) return { ok: false, issues: [{ level: "error", message: `El ${label} está vacío: dile qué debe llevar.` }] };
  const q = Math.max(0, Math.min(8, Math.round(quiet)));
  const wDots = Math.floor(mmToDots(boxW, dpi) + 1e-6);
  const hDots = Math.floor(mmToDots(boxH, dpi) + 1e-6);
  const fit = (m: QrMatrix) => Math.min(Math.floor(wDots / (m.cols + 2 * q)), Math.floor(hDots / (m.rows + 2 * q)));

  let matrix: QrMatrix;
  if (symbology === "qr") {
    try {
      matrix = qrMatrix(content, ecc);
    } catch {
      return { ok: false, issues: [{ level: "error", message: `Es demasiado texto para un QR (${content.length} caracteres). Acórtalo o usa un enlace.` }] };
    }
  } else if (symbology === "datamatrix") {
    const m = bwipMatrix(content, "datamatrix", 0);
    if (m === null) return PENDING;
    if (typeof m === "string") return { ok: false, issues: [{ level: "error", message: m }] };
    matrix = m;
  } else {
    // PDF417: se prueba con 1 a 20 columnas y se queda la forma que deja los módulos más grandes en la caja.
    let best: QrMatrix | null = null, bestDots = -1, lastErr = "";
    for (let c = 1; c <= 20; c++) {
      const m = bwipMatrix(content, "pdf417", c);
      if (m === null) return PENDING;
      if (typeof m === "string") { lastErr = m; continue; }
      const d = fit(m);
      if (d > bestDots) { best = m; bestDots = d; }
    }
    if (!best) return { ok: false, issues: [{ level: "error", message: lastErr || "No se pudo generar el PDF417." }] };
    matrix = best;
  }

  const moduleDots = fit(matrix);
  const issues: CodeIssue[] = [];
  if (moduleDots < 1) {
    const needW = dotsToMm((matrix.cols + 2 * q) * 2, dpi), needH = dotsToMm((matrix.rows + 2 * q) * 2, dpi);
    const size = matrix.cols === matrix.rows ? `${needW.toFixed(1)} mm` : `${needW.toFixed(1)} × ${needH.toFixed(1)} mm`;
    return { ok: false, issues: [{ level: "error", message: `El ${label} no cabe: con ${matrix.cols}×${matrix.rows} módulos necesita al menos ${size}. Agrándalo o pon menos texto.` }] };
  }
  const moduleMm = dotsToMm(moduleDots, dpi);
  if (moduleDots < 2 || moduleMm < 0.25) {
    issues.push({ level: "warn", message: `${label} muy denso: cada módulo mide ${moduleMm.toFixed(2)} mm (${moduleDots} punto). Puede no leerse; agrándalo o pon menos texto.` });
  }
  if (symbology === "pdf417" && q < 2) issues.push({ level: "warn", message: "El PDF417 pide 2 módulos de margen blanco: súbelo si el lector falla." });
  const widthMm = moduleMm * (matrix.cols + 2 * q), heightMm = moduleMm * (matrix.rows + 2 * q);
  return { ok: true, n: matrix.cols, cols: matrix.cols, rows: matrix.rows, moduleDots, moduleMm, sideMm: widthMm, widthMm, heightMm, quiet: q, matrix, issues };
}

/** Los módulos oscuros como un solo trazo SVG en unidades de módulo (se escala con transform). */
export function qrPath(m: QrMatrix, quiet: number): string {
  let d = "";
  const cols = m.cols ?? m.size, rows = m.rows ?? m.size;
  for (let y = 0; y < rows; y++) {
    let x = 0;
    while (x < cols) {
      if (!m.dark(x, y)) { x++; continue; }
      const start = x;
      while (x < cols && m.dark(x, y)) x++;
      d += `M${start + quiet} ${y + quiet}h${x - start}v1h-${x - start}z`;
    }
  }
  return d;
}

// ------------------------------------------------------------------ códigos de barras
export const BARCODE_FORMATS: Array<{ key: BarcodeFormat; label: string; hint: string; commercial?: boolean }> = [
  { key: "CODE128", label: "CODE128 (automático)", hint: "Letras, números, espacios y signos. El más usado para referencias." },
  { key: "CODE128A", label: "CODE128 A", hint: "Mayúsculas, números y signos de control." },
  { key: "CODE128B", label: "CODE128 B", hint: "Mayúsculas, minúsculas, números y signos." },
  { key: "CODE128C", label: "CODE128 C", hint: "Solo números en cantidad par (más compacto)." },
  { key: "CODE39", label: "CODE39", hint: "Mayúsculas, números, espacio y - . $ / + %. Más ancho que CODE128." },
  { key: "EAN13", label: "EAN-13", hint: "12 o 13 números. Solo si el código está registrado en GS1.", commercial: true },
  { key: "EAN8", label: "EAN-8", hint: "7 u 8 números. Solo si está registrado en GS1.", commercial: true },
  { key: "UPC", label: "UPC-A", hint: "11 o 12 números. Solo si está registrado en GS1.", commercial: true },
  { key: "UPCE", label: "UPC-E", hint: "6 u 8 números. Solo si está registrado en GS1.", commercial: true },
  { key: "ITF14", label: "ITF-14", hint: "13 o 14 números (cajas). Solo si está registrado en GS1.", commercial: true },
  {
    key: "GS1_128", label: "GS1-128 (con lote, vencimiento…)", commercial: true,
    hint: "Cada dato con su identificador entre paréntesis: (01) GTIN de 14, (10) lote, (17) vence AAMMDD, (21) serial. Ej.: (01){barras}(10)L2611(17)271231. El GTIN debe estar registrado en GS1.",
  },
  { key: "ITF", label: "ITF (2 de 5 intercalado)", hint: "Números en cantidad par." },
  { key: "codabar", label: "Codabar", hint: "Números y - $ : / . + (bibliotecas, laboratorios)." },
  { key: "MSI", label: "MSI", hint: "Solo números (estanterías)." },
  { key: "pharmacode", label: "Pharmacode", hint: "Un número de 3 a 131070 (farmacéutico)." },
];

const FORMAT_RULE: Partial<Record<BarcodeFormat, string>> = {
  CODE128: "CODE128 admite letras sin tilde, números, espacios y signos básicos (sin Ñ ni tildes).",
  CODE128A: "CODE128 A admite mayúsculas sin tilde, números y signos.",
  CODE128B: "CODE128 B admite letras sin tilde, números y signos.",
  CODE128C: "CODE128 C solo admite números en cantidad par.",
  CODE39: "CODE39 solo admite mayúsculas, números, espacio y - . $ / + %.",
  EAN13: "EAN-13 son 12 números (el dígito de control se calcula) o 13 con el dígito correcto.",
  EAN8: "EAN-8 son 7 números (el dígito se calcula) u 8 con el dígito correcto.",
  UPC: "UPC-A son 11 números (el dígito se calcula) o 12 con el dígito correcto.",
  UPCE: "UPC-E son 6 u 8 números válidos.",
  ITF14: "ITF-14 son 13 números (el dígito se calcula) o 14 con el dígito correcto.",
  ITF: "ITF solo admite números en cantidad par.",
  codabar: "Codabar solo admite números y - $ : / . +",
  MSI: "MSI solo admite números.",
  pharmacode: "Pharmacode es un número de 3 a 131070.",
};

const CHARSET: Partial<Record<BarcodeFormat, RegExp>> = {
  CODE128: /^[\x20-\x7E]+$/,
  CODE128B: /^[\x20-\x7E]+$/,
  CODE128A: /^[\x20-\x5F]+$/,
  CODE128C: /^(\d\d)+$/,
  CODE39: /^[0-9A-Z \-.$/+%]+$/,
  EAN13: /^\d{12,13}$/, EAN8: /^\d{7,8}$/, UPC: /^\d{11,12}$/, UPCE: /^\d{6}$|^\d{8}$/, ITF14: /^\d{13,14}$/,
  ITF: /^(\d\d)+$/, MSI: /^\d+$/, pharmacode: /^\d{1,6}$/,
  codabar: /^[A-D]?[0-9\-$:/.+]+[A-D]?$/,
};

export type Encoded = { ok: true; bits: string; text: string } | { ok: false; error: string; pending?: boolean };

/** GS1-128 con el generador (valida identificadores, largos, fechas y dígitos de control). */
function encodeGs1(content: string): Encoded {
  // El EAN-13 de {barras} se vuelve GTIN-14 con un 0 adelante: (01)7701234567890 → (01)07701234567890.
  const text = content.replace(/\(01\)(\d{13})(?!\d)/g, "(01)0$1");
  const bw = bwipNow();
  if (!bw) return { ok: false, pending: true, error: "Preparando el generador de códigos…" };
  try {
    const sbs = bw.raw("gs1-128", text, {})[0]?.sbs ?? [];
    if (!sbs.length) return { ok: false, error: "No se pudo generar el GS1-128." };
    const bits = sbs.map((w, i) => (i % 2 === 0 ? "1" : "0").repeat(Math.max(1, Math.round(w)))).join("");
    return { ok: true, bits, text };
  } catch (e) {
    return { ok: false, error: bwipError(e, "GS1-128") };
  }
}

/** Las barras (1 = barra, 0 = espacio) de un contenido; el contenido nunca se cambia. */
export function encodeBarcode(content: string, format: BarcodeFormat): Encoded {
  if (!content) return { ok: false, error: "El código de barras está vacío." };
  if (format === "GS1_128") return encodeGs1(content);
  // Revisión propia: la librería pasa CODE39 a mayúsculas y toma «É» como control en CODE128 (cambiaría el
  // contenido sin avisar). Aquí solo pasa lo que se puede codificar tal cual.
  const allowed = CHARSET[format];
  if (allowed && !allowed.test(content)) return { ok: false, error: FORMAT_RULE[format] ?? "Ese contenido no se puede poner en este formato." };
  let valid = true;
  const target: { encodings?: Array<{ data: string; text?: string }> } = {};
  try {
    JsBarcode(target as unknown as SVGElement, content, { format, valid: (v: boolean) => { valid = v; }, displayValue: false } as never);
  } catch {
    valid = false;
  }
  const enc = target.encodings ?? [];
  if (!valid || !enc.length) return { ok: false, error: FORMAT_RULE[format] ?? "Ese contenido no se puede poner en este formato." };
  const bits = enc.map((e) => e.data).join("");
  if (!/^[01]+$/.test(bits)) return { ok: false, error: "No se pudo generar el código." };
  // Texto legible: en EAN/UPC/ITF-14 con el dígito de control (calculado si no venía).
  const full: Partial<Record<BarcodeFormat, number>> = { EAN13: 13, EAN8: 8, UPC: 12, ITF14: 14 };
  const len = full[format];
  const text = len && content.length === len - 1 ? content + gs1CheckDigit(content) : content;
  return { ok: true, bits, text };
}

/** Dígito de control GS1 (EAN, UPC, ITF-14): pesos 3 y 1 desde la derecha. */
export function gs1CheckDigit(digits: string): string {
  let sum = 0;
  [...digits].reverse().forEach((d, i) => { sum += Number(d) * (i % 2 === 0 ? 3 : 1); });
  return String((10 - (sum % 10)) % 10);
}

export type BarcodeLayout =
  | { ok: true; bits: string; text: string; moduleDots: number; moduleMm: number; widthMm: number; quiet: number; issues: CodeIssue[] }
  | { ok: false; pending?: boolean; issues: CodeIssue[] };

/** Cuánto mide el código a lo ancho con módulos de puntos enteros; si no cabe, por qué y qué hacer. */
export function layoutBarcode(content: string, format: BarcodeFormat, quiet: number, boxW: number, dpi: number): BarcodeLayout {
  const enc = encodeBarcode(content, format);
  if (!enc.ok) return enc.pending ? { ok: false, pending: true, issues: [{ level: "warn", message: enc.error }] } : { ok: false, issues: [{ level: "error", message: enc.error }] };
  const q = Math.max(0, Math.min(20, Math.round(quiet)));
  const L = enc.bits.length;
  const avail = Math.floor(mmToDots(boxW, dpi) + 1e-6);
  const moduleDots = Math.floor(avail / (L + 2 * q));
  if (moduleDots < 1) {
    const need = dotsToMm(L + 2 * q, dpi);
    return {
      ok: false,
      issues: [{
        level: "error",
        message: `«${content}» no cabe en ${boxW.toFixed(1)} mm: este código necesita al menos ${need.toFixed(1)} mm a ${dpi} dpi. `
          + "Usa un QR (cabe en menos espacio), una etiqueta más ancha, menos margen blanco o un formato más compacto.",
      }],
    };
  }
  const moduleMm = dotsToMm(moduleDots, dpi);
  const issues: CodeIssue[] = [];
  if (moduleMm < 0.19) {
    issues.push({ level: "warn", message: `Barras muy delgadas (${moduleMm.toFixed(3)} mm). Algunos lectores no las leen: prueba con tu lector, ensancha el código o usa un QR.` });
  }
  if (q < 10) issues.push({ level: "warn", message: `Margen blanco de ${q} módulos (el estándar pide 10). Si el lector falla, súbelo.` });
  return { ok: true, bits: enc.bits, text: enc.text, moduleDots, moduleMm, widthMm: moduleMm * (L + 2 * q), quiet: q, issues };
}

/** Las barras como rectángulos SVG en unidades de módulo (alto 1; se escala con transform). */
export function barsPath(bits: string, quiet: number): string {
  let d = "";
  let i = 0;
  while (i < bits.length) {
    if (bits[i] !== "1") { i++; continue; }
    const s = i;
    while (i < bits.length && bits[i] === "1") i++;
    d += `M${s + quiet} 0h${i - s}v1h-${i - s}z`;
  }
  return d;
}
