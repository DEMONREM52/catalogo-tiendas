// Label Studio: Data Matrix, PDF417 y GS1-128.
// Cada código se dibuja con el motor real (el mismo SVG que se imprime) y se LEE de vuelta con un lector
// independiente (ZXing): debe dar exactamente el contenido original.
import test from "node:test";
import assert from "node:assert/strict";
import bwipjs from "bwip-js/node";
import {
  BarcodeFormat as ZFormat, BinaryBitmap, Code128Reader, DataMatrixReader, DecodeHintType, HybridBinarizer, PDF417Reader, RGBLuminanceSource,
} from "@zxing/library";
import { setBwip, needsBwip, type BwipModule } from "../../src/lib/labels/bwip";
import { encodeBarcode, layoutBarcode, layoutQr } from "../../src/lib/labels/codes";
import { renderLabel } from "../../src/lib/labels/render";
import { approxMeasure } from "../../src/lib/labels/text-fit";
import { newBarcode, newQr, normalizeDesign } from "../../src/lib/labels/templates";
import type { LabelDesign } from "../../src/lib/labels/types";

const DPI = 203;

// ---------------------------------------------------------------- lector (solo para comprobar)
/** Saca del SVG el trazo del código: celdas oscuras en unidades de módulo. */
function cellsFromSvg(svg: string) {
  const m = /<path d="([^"]+)" transform="translate\([\d.]+ [\d.]+\) scale\(([\d.]+)(?: [\d.]+)?\)"/.exec(svg);
  assert.ok(m, "hay un código en el SVG");
  const cells = new Set<string>();
  let maxX = 0, maxY = 0;
  for (const run of m[1].matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    const x0 = Number(run[1]), y = Number(run[2]), len = Number(run[3]);
    for (let x = x0; x < x0 + len; x++) { cells.add(`${x},${y}`); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  }
  return { cells, maxX, maxY };
}

/** Pinta las celdas en una imagen (escala y margen blanco) y la lee con ZXing. */
function read(svg: string, kind: "datamatrix" | "pdf417" | "code128", rowsFor1d = 30): string | null {
  const { cells, maxX, maxY } = cellsFromSvg(svg);
  const scale = 4, quiet = 10;
  const cols = maxX + 1, rows = kind === "code128" ? rowsFor1d : maxY + 1;
  const w = (cols + quiet * 2) * scale, h = (rows + quiet * 2) * scale;
  const lum = new Uint8ClampedArray(w * h).fill(255);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!cells.has(`${x},${kind === "code128" ? 0 : y}`)) continue;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) lum[((y + quiet) * scale + dy) * w + (x + quiet) * scale + dx] = 0;
  }
  const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, w, h)));
  const hints = new Map<DecodeHintType, unknown>([[DecodeHintType.PURE_BARCODE, true], [DecodeHintType.TRY_HARDER, true]]);
  try {
    const reader = kind === "datamatrix" ? new DataMatrixReader() : kind === "pdf417" ? new PDF417Reader() : new Code128Reader();
    if (kind === "code128") { hints.set(DecodeHintType.POSSIBLE_FORMATS, [ZFormat.CODE_128]); hints.set(DecodeHintType.ASSUME_GS1, true); }
    if (kind === "code128") return (reader as Code128Reader).decode(bitmap, hints).getText();
    return (reader as DataMatrixReader).decode(bitmap, hints).getText();
  } catch {
    return null;
  }
}

const design = (els: LabelDesign["elements"], w = 50, h = 30): LabelDesign => ({ v: 1, w, h, elements: els });
const svgOf = (d: LabelDesign, data: Record<string, string> = {}) => renderLabel({ design: d, data, dpi: DPI, measure: approxMeasure });

// ---------------------------------------------------------------- sin generador: espera, nunca imprime vacío
test("Sin el generador cargado: dice «preparando» (aviso) y no dibuja un código a medias", () => {
  setBwip(null);
  const dm = layoutQr("RYL ZP21", "M", 1, 20, 20, DPI, "datamatrix");
  assert.equal(dm.ok, false);
  assert.ok(!dm.ok && dm.pending);
  const gs = layoutBarcode("(01)07701234567897", "GS1_128", 10, 60, DPI);
  assert.ok(!gs.ok && gs.pending);
  const r = svgOf(design([newQr({ id: "a", w: 20, h: 20, content: "X", symbology: "datamatrix" })]));
  assert.ok(!r.body.includes("<path"), "no hay módulos dibujados");
  assert.ok(r.issues.some((i) => /Preparando/.test(i.message)));
  // El QR normal no depende del generador.
  assert.equal(layoutQr("RYL ZP21", "M", 1, 20, 20, DPI).ok, true);
});

test("needsBwip: solo los diseños con Data Matrix, PDF417 o GS1-128 cargan el generador", () => {
  assert.equal(needsBwip(design([newQr({ id: "a" })])), false);
  assert.equal(needsBwip(design([newBarcode({ id: "b" })])), false);
  assert.equal(needsBwip(design([newQr({ id: "a", symbology: "pdf417" })])), true);
  assert.equal(needsBwip(design([newBarcode({ id: "b", format: "GS1_128" })])), true);
});

// ---------------------------------------------------------------- con generador
test("Data Matrix: se lee de vuelta exacto (referencias, tildes y Ñ) y es cuadrado", () => {
  setBwip(bwipjs as unknown as BwipModule);
  for (const content of ["RYL ZP21", "MASAJEADOR DE CUELLO DE MANITOS ZP21", "7701234567890", "ÑANDÚ CAMIÓN", "https://remhub.co/lavitrina/producto/529"]) {
    const r = svgOf(design([newQr({ id: "dm", x: 1, y: 1, w: 25, h: 25, content, symbology: "datamatrix" })]));
    assert.deepEqual(r.issues.filter((i) => i.level === "error"), [], content);
    assert.equal(read(r.body, "datamatrix"), content);
    const lay = layoutQr(content, "M", 1, 25, 25, DPI, "datamatrix");
    assert.ok(lay.ok && lay.cols === lay.rows && lay.widthMm <= 25 + 1e-9);
  }
});

test("PDF417: se lee de vuelta y elige columnas según la caja (ancha y bajita)", () => {
  const content = "MASAJEADOR DE CUELLO DE MANITOS ZP21 | Ref ZP21 | $50.000 | Lote 2611";
  const r = svgOf(design([newQr({ id: "p", x: 1, y: 1, w: 56, h: 12, content, quiet: 2, symbology: "pdf417" })], 58, 14));
  assert.deepEqual(r.issues.filter((i) => i.level === "error"), []);
  assert.equal(read(r.body, "pdf417"), content);
  const wide = layoutQr(content, "M", 2, 56, 12, DPI, "pdf417");
  const tall = layoutQr(content, "M", 2, 20, 40, DPI, "pdf417");
  assert.ok(wide.ok && tall.ok);
  assert.ok(wide.ok && tall.ok && wide.cols > tall.cols, "más columnas en la caja ancha");
  assert.ok(wide.ok && wide.widthMm <= 56 + 1e-9 && wide.heightMm <= 12 + 1e-9);
});

test("Data Matrix y PDF417: avisos claros (emoji, no cabe, margen del PDF417)", () => {
  const emoji = layoutQr("hola 😀", "M", 1, 20, 20, DPI, "datamatrix");
  assert.ok(!emoji.ok && /emojis/.test(emoji.issues[0].message));
  const small = layoutQr("x".repeat(400), "M", 1, 4, 4, DPI, "datamatrix");
  assert.ok(!small.ok && /no cabe|demasiado/i.test(small.issues[0].message), JSON.stringify(small));
  const p = layoutQr("ABC", "M", 0, 40, 10, DPI, "pdf417");
  assert.ok(p.ok && p.issues.some((i) => /2 módulos/.test(i.message)));
});

test("GS1-128: valida los identificadores (dígito de control, fechas, paréntesis) en español", () => {
  assert.match((encodeBarcode("07701234567897", "GS1_128") as { error: string }).error, /paréntesis/);
  assert.match((encodeBarcode("(01)07701234567890", "GS1_128") as { error: string }).error, /dígito de control en el \(01\)/);
  assert.match((encodeBarcode("(01)07701234567897(17)271340", "GS1_128") as { error: string }).error, /fecha en el \(17\)/);
  assert.match((encodeBarcode("(01)077012345678", "GS1_128") as { error: string }).error, /Faltan caracteres/);
  // {barras} de 13 (EAN-13) pasa a GTIN-14 con un 0 adelante; el texto lo muestra así.
  const e = encodeBarcode("(01)7701234567897(10)L001", "GS1_128");
  assert.ok(e.ok && e.text === "(01)07701234567897(10)L001");
});

test("GS1-128: se lee de vuelta como GS1 (FNC1 al inicio y separador después del lote)", () => {
  const d = design([newBarcode({ id: "g", x: 1, y: 1, w: 78, h: 14, content: "(01){barras}(10)L001(17)271231", format: "GS1_128", quiet: 10 })], 80, 16);
  const r = svgOf(d, { barras: "7701234567897" });
  assert.deepEqual(r.issues.filter((i) => i.level === "error"), []);
  const text = read(r.body, "code128");
  // Leído como GS1: «]C1» (FNC1 al inicio) y GS (carácter 29) después del lote, que es de largo variable.
  assert.equal(text, "]C1010770123456789710L001\u001d17271231");
});

test("Plantillas: se guardan y leen Data Matrix, PDF417 y GS1-128 (lo viejo sigue siendo QR)", () => {
  const d = normalizeDesign({
    w: 50, h: 30, elements: [
      { id: "a", type: "qr", content: "X", symbology: "datamatrix" },
      { id: "b", type: "qr", content: "X", symbology: "pdf417" },
      { id: "c", type: "qr", content: "X", symbology: "<script>" },
      { id: "d", type: "qr", content: "X" },
      { id: "e", type: "barcode", content: "(01)07701234567897", format: "GS1_128" },
    ],
  });
  const sym = d.elements.map((e) => (e.type === "qr" ? e.symbology ?? "qr" : e.type === "barcode" ? e.format : ""));
  assert.deepEqual(sym, ["datamatrix", "pdf417", "qr", "qr", "GS1_128"]);
});
