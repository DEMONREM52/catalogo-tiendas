import { test } from "node:test";
import assert from "node:assert/strict";
import { PHOTO_SIZES, photoPx, stockSheetHtml, type SheetRow } from "../../src/app/dashboard/inventario/stock-sheet";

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

test("la foto sale del tamaño elegido; un tamaño raro queda en el pequeño", () => {
  const rows = [row({ image: "https://x/a.jpg" })];
  assert.match(stockSheetHtml({ ...base, rows }), /img\{width:30px;height:30px;/, "sin elegir, pequeña como antes");
  for (const s of PHOTO_SIZES) assert.match(stockSheetHtml({ ...base, rows, photoSize: s.px }), new RegExp(`img\\{width:${s.px}px;height:${s.px}px;`));
  assert.match(stockSheetHtml({ ...base, rows, photoSize: 9999 }), /img\{width:30px;height:30px;/);
  assert.equal(photoPx("56"), 56);
  assert.equal(photoPx(undefined), 30);
});

test("el texto va escapado y sin productos lo dice", () => {
  const html = stockSheetHtml({ ...base, filters: "Búsqueda: «<b>»", rows: [row({ name: `MESA "X" <A&B>` })] });
  assert.match(html, /MESA &quot;X&quot; &lt;A&amp;B&gt;/);
  assert.match(html, /«&lt;b&gt;»/);
  assert.match(stockSheetHtml({ ...base, rows: [] }), /No hay productos con unidades/);
});

test("sin lista elegida no hay precios; con lista sale precio, total por producto y valor de lo que hay", () => {
  const rows = [row({ name: "OLLA", qty: 3, price: 53000 }), row({ name: "ROTA", qty: -2, price: 10000 }), row({ name: "NUEVA", qty: 4, price: 0 })];
  const plain = stockSheetHtml({ ...base, rows });
  assert.doesNotMatch(plain, /\$/);
  assert.match(plain, /sin precios ni costos/);
  const html = stockSheetHtml({ ...base, rows, priceLevel: 1 });
  assert.match(html, /<th class="r">Precio P1<\/th><th class="r">Total<\/th>/);
  assert.match(html, /<td class="r">\$53\.000<\/td><td class="r">\$159\.000<\/td>/);
  assert.match(html, /<td class="r">\$10\.000<\/td><td class="r">\$0<\/td>/, "los negativos no suman valor");
  assert.match(html, /Valor a precio P1 <b>\$159\.000<\/b>/);
  assert.match(html, /Sin precio <b>1<\/b>/);
  assert.match(html, /<td class="r m">—<\/td>/);
  assert.match(html, /<td colspan="4">Total<\/td><td class="r">5<\/td><td><\/td><td class="r">\$159\.000<\/td>/);
  assert.match(html, /con precios P1 del punto, sin costos/);
  assert.doesNotMatch(html, /costo unit|Costo<\/th>/i);
});
