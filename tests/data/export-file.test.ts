import test from "node:test";
import assert from "node:assert/strict";
import { csvCell, csvText } from "../../src/lib/data/export-file";

test("CSV: un texto que empieza como fórmula no se ejecuta en Excel", () => {
  assert.equal(csvCell('=HYPERLINK("http://malo","clic")'), `"'=HYPERLINK(""http://malo"",""clic"")"`);
  assert.equal(csvCell("+57 300"), "'+57 300");
  assert.equal(csvCell("@SUMA(A1)"), "'@SUMA(A1)");
  assert.equal(csvCell("-5"), "'-5", "un texto con menos se protege");
  assert.equal(csvCell(-5), "-5", "un número negativo sigue siendo número");
});

test("CSV: comillas, separadores y saltos de línea quedan dentro de la celda", () => {
  assert.equal(csvCell('OLLA "PRO"; 6L'), `"OLLA ""PRO""; 6L"`);
  assert.equal(csvCell("a\nb"), '"a\nb"');
  assert.equal(csvCell(null), "");
  assert.equal(csvCell("00123"), "00123");
  assert.equal(csvText(["Nombre", "Valor"], [["=1+1", 5]]), "﻿Nombre;Valor\r\n'=1+1;5");
});
