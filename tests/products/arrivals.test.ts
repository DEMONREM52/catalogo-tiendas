import test from "node:test";
import assert from "node:assert/strict";
import { arrivedLabel, arrivedSince, collectArrivals, type PurchaseItemRow, type PurchaseRow } from "@/app/dashboard/products/arrivals";

// «📥 Lo último que llegó» en Productos: cada producto queda en el puesto de su último ingreso.

const pu = (id: string, number: number, created_at: string): PurchaseRow => ({ id, number, created_at, invoice_ref: null });
const it = (purchase_id: string, product_id: string, qty: number): PurchaseItemRow => ({ purchase_id, product_id, qty });

// Ingresos del más nuevo al más viejo (así los trae la base).
const purchases = [pu("c", 30, "2026-11-29T15:00:00Z"), pu("b", 20, "2026-11-20T15:00:00Z"), pu("a", 10, "2026-11-01T15:00:00Z")];
const items = [
  it("a", "carro", 5), it("a", "robot", 2),
  it("b", "tablet", 10), it("b", "carro", 3),
  it("c", "telefono", 40), it("c", "telefono", 8), it("c", "computador", 20),
];

test("orden: lo del último ingreso primero; cada producto con su ingreso más reciente", () => {
  const seen = new Set<string>();
  const r = collectArrivals(purchases, items, seen, 100);
  assert.deepEqual(r.order, ["telefono", "computador", "tablet", "carro", "robot"]);
  assert.equal(r.used, 3);
  assert.equal(r.arrivals.carro.number, 20, "el carro llegó en el #10 y otra vez en el #20: cuenta el #20");
  assert.equal(r.arrivals.carro.qty, 3, "con las unidades de ese ingreso, no de los viejos");
  assert.equal(r.arrivals.telefono.qty, 48, "dos líneas del mismo producto en un ingreso se suman");
  assert.equal(r.arrivals.telefono.at, "2026-11-29T15:00:00Z");
  assert.deepEqual(r.order.map((id) => r.arrivals[id].rank), [0, 1, 2, 3, 4]);
});

test("por tandas: no parte un ingreso y no repite lo que ya salió", () => {
  const seen = new Set<string>();
  const first = collectArrivals(purchases, items, seen, 1);
  assert.deepEqual(first.order, ["telefono", "computador"], "el ingreso #30 entra completo aunque pedí 1");
  assert.equal(first.used, 1, "la siguiente tanda empieza después del #30");
  const next = collectArrivals(purchases.slice(first.used), items, seen, 100);
  assert.deepEqual(next.order, ["tablet", "carro", "robot"]);
  assert.equal(next.arrivals.tablet.rank, 2, "el puesto sigue contando desde la tanda anterior");
  const again = collectArrivals(purchases, items, seen, 100);
  assert.deepEqual(again.order, [], "lo que ya está en la lista no vuelve a salir");
});

test("ingreso sin líneas visibles: se salta sin romper", () => {
  const r = collectArrivals([pu("x", 99, "2026-11-30T10:00:00Z"), ...purchases], items, new Set(), 100);
  assert.equal(r.order[0], "telefono");
  assert.equal(r.used, 4);
});

test("rango: hoy, 7 y 30 días desde la medianoche de este equipo", () => {
  const now = new Date(2026, 11, 1, 18, 30);
  assert.equal(arrivedSince(0, now), null, "Todo: sin límite");
  assert.equal(arrivedSince(1, now), new Date(2026, 11, 1).toISOString(), "Hoy: desde las 00:00");
  assert.equal(arrivedSince(7, now), new Date(2026, 10, 25).toISOString(), "7 días: hoy y los 6 anteriores");
  assert.equal(arrivedSince(30, now), new Date(2026, 10, 2).toISOString());
});

test("cuándo llegó: hoy, ayer o DD/MM/AAAA", () => {
  const now = new Date(2026, 11, 1, 9, 0);
  assert.equal(arrivedLabel(new Date(2026, 11, 1, 7, 15).toISOString(), now), "hoy");
  assert.equal(arrivedLabel(new Date(2026, 10, 30, 23, 50).toISOString(), now), "ayer");
  assert.equal(arrivedLabel(new Date(2026, 10, 29, 10, 0).toISOString(), now), "el 29/11/2026");
  assert.equal(arrivedLabel("no es fecha", now), "");
});
