import { test } from "node:test";
import assert from "node:assert/strict";
import { reach } from "../../src/lib/net/reach";

const later = <T,>(value: T, ms: number) => new Promise<T>((r) => setTimeout(() => r(value), ms));

test("conexión: si la base contesta, no se llama a RemHub (no gasta Vercel)", async () => {
  let site = 0;
  const r = await reach(async () => 80, async () => { site++; return true; });
  assert.deepEqual(r, { ok: true, ms: 80 });
  assert.equal(site, 0);
});

test("conexión: base caída con internet no es «sin internet»", async () => {
  assert.deepEqual(await reach(async () => null, async () => true), { ok: true, ms: null });
});

test("conexión: ni la base ni RemHub contestan = sin internet", async () => {
  assert.deepEqual(await reach(async () => null, async () => false), { ok: false, ms: null });
});

test("conexión: base lenta que sí contesta sigue en línea", async () => {
  assert.deepEqual(await reach(() => later(3500, 40), async () => false, 10), { ok: true, ms: 3500 });
});

test("conexión: base que se queda colgada y sin internet", async () => {
  assert.deepEqual(await reach(() => later(null, 40), async () => false, 10), { ok: false, ms: null });
});
