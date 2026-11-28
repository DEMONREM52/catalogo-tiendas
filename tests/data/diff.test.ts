import test from "node:test";
import assert from "node:assert/strict";
import { diffRow, sameValue, showValue } from "../../src/lib/data/diff";

const LABELS = { name: "Nombre", mobile: "Celular", tags: "Etiquetas", credit_limit: "Cupo", active: "Activo", email: "Correo" };
const CUR = { id: "1", name: "MARÍA LÓPEZ", mobile: "3001234567", tags: ["frecuente", "vip"], credit_limit: 500000, active: true, email: null };

test("solo cambia lo que viene distinto; una celda vacía (null) no borra", () => {
  const ch = diffRow(CUR, { name: "MARÍA LÓPEZ", mobile: "3019999999", tags: null, credit_limit: 500000, active: null, email: "maria@correo.com", _id: "1" }, LABELS);
  assert.deepEqual(ch, [
    { field: "mobile", label: "Celular", before: "3001234567", after: "3019999999" },
    { field: "email", label: "Correo", before: null, after: "maria@correo.com" },
  ]);
});

test("lo mismo escrito distinto no es un cambio (orden de etiquetas, número como texto, espacios)", () => {
  assert.equal(sameValue(["frecuente", "vip"], ["vip", "frecuente"]), true);
  assert.equal(sameValue("500000", 500000), true);
  assert.equal(sameValue(" 300 ", "300"), true);
  assert.equal(sameValue(null, 0), false, "de vacío a 0 sí es un cambio");
  assert.equal(sameValue(true, false), false);
  assert.deepEqual(diffRow(CUR, { tags: ["vip", "frecuente"], credit_limit: 500000 }, LABELS), []);
});

test("los campos que no se comparan (o sin permiso) no aparecen", () => {
  assert.deepEqual(diffRow(CUR, { credit_limit: 1 }, { name: "Nombre" }), []);
});

test("cómo se ve en la revisión", () => {
  assert.equal(showValue(null), "(vacío)");
  assert.equal(showValue(["a", "b"]), "a, b");
  assert.equal(showValue(false), "No");
  assert.equal(showValue(30), "30");
});
