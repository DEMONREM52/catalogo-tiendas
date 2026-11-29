// Casilla «Código»: búsqueda exacta por código (1598 nunca trae 15980). La regla del navegador es la
// misma de la base (product__code_key) y la búsqueda combinada solo deja lo exacto.
import test from "node:test";
import assert from "node:assert/strict";
import { codeKey, hasExactCode } from "../../src/lib/products/code-match";
import { exactCodeSearch, type CodeHit } from "../../src/lib/products/code-search";

test("codeKey: igual que product__code_key (minúsculas, sin tildes ni espacios, sin # al inicio)", () => {
  assert.equal(codeKey("  RV 1598 "), "rv1598");
  assert.equal(codeKey("#7701234567897"), "7701234567897");
  assert.equal(codeKey("##A-ÑÚ 1"), "a-nu1");
  assert.equal(codeKey("W 0806 RYL018"), "w0806ryl018");
  assert.equal(codeKey(null), "");
});

test("hasExactCode: 1598 trae el 1598 y nunca el 15980", () => {
  const a = { sku: "RV1598", barcode: null, product_no: 1598 };
  const b = { sku: "RV15980", barcode: null, product_no: 15980 };
  const c = { sku: "LLAVE-1598", barcode: null, product_no: 7 };
  for (const q of ["1598", "RV1598", "rv 1598", "#1598"]) {
    assert.deepEqual([a, b, c].filter((p) => hasExactCode(p, q)), [a], q);
  }
  assert.equal(hasExactCode(c, "LLAVE-1598"), true);
  assert.equal(hasExactCode({ sku: "RV3", legacy_codes: ["88130", "JOY3"] }, "joy3"), true, "código anterior");
  assert.equal(hasExactCode({ sku: "RV3", barcode: "7701234567897" }, "7701234567897"), true, "código de barras");
  assert.equal(hasExactCode({ sku: "RV3", supplier_code: "PROV-55" }, "prov-55"), true, "código de proveedor");
  assert.equal(hasExactCode(a, ""), false);
  assert.equal(hasExactCode(a, "159"), false);
});

type Row = { id: string; name: string; sku: string | null; product_no: number };
const ROWS: Row[] = [
  { id: "a", name: "OLLA", sku: "RV1598", product_no: 1598 },
  { id: "b", name: "OLLA GRANDE", sku: "RV15980", product_no: 15980 },
  { id: "c", name: "ANILLO", sku: "JY3", product_no: 3 },
];
// Búsqueda «normal» de mentiras: por pedazo (como la de la base, que trae parecidos).
const fuzzy = async (q: string) => ROWS.filter((r) => `${r.name} ${r.sku} ${r.product_no}`.toLowerCase().includes(q.toLowerCase()));
const hit = (r: Row, how = "code"): CodeHit => ({ id: r.id, name: r.name, sku: r.sku, barcode: null, product_no: r.product_no, active: true, how });

test("exactCodeSearch: deja solo los que la base dice que son exactos", async () => {
  const out = await exactCodeSearch("s", "1598", fuzzy, { lookup: async () => [hit(ROWS[0], "number")] });
  assert.deepEqual(out.map((r) => r.id), ["a"]);
});

test("exactCodeSearch: un código anterior (que la búsqueda normal no ve) se trae por su código actual", async () => {
  const asked: string[] = [];
  const run = async (q: string) => { asked.push(q); return fuzzy(q); };
  const out = await exactCodeSearch("s", "88130", run, { lookup: async () => [hit(ROWS[2], "previous")] });
  assert.deepEqual(out.map((r) => r.id), ["c"]);
  assert.deepEqual(asked, ["88130", "JY3"]);
});

test("exactCodeSearch: sin la función en la base, usa la regla exacta sobre lo que trajo la búsqueda", async () => {
  const out = await exactCodeSearch("s", "1598", fuzzy, { lookup: async () => null });
  assert.deepEqual(out.map((r) => r.id), ["a"]);
});

test("exactCodeSearch: nada exacto → nada (no muestra parecidos)", async () => {
  assert.deepEqual(await exactCodeSearch("s", "159", fuzzy, { lookup: async () => [] }), []);
  assert.deepEqual(await exactCodeSearch("s", "   ", fuzzy, { lookup: async () => [hit(ROWS[0])] }), []);
});
