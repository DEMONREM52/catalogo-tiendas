// Pruebas de 20261354: plantillas de exportación por persona y compartidas, sin cruzar tiendas.
import { makeDb } from "./setup.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
process.on("unhandledRejection", (e) => { console.error("FALLA:", e?.message, e?.where ?? ""); process.exit(2); });
const { db } = await makeDb(path.join(here, "fixtures/prod_ventas.sql"), { twice: false });
for (const f of ["20261354_plantillas_exportacion.sql", "20261354_plantillas_exportacion.sql"]) {
  await db.exec(fs.readFileSync(path.join(here, "migraciones", f), "utf8"));
}

let pass = 0, fail = 0;
const ok = (c, l, x) => { if (c) { pass++; console.log("  ✔ " + l); } else { fail++; console.log("  ✘ " + l + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 300) : "")); } };
const raw = async (s, p) => (await db.query(s, p)).rows;
async function as(uid, s, p) {
  await db.query("select set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec("set role authenticated");
  try { return (await db.query(s, p)).rows; } finally { await db.exec("reset role"); await db.query("select set_config('test.uid', '', false)"); }
}
const err = async (u, s, p) => { try { await as(u, s, p); return null; } catch (e) { return e.message; } };
const U = (n) => `cfe00000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), ANA = U(2), LUIS = U(3), PEDRO = U(4), OTRO = U(5);
const [{ id: A }] = await raw("insert into stores (slug, name, owner_id) values ('pex', 'LA VITRINA', $1) returning id", [OWNER]);
const [{ id: B }] = await raw("insert into stores (slug, name, owner_id) values ('pex2', 'OTRA', $1) returning id", [OTRO]);
await raw("insert into store_users (store_id, user_id, role, display_name, active, permissions) values ($1, $2, 'seller', 'Ana', true, '{exports,products}'), ($1, $3, 'seller', 'Luis', true, '{exports}'), ($1, $4, 'seller', 'Pedro', true, '{products}')", [A, ANA, LUIS, PEDRO]);
const cfg = JSON.stringify({ sheets: { Productos: { cols: [{ src: "Nombre" }, { src: "Precio 3", label: "Detal" }] } }, theme: "verde" });
const add = (u, name, shared = false, store = A) => as(u, "insert into erp_export_templates (store_id, export_key, name, config, shared) values ($1, 'productos', $2, $3::jsonb, $4) returning id, user_id", [store, name, cfg, shared]).then((r) => r[0]);

console.log("Guardar");
const mine = await add(ANA, "Precios para el vendedor");
ok(mine.user_id === ANA, "Ana guarda una plantilla (queda a su nombre)");
const shared = await add(ANA, "Lista de precios", true);
ok(/permission|policy|row-level/i.test(await err(PEDRO, "insert into erp_export_templates (store_id, export_key, name, config) values ($1, 'productos', 'X', '{}')", [A]) ?? ""), "Sin «Exportar» no guarda");
ok(/row-level|policy/i.test(await err(ANA, "insert into erp_export_templates (store_id, user_id, export_key, name, config) values ($1, $2, 'productos', 'X', '{}')", [A, LUIS]) ?? ""), "No guarda a nombre de otra persona");
ok(/row-level|policy/i.test(await err(ANA, "insert into erp_export_templates (store_id, export_key, name, config) values ($1, 'productos', 'X', '{}')", [B]) ?? ""), "No guarda en otra tienda");
ok(/unique|duplicate/i.test(await err(ANA, "insert into erp_export_templates (store_id, export_key, name, config) values ($1, 'productos', 'lista de PRECIOS', '{}')", [A]) ?? ""), "El mismo nombre dos veces: no (sin importar mayúsculas)");
ok(/check/i.test(await err(ANA, "insert into erp_export_templates (store_id, export_key, name, config) values ($1, 'productos', 'Grande', $2::jsonb)", [A, JSON.stringify({ x: "y".repeat(30000) })]) ?? ""), "Una plantilla gigante: no (máximo 20 kB)");
ok(/check/i.test(await err(ANA, "insert into erp_export_templates (store_id, export_key, name, config) values ($1, 'productos', '   ', '{}')", [A]) ?? ""), "Sin nombre: no");

console.log("Ver");
const luisSees = (await as(LUIS, "select name from erp_export_templates order by name")).map((r) => r.name);
ok(luisSees.length === 1 && luisSees[0] === "Lista de precios", "Luis ve solo la compartida", luisSees);
ok((await as(ANA, "select count(*)::int n from erp_export_templates"))[0].n === 2, "Ana ve las suyas");
ok((await as(PEDRO, "select count(*)::int n from erp_export_templates"))[0].n === 0, "Sin «Exportar» no ve ninguna");
ok((await as(OTRO, "select count(*)::int n from erp_export_templates"))[0].n === 0, "El dueño de otra tienda no ve nada");

console.log("Cambiar y borrar");
ok((await as(LUIS, "update erp_export_templates set name = 'Mía' where id = $1 returning id", [shared.id])).length === 0, "Luis no cambia la compartida de Ana");
ok((await as(LUIS, "delete from erp_export_templates where id = $1 returning id", [shared.id])).length === 0, "Ni la borra");
ok((await as(ANA, "update erp_export_templates set config = '{\"theme\":\"azul\"}' where id = $1 returning id", [mine.id])).length === 1, "Ana cambia la suya");
ok(/no cambia de tienda/.test(await err(ANA, "update erp_export_templates set user_id = $2 where id = $1", [mine.id, LUIS]) ?? ""), "No se pasa a otra persona");
ok((await as(OWNER, "delete from erp_export_templates where id = $1 returning id", [mine.id])).length === 0, "El dueño no ve la privada de Ana (no la puede borrar)");
ok((await as(OWNER, "delete from erp_export_templates where id = $1 returning id", [shared.id])).length === 1, "El dueño sí borra una compartida");

console.log(`\n${pass} bien, ${fail} mal`);
process.exit(fail ? 1 : 0);
