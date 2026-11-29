import test from "node:test";
import assert from "node:assert/strict";
import { parseSmartQr, smartQrUrl } from "@/lib/scan/smart-qr";
import { parseScan } from "@/lib/scan/parse";
import { productLabelData } from "@/lib/labels/data";

test("el enlace del QR inteligente: llave + código (codificado)", () => {
  assert.equal(smartQrUrl("https://remhub.co", "ZM4K7", "RV1359"), "https://remhub.co/q/ZM4K7/RV1359");
  assert.equal(smartQrUrl("https://remhub.co/", "ZM4K7", "W 0806/A"), "https://remhub.co/q/ZM4K7/W%200806%2FA");
  assert.equal(smartQrUrl("https://remhub.co", "ZM4K7", ""), "", "sin código no hay enlace");
  assert.equal(smartQrUrl("https://remhub.co", "zm4", "RV1"), "", "llave inválida");
});

test("el lector de RemHub saca el código", () => {
  assert.deepEqual(parseSmartQr("https://remhub.co/q/ZM4K7/RV1359"), { key: "ZM4K7", code: "RV1359" });
  assert.deepEqual(parseSmartQr("https://remhub.co/q/ZM4K7/W%200806%2FA\r\n"), { key: "ZM4K7", code: "W 0806/A" });
  assert.deepEqual(parseSmartQr("HTTPS://REMHUB.CO/Q/zm4k7/RV1359"), { key: "ZM4K7", code: "RV1359" }, "mayúsculas o bloq mayús");
  assert.deepEqual(parseSmartQr("remhub.co/q/ZM4K7/1359"), { key: "ZM4K7", code: "1359" }, "sin https");
  assert.deepEqual(parseSmartQr("https://www.remhub.co/q/ZM4K7/RV1359/"), { key: "ZM4K7", code: "RV1359" });
});

test("lector configurado en inglés sobre teclado en español: «/» sale «-» y «:» sale «Ñ»", () => {
  assert.deepEqual(parseSmartQr("httpsÑ--remhub.co-q-ZM4K7-RV1359"), { key: "ZM4K7", code: "RV1359" });
  assert.deepEqual(parseSmartQr("httpsñ--remhub.co-q-ZM4K7-RV1359"), { key: "ZM4K7", code: "RV1359" });
});

test("letra por letra (lector USB): apenas llega el código empieza a servir", () => {
  const url = "https://remhub.co/q/ZM4K7/RV1359";
  const prefix = "https://remhub.co/q/ZM4K7/";
  for (let i = 1; i < prefix.length; i++) assert.equal(parseSmartQr(url.slice(0, i)), null, url.slice(0, i));
  assert.deepEqual(parseSmartQr(`${prefix}R`), { key: "ZM4K7", code: "R" });
});

test("no confunde otras cosas con un QR inteligente", () => {
  assert.equal(parseSmartQr("RV1359"), null);
  assert.equal(parseSmartQr("https://remhub.co/lavitrina/producto/RV1359"), null);
  assert.equal(parseSmartQr("https://remhub.co.sitio-raro.com/q/ZM4K7/RV1359"), null);
  assert.equal(parseSmartQr("https://otro.com/q/ZM4K7/RV1359"), null);
  assert.equal(parseSmartQr("https://remhub.co/q/ZM0K7/RV1359"), null, "0 no va en las llaves");
  assert.equal(parseSmartQr("https://remhub.co/q/ZM4K/RV1359"), null, "llave de 4");
});

test("parseScan (cámara y modos de escaneo): el QR inteligente es un código con su llave", () => {
  assert.deepEqual(parseScan("https://remhub.co/q/ZM4K7/RV1359\n"), { kind: "code", code: "RV1359", raw: "https://remhub.co/q/ZM4K7/RV1359\n", qrKey: "ZM4K7" });
  assert.equal(parseScan("https://lavitrina.remhub.co/q/ZM4K7/RV1359").kind, "code");
});

test("la etiqueta: {qr_inteligente} con la llave del punto; sin código usa el N.º", () => {
  const p = { id: "x", name: "ZAPATERO", sku: "RV1359", barcode: null, product_no: 1359, prices: [1, 2, 20000, 4, 5] };
  assert.equal(productLabelData(p, { store: "T", qrKey: "ZM4K7", level: 3 }).qr_inteligente, "https://remhub.co/q/ZM4K7/RV1359");
  assert.equal(productLabelData({ ...p, sku: null }, { store: "T", qrKey: "ZM4K7", level: 3 }).qr_inteligente, "https://remhub.co/q/ZM4K7/1359");
  assert.equal(productLabelData(p, { store: "T", level: 3 }).qr_inteligente, "", "sin llave, vacío (no se imprime)");
});
