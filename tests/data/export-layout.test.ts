import test from "node:test";
import assert from "node:assert/strict";
import { applyLayout, cleanLayout, mergeColumns, reimportWarning, remapFormula } from "../../src/lib/data/export-layout";
import type { XSheet } from "../../src/lib/data/xlsx";

const SHEET: XSheet = {
  name: "Productos",
  head: ["Referencia", "Nombre", "Unidades", "Costo", "Valor"],
  rows: [["A-1", "OLLA", 2, 1000, { f: "C2*D2", v: 2000 }]],
  columns: [{ type: "code" }, undefined, undefined, { type: "money" }, { total: "sum" }],
  charts: [{ kind: "column", title: "Valor", catCol: 1, valCols: [4] }],
};

test("sin plantilla la hoja sale igual", () => {
  assert.equal(applyLayout(SHEET, undefined), SHEET);
  assert.deepEqual(mergeColumns(SHEET).map((c) => c.src), SHEET.head);
});

test("ocultar, mover y renombrar columnas (con su formato y su gráfico)", () => {
  const out = applyLayout(SHEET, { cols: [{ src: "Nombre", label: "Producto" }, { src: "Valor" }, { src: "Referencia" }, { src: "Unidades", hide: true }, { src: "Costo", hide: true }] });
  assert.deepEqual(out.head, ["Producto", "Valor", "Referencia"]);
  assert.deepEqual(out.rows[0], ["OLLA", 2000, "A-1"], "la fórmula sin sus columnas (Unidades, Costo ocultas) queda con su valor");
  assert.deepEqual(out.columns, [undefined, { total: "sum" }, { type: "code" }]);
  assert.deepEqual(out.charts, [{ kind: "column", title: "Valor", catCol: 0, valCols: [1] }]);
});

test("las fórmulas siguen a sus columnas al mover u ocultar otras", () => {
  const out = applyLayout(SHEET, { cols: [{ src: "Referencia", hide: true }, { src: "Valor" }, { src: "Nombre" }, { src: "Unidades" }, { src: "Costo" }] });
  assert.deepEqual(out.head, ["Valor", "Nombre", "Unidades", "Costo"]);
  assert.deepEqual(out.rows[0][0], { f: "C2*D2", v: 2000 }, "C (Unidades) y D (Costo) quedaron otra vez en C y D");
  const moved = applyLayout(SHEET, { cols: [{ src: "Costo" }, { src: "Unidades" }] });
  assert.deepEqual(moved.rows[0][moved.head.indexOf("Valor")], { f: "B2*A2", v: 2000 });
  assert.equal(remapFormula('IF(G2=0,"C2",(G2-F2)/G2)', new Map([[6, 1], [5, 0]])), 'IF(B2=0,"C2",(B2-A2)/B2)', "los textos entre comillas no se tocan");
  assert.equal(remapFormula("LOG10(C2)", new Map([[2, 0]])), "LOG10(A2)", "LOG10 es una función, no una celda");
  assert.equal(remapFormula("SUBTOTAL(109,T1[Valor])", new Map()), null);
});

test("sin mover nada, las fórmulas siguen siendo fórmulas; un gráfico sin su columna se quita", () => {
  const same = applyLayout(SHEET, { cols: SHEET.head.map((src) => ({ src })) });
  assert.deepEqual(same.rows[0][4], { f: "C2*D2", v: 2000 });
  const noVal = applyLayout(SHEET, { cols: [{ src: "Valor", hide: true }] });
  assert.deepEqual(noVal.charts, []);
});

test("columna nueva que la plantilla no conocía: sale al final; columna que ya no existe: se ignora", () => {
  const cols = mergeColumns(SHEET, { cols: [{ src: "Nombre" }, { src: "Vieja" }, { src: "Referencia" }] });
  assert.deepEqual(cols.map((c) => c.src), ["Nombre", "Referencia", "Unidades", "Costo", "Valor"]);
});

test("nombres repetidos se numeran; renombrar avisa que no se reimporta; ocultar el ID también avisa", () => {
  const out = applyLayout(SHEET, { cols: [{ src: "Nombre", label: "Dato" }, { src: "Referencia", label: "dato" }] });
  assert.deepEqual(out.head.slice(0, 2), ["Dato", "dato (2)"]);
  assert.match(reimportWarning(SHEET, { cols: [{ src: "Nombre", label: "Producto" }] }) ?? "", /renombradas/);
  assert.match(reimportWarning(SHEET, { cols: [{ src: "Referencia", hide: true }] }, ["Referencia"]) ?? "", /se reconoce por otra/);
  assert.equal(reimportWarning(SHEET, { cols: [{ src: "Costo", hide: true }] }, ["Referencia"]), null);
});

test("una plantilla dañada o maliciosa no rompe nada", () => {
  assert.deepEqual(cleanLayout(null), {});
  const c = cleanLayout({ theme: "x".repeat(99), summary: "sí", sheets: { Productos: { cols: [{ src: "Nombre", label: "  P  ", hide: "true" }, { nope: 1 }] } }, filters: { cat: "A", big: "x".repeat(500), n: 5 } });
  assert.deepEqual(c, { filters: { cat: "A" }, sheets: { Productos: { cols: [{ src: "Nombre", label: "P" }] } } });
});
