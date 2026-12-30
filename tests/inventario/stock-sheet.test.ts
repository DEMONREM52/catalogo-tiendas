import { test } from "node:test";
import assert from "node:assert/strict";
import { stockSheetHtml, type SheetRow } from "../../src/app/dashboard/inventario/stock-sheet";

const row = (p: Partial<SheetRow>): SheetRow => ({ name: "OLLA", sku: "V1", barcode: null, active: true, image: null, thumb: null, qty: 3, ...p });
const base = { place: "SEDE ZAMORA", store: "LA VITRINA", now: "30/12/2026, 10:00 a. m.", filters: "", photos: true };

test("la hoja dice el lugar, los totales y lo que hay de cada producto, sin precios", () => {
  const html = stockSheetHtml({ ...base, rows: [row({ name: "OLLA", qty: 3 }), row({ name: "SARTÉN", sku: "V2", qty: 1200 })] });
  assert.match(html, /Inventario de SEDE ZAMORA/);
  assert.match(html, /Productos <b>2<\/b>/);
  assert.match(html, /Unidades <b>1\.203<\/b>/);
  assert.match(html, /<td class="r n">1\.200<\/td>/);
  assert.match(html, /Contado/);
  assert.doesNotMatch(html, /\$|costo unit|precio de/i);
});

test("los negativos y los inactivos se marcan", () => {
  const html = stockSheetHtml({ ...base, rows: [row({ qty: -2 }), row({ name: "VIEJO", active: false })] });
  assert.match(html, /En negativo <b>1<\/b>/);
  assert.match(html, /<td class="r n neg">-2<\/td>/);
  assert.match(html, /VIEJO<\/b> <span class="m">\(inactivo\)/);
});

test("la foto usa la miniatura y vuelve a la original si falla; sin fotos no hay columna", () => {
  const withPhoto = stockSheetHtml({ ...base, rows: [row({ image: "https://x/a.jpg", thumb: "https://x/a.thumb.webp" })] });
  assert.match(withPhoto, /src="https:\/\/x\/a\.thumb\.webp"/);
  assert.match(withPhoto, /this\.src='https:\/\/x\/a\.jpg'/);
  assert.match(withPhoto, /<td colspan="4">Total/);
  const without = stockSheetHtml({ ...base, photos: false, rows: [row({ image: "https://x/a.jpg" })] });
  assert.doesNotMatch(without, /<img/);
  assert.match(without, /<td colspan="3">Total/);
});

test("el texto va escapado y sin productos lo dice", () => {
  const html = stockSheetHtml({ ...base, filters: "Búsqueda: «<b>»", rows: [row({ name: `MESA "X" <A&B>` })] });
  assert.match(html, /MESA &quot;X&quot; &lt;A&amp;B&gt;/);
  assert.match(html, /«&lt;b&gt;»/);
  assert.match(stockSheetHtml({ ...base, rows: [] }), /No hay productos con unidades/);
});
