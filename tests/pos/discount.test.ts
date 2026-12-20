import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPct, withDiscount } from "../../src/app/dashboard/pos/discount";

test("el descuento sale del precio de lista y se redondea a $100", () => {
  assert.equal(withDiscount(53000, 10), 47700);
  assert.equal(withDiscount(53000, 12), 46600); // 46.640 → 46.600
  assert.equal(withDiscount(53000, 12.5), 46400); // 46.375 → 46.400
  assert.equal(withDiscount(53000, 7), 49300); // 49.290 → 49.300
  assert.equal(withDiscount(60000, 5), 57000);
});

test("la casilla deja escribir el porcentaje con coma o punto, un decimal y menos de 100", () => {
  assert.deepEqual(cleanPct("12"), { t: "12", n: 12 });
  assert.deepEqual(cleanPct("12,5"), { t: "12,5", n: 12.5 });
  assert.deepEqual(cleanPct("7.5"), { t: "7,5", n: 7.5 });
  assert.deepEqual(cleanPct("5,55"), { t: "5,5", n: 5.5 });
  assert.deepEqual(cleanPct("100"), { t: "10", n: 10 });
  assert.deepEqual(cleanPct("-15%"), { t: "15", n: 15 });
});

test("vacío, cero o solo la coma no aplican descuento", () => {
  assert.deepEqual(cleanPct(""), { t: "", n: null });
  assert.deepEqual(cleanPct("0"), { t: "0", n: null });
  assert.deepEqual(cleanPct(","), { t: ",", n: null });
  assert.deepEqual(cleanPct("abc"), { t: "", n: null });
});
