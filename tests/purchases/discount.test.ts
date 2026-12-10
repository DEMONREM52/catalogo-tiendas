import { test } from "node:test";
import assert from "node:assert/strict";
import {
  afterLineDisc, generalDiscountProblem, generalFactor, hasGeneralDiscount, hasLineDiscounts, netUnitCost, purchaseTotals,
} from "../../src/app/dashboard/inventario/purchase-discount";

const L = (qty: number, unit_cost: number, disc = 0, tax_rate = 0) => ({ qty, unit_cost, disc, tax_rate });

test("sin descuentos todo queda igual", () => {
  const lines = [L(5, 110000), L(10, 20000, 0, 19)];
  const t = purchaseTotals(lines, null);
  assert.equal(t.factor, 1);
  assert.equal(t.discount, 0);
  assert.equal(t.sub, 750000);
  assert.equal(t.tax, 38000);
  assert.equal(t.total, 788000);
  assert.equal(netUnitCost(lines[0], t.factor), 110000);
  assert.equal(hasLineDiscounts(lines), false);
  assert.equal(hasGeneralDiscount(null), false);
});

test("descuento por producto: el costo real baja", () => {
  const l = L(5, 110000, 10);
  assert.equal(afterLineDisc(l), 99000);
  const t = purchaseTotals([l], null);
  assert.equal(t.gross, 550000);
  assert.equal(t.lineDisc, 55000);
  assert.equal(t.sub, 495000);
  assert.equal(t.total, 495000);
});

test("descuento general en %, después del de cada producto y antes del IVA", () => {
  const lines = [L(2, 110000, 10), L(4, 20000, 0, 19)];
  const g = { kind: "pct" as const, value: 5 };
  const t = purchaseTotals(lines, g);
  assert.equal(netUnitCost(lines[0], t.factor), 94050);
  assert.equal(netUnitCost(lines[1], t.factor), 19000);
  assert.equal(t.sub, 2 * 94050 + 4 * 19000);
  // El IVA se calcula sobre el valor con descuento.
  assert.equal(t.tax, 4 * 19000 * 0.19);
  assert.equal(Math.round(t.gross - t.discount + t.tax), Math.round(t.total));
});

test("descuento general en pesos: se reparte según lo que vale cada línea", () => {
  const lines = [L(5, 110000)];
  const t = purchaseTotals(lines, { kind: "amount", value: 50000 });
  assert.equal(netUnitCost(lines[0], t.factor), 100000);
  assert.equal(t.sub, 500000);
  assert.equal(t.generalDisc, 50000);
  // Con dos líneas, la suma de lo descontado da el valor escrito (±1 peso por redondeo a centavos).
  const two = [L(3, 33333), L(7, 12500, 5)];
  const t2 = purchaseTotals(two, { kind: "amount", value: 10000 });
  assert.ok(Math.abs(t2.generalDisc - 10000) < 1, String(t2.generalDisc));
});

test("las líneas en 0 no cuentan para repartir el descuento", () => {
  const lines = [L(5, 110000), L(0, 999999)];
  assert.equal(generalFactor(lines, { kind: "amount", value: 55000 }), 0.9);
});

test("descuentos que no se pueden usar", () => {
  const lines = [L(1, 10000)];
  assert.match(generalDiscountProblem(lines, { kind: "pct", value: 100 }) ?? "", /100/);
  assert.match(generalDiscountProblem(lines, { kind: "amount", value: 10000 }) ?? "", /mayor/);
  assert.equal(generalDiscountProblem(lines, { kind: "amount", value: 9999 }), null);
  assert.equal(generalDiscountProblem(lines, { kind: "pct", value: 0 }), null);
  // Un % de producto fuera de rango se limita a 0–100.
  assert.equal(afterLineDisc({ unit_cost: 1000, disc: 150 }), 0);
  assert.equal(afterLineDisc({ unit_cost: 1000, disc: -5 }), 1000);
});
