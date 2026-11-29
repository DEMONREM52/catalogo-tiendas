import test from "node:test";
import assert from "node:assert/strict";
import { GUIDE_DEFAULT, boxPrintUrl, clampGuide, guideLayout } from "../../src/app/dashboard/pedidos/internos/box-print";

test("la medida del adhesivo la elige el usuario, dentro de límites que se pueden imprimir", () => {
  assert.deepEqual(clampGuide({}), GUIDE_DEFAULT);
  assert.equal(clampGuide({ w: 80, h: 120 }).w, 80);
  assert.equal(clampGuide({ w: 10 }).w, 40, "muy chico: el mínimo");
  assert.equal(clampGuide({ w: 500, h: 900 }).w, 216);
  assert.equal(clampGuide({ h: 900 }).h, 300);
  assert.equal(clampGuide({ w: Number.NaN }).w, GUIDE_DEFAULT.w);
  assert.equal(clampGuide({ contenido: false }).contenido, false);
});

test("la letra y el contenido se adaptan al tamaño del adhesivo", () => {
  const big = guideLayout(100, 150, { qr: true, contenido: true, fragile: false, logo: false });
  const small = guideLayout(100, 50, { qr: true, contenido: true, fragile: false, logo: false });
  const square = guideLayout(100, 100, { qr: true, contenido: true, fragile: false, logo: false });
  assert.ok(big.lines > square.lines && square.lines >= small.lines, JSON.stringify([big.lines, square.lines, small.lines]));
  assert.ok(big.lines >= 10, "10×15 lleva una buena lista de contenido");
  assert.ok(small.fs.title < big.fs.title, "en el chico la letra es más pequeña");
  assert.ok(small.fs.list >= 2.3, "nunca menos de ~6,5 pt (se tiene que leer)");
  assert.equal(guideLayout(100, 150, { qr: true, contenido: false, fragile: false, logo: false }).lines, 0, "sin contenido, no hay lista");
  assert.ok(guideLayout(100, 150, { qr: true, contenido: true, fragile: true, logo: true }).lines < big.lines, "frágil y logo ocupan espacio");
  assert.equal(guideLayout(100, 150, { qr: false, contenido: true, fragile: false, logo: false }).qr, 0);
});

test("enlace para imprimir una caja", () => {
  assert.equal(boxPrintUrl("abc", { que: "etiquetas", formato: "guia", cajas: [3] }), "/documento/pedido-interno/abc/cajas?que=etiquetas&formato=guia&auto=1&cajas=3");
  assert.equal(boxPrintUrl("abc", { que: "cajas", formato: "carta" }), "/documento/pedido-interno/abc/cajas?que=cajas&formato=carta&auto=1");
});
