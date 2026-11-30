import test from "node:test";
import assert from "node:assert/strict";

// localStorage mínimo para correr en Node.
const mem = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = {
  localStorage: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  },
};

const { readLabelDraft, saveLabelDraft } = await import("../../src/app/dashboard/etiquetas/draft");

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

test("la última lista de etiquetas se guarda y vuelve igual (con el pedido del que vino)", () => {
  const lines = Array.from({ length: 40 }, (_, i) => ({ product_id: id(i + 1), qty: i + 1 }));
  saveLabelDraft("tienda", { lines, source: "Pedido interno #74 → Zamora", point: id(900), ref: { pedido: id(74), point: id(900) } });
  const d = readLabelDraft("tienda");
  assert.ok(d);
  assert.equal(d.lines.length, 40);
  assert.equal(d.lines[39].qty, 40);
  assert.equal(d.source, "Pedido interno #74 → Zamora");
  assert.equal(d.point, id(900));
  assert.deepEqual(d.ref, { pedido: id(74), point: id(900) });
  assert.ok(Date.now() - new Date(d.at).getTime() < 5000);
  assert.equal(readLabelDraft("otra"), null, "cada tienda tiene la suya");
});

test("«Vaciar» la borra", () => {
  saveLabelDraft("tienda", { lines: [{ product_id: id(1), qty: 3 }], source: null, point: "", ref: null });
  saveLabelDraft("tienda", { lines: [], source: null, point: "", ref: null });
  assert.equal(readLabelDraft("tienda"), null);
});

test("datos dañados o viejos: no se recupera nada raro", () => {
  mem.set("remhub:label-draft:t", "{no es json");
  assert.equal(readLabelDraft("t"), null);
  mem.set("remhub:label-draft:t", JSON.stringify({ at: new Date().toISOString(), lines: [{ product_id: "x'); drop", qty: 5 }, { product_id: id(2), qty: 99999 }, { product_id: id(3), qty: -4 }], ref: { pedido: "malo" } }));
  const d = readLabelDraft("t");
  assert.ok(d);
  assert.deepEqual(d.lines, [{ product_id: id(2), qty: 5000 }, { product_id: id(3), qty: 1 }], "solo ids válidos y cantidades entre 1 y 5.000");
  assert.equal(d.ref, null);
  assert.equal(d.point, "");
  const old = new Date(Date.now() - 31 * 24 * 3600_000).toISOString();
  mem.set("remhub:label-draft:t", JSON.stringify({ at: old, lines: [{ product_id: id(2), qty: 1 }] }));
  assert.equal(readLabelDraft("t"), null, "a los 30 días se borra");
  assert.equal(mem.has("remhub:label-draft:t"), false);
});
