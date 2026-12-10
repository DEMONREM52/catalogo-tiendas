// Pruebas de 20261365: descuentos en el ingreso de factura (por producto y a toda la factura).
// El costo real (con descuento) lo manda la pantalla a erp_receive_invoice / erp_update_purchase, que no cambian;
// erp_purchase_set_discounts solo guarda el costo de lista, los % y el descuento general.
import { makeDb } from "./setup.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIG = process.env.REMHUB_MIGRATIONS ?? path.join(here, "migraciones");
const M65 = fs.readFileSync(path.join(MIG, "20261365_descuentos_ingreso.sql"), "utf8");
const combined = path.join(os.tmpdir(), `remhub_desc_${process.pid}.sql`);
fs.writeFileSync(combined, [fs.readFileSync(path.join(here, "fixtures/prod_ventas.sql"), "utf8"),
  fs.readFileSync(path.join(here, "fixtures/prod_editar_ingreso.sql"), "utf8"),
  fs.readFileSync(path.join(MIG, "20261118_compras_desde_punto.sql"), "utf8"),
  fs.readFileSync(path.join(MIG, "20261121_editar_ingreso_desde_punto.sql"), "utf8")].join("\n"));
process.on("unhandledRejection", (e) => { console.error("FALLA:", e?.message, e?.where ?? ""); process.exit(2); });
const { db } = await makeDb(combined, { twice: false });
fs.unlinkSync(combined);

let pass = 0, fail = 0;
const ok = (c, l, x) => { if (c) { pass++; console.log("  ✔ " + l); } else { fail++; console.log("  ✘ " + l + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 300) : "")); } };
const raw = async (s, p) => (await db.query(s, p)).rows;
async function as(uid, s, p, role = "authenticated") {
  await db.query("select set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec(`set role ${role}`);
  try { return (await db.query(s, p)).rows; } finally { await db.exec("reset role"); await db.query("select set_config('test.uid', '', false)"); }
}
const err = async (...a) => { try { await as(...a); return null; } catch (e) { return e.message; } };

const U = (n) => `c6000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), SARA = U(2), SIN = U(3), CENTRO = U(4);
const [{ id: A }] = await raw("insert into stores (slug, name, owner_id) values ('a', 'A', $1) returning id", [OWNER]);
const B = (await raw("select public.erp_ensure_default_warehouse($1) id", [A]))[0].id;
const [{ id: Z }] = await raw("insert into erp_warehouses (store_id, code, name, active, kind) values ($1, 'Z', 'ZAMORA', true, 'point') returning id", [A]);
const [{ id: C }] = await raw("insert into erp_warehouses (store_id, code, name, active, kind) values ($1, 'C', 'CENTRO', true, 'point') returning id", [A]);
await raw(`insert into store_users (store_id, user_id, role, permissions, point_id, display_name) values
  ($1,$2,'seller','{purchases,inventory}',$3,'SARA'), ($1,$4,'seller','{inventory}',$3,'SIN COMPRAS'), ($1,$5,'seller','{purchases}',$6,'CENTRO')`, [A, SARA, Z, SIN, CENTRO, C]);
const [{ id: SUP }] = await raw("insert into erp_suppliers (store_id, name, active) values ($1, 'PROVEEDOR', true) returning id", [A]);
const [{ id: P }] = await raw("insert into products (store_id, name, stock) values ($1, 'MALETA', 0) returning id", [A]);
const [{ id: Q }] = await raw("insert into products (store_id, name, stock) values ($1, 'COSMETIQUERA', 0) returning id", [A]);

let n = 0;
// La pantalla manda el costo real: MALETA 110.000 − 10 % = 99.000; COSMETIQUERA 20.000 sin descuento.
const invoice = async (u, wh, items) => (await as(u, "select public.erp_receive_invoice($1, $2, $3, current_date, 'credit', current_date + 30, null, 'X', $4::jsonb) r",
  [A, SUP, `F-${++n}`, JSON.stringify(items.map((i) => ({ ...i, warehouse_id: wh })))]))[0].r;
const setDisc = (u, id, general, items) => as(u, "select public.erp_purchase_set_discounts($1, $2::jsonb, $3::jsonb) r",
  [id, general === null ? null : JSON.stringify(general), JSON.stringify(items)]).then((r) => r[0].r);
const items = async (id) => raw("select product_id, unit_cost::float8 cost, list_cost::float8 list, disc_pct::float8 disc from erp_purchase_items where purchase_id = $1 order by unit_cost desc", [id]);
const head = async (id) => (await raw("select disc_kind, disc_value::float8 v, total::float8 total from erp_purchases where id = $1", [id]))[0];
const payable = async (id) => Number((await raw("select total from erp_payables where purchase_id = $1 and status <> 'void'", [id]))[0]?.total ?? -1);
const qty = async (wh, p) => Number((await raw("select coalesce((select qty from erp_stock_levels where warehouse_id = $1 and product_id = $2), 0) q", [wh, p]))[0].q);

const F1 = await invoice(OWNER, B, [{ product_id: P, qty: 5, unit_cost: 99000 }, { product_id: Q, qty: 10, unit_cost: 20000 }]);

console.log("1. Antes de la migración");
ok(/erp_purchase_set_discounts/.test((await err(OWNER, "select public.erp_purchase_set_discounts($1, null, '[]'::jsonb)", [F1])) ?? ""), "La función no existe todavía (la pantalla avisa y el ingreso queda igual)");
ok(await payable(F1) === 5 * 99000 + 10 * 20000, "El ingreso ya quedó con el costo con descuento: cuenta por pagar $695.000", await payable(F1));

console.log("2. Migración");
await db.exec(M65);
await db.exec(M65);
ok(true, "Correrla dos veces no falla");
const cols = (await raw("select column_name from information_schema.columns where table_name in ('erp_purchase_items','erp_purchases') and column_name in ('list_cost','disc_pct','disc_kind','disc_value') order by 1")).map((r) => r.column_name);
ok(cols.join(",") === "disc_kind,disc_pct,disc_value,list_cost", "Columnas nuevas", cols);

console.log("3. Descuento por producto");
const before = { pay: await payable(F1), b: await qty(B, P), cost: Number((await raw("select cost_price from products where id = $1", [P]))[0].cost_price) };
let r = await setDisc(OWNER, F1, null, [{ product_id: P, warehouse_id: B, list_cost: 110000, disc_pct: 10 }, { product_id: Q, warehouse_id: B, list_cost: 20000, disc_pct: 0 }]);
ok(r.ok && r.items === 1, "Guarda solo la línea con descuento", r);
let it = await items(F1);
ok(it[0].list === 110000 && it[0].disc === 10 && it[0].cost === 99000, "MALETA: lista $110.000, 10 %, costo real $99.000", it[0]);
ok(it[1].list === null && it[1].disc === null, "COSMETIQUERA sin descuento: no guarda nada", it[1]);
ok((await head(F1)).disc_kind === null, "Sin descuento general");
ok(await payable(F1) === before.pay && await qty(B, P) === before.b
  && Number((await raw("select cost_price from products where id = $1", [P]))[0].cost_price) === before.cost,
  "No toca cuenta por pagar, existencias ni costo promedio");

console.log("4. Descuento a toda la factura");
// 5 % general: MALETA 110.000 × 0,9 × 0,95 = 94.050; COSMETIQUERA 20.000 × 0,95 = 19.000.
const F2 = await invoice(OWNER, B, [{ product_id: P, qty: 2, unit_cost: 94050 }, { product_id: Q, qty: 4, unit_cost: 19000 }]);
r = await setDisc(OWNER, F2, { kind: "pct", value: 5 }, [{ product_id: P, warehouse_id: B, list_cost: 110000, disc_pct: 10 }, { product_id: Q, warehouse_id: B, list_cost: 20000, disc_pct: 0 }]);
ok(r.ok && r.items === 2 && r.general?.kind === "pct", "Guarda las dos líneas (las dos tienen descuento por el general)", r);
it = await items(F2);
ok(it[1].list === 20000 && it[1].disc === null && it[1].cost === 19000, "COSMETIQUERA: lista $20.000, sin % propio, costo real $19.000", it[1]);
ok((await head(F2)).disc_kind === "pct" && (await head(F2)).v === 5, "Cabecera: 5 %", await head(F2));
r = await setDisc(OWNER, F2, { kind: "amount", value: 15000 }, [{ product_id: P, warehouse_id: B, list_cost: 110000, disc_pct: 10 }, { product_id: Q, warehouse_id: B, list_cost: 20000, disc_pct: 0 }]);
ok(r.ok && (await head(F2)).disc_kind === "amount" && (await head(F2)).v === 15000, "En pesos: $15.000", await head(F2));

console.log("5. Validaciones (todo o nada)");
r = await setDisc(OWNER, F2, { kind: "pct", value: 100 }, []);
ok(r.ok === false && /100/.test(r.message), "100 % a toda la factura: no", r);
ok(/no puede ser menor/.test((await err(OWNER, "select public.erp_purchase_set_discounts($1, null, $2::jsonb)", [F2, JSON.stringify([{ product_id: P, warehouse_id: B, list_cost: 90000, disc_pct: 0 }])])) ?? ""),
  "Costo de lista menor que el costo real: no");
ok(/no está en este ingreso/.test((await err(OWNER, "select public.erp_purchase_set_discounts($1, null, $2::jsonb)", [F2, JSON.stringify([{ product_id: P, warehouse_id: Z, list_cost: 110000, disc_pct: 10 }])])) ?? ""),
  "Producto o bodega que no está en el ingreso: no");
ok(/válido/.test((await err(OWNER, "select public.erp_purchase_set_discounts($1, null, $2::jsonb)", [F2, JSON.stringify([{ product_id: P, warehouse_id: B, list_cost: 110000, disc_pct: 120 }])])) ?? ""),
  "% mayor que 100: no");
it = await items(F2);
ok(it[0].list === 110000 && it[0].disc === 10 && (await head(F2)).disc_kind === "amount", "Lo rechazado no borró lo que había", [it[0], await head(F2)]);
r = await setDisc(OWNER, F2, { kind: "rebaja", value: 5 }, []);
ok(r.ok === false, "Tipo de descuento desconocido: no", r);

console.log("6. Permisos");
r = await setDisc(SIN, F2, null, []);
ok(r.ok === false && /Compras/.test(r.message), "Sin «Compras»: no", r);
ok(/permission denied|permiso denegado/i.test((await err(null, "select public.erp_purchase_set_discounts($1, null, '[]'::jsonb)", [F2], "anon")) ?? ""), "Sin sesión (anon): no puede llamarla");
const FZ = await invoice(SARA, Z, [{ product_id: P, qty: 1, unit_cost: 88000 }]);
const FC = await invoice(CENTRO, C, [{ product_id: P, qty: 1, unit_cost: 88000 }]);
r = await setDisc(SARA, FZ, null, [{ product_id: P, warehouse_id: Z, list_cost: 110000, disc_pct: 20 }]);
ok(r.ok, "SARA (punto Zamora) guarda el descuento de su ingreso", r);
r = await setDisc(SARA, FC, null, [{ product_id: P, warehouse_id: C, list_cost: 110000, disc_pct: 20 }]);
ok(r.ok === false && /otro punto/.test(r.message), "…pero no en uno de CENTRO", r);
ok((await items(FC))[0].list === null, "El de CENTRO quedó sin tocar");

console.log("7. Editar el ingreso");
const ref = (await raw("select invoice_ref from erp_purchases where id = $1", [F1]))[0].invoice_ref;
await as(OWNER, "select public.erp_update_purchase($1, $2, $3, current_date, 'credit', current_date + 30, null, 'X', $4::jsonb, 'prueba') r",
  [F1, SUP, ref, JSON.stringify([{ product_id: P, qty: 5, unit_cost: 93500, warehouse_id: B }, { product_id: Q, qty: 10, unit_cost: 20000, warehouse_id: B }])]);
it = await items(F1);
ok(it[0].cost === 93500 && it[0].list === null, "erp_update_purchase vuelve a crear las líneas (sin detalle del descuento)", it[0]);
r = await setDisc(OWNER, F1, null, [{ product_id: P, warehouse_id: B, list_cost: 110000, disc_pct: 15 }, { product_id: Q, warehouse_id: B, list_cost: 20000, disc_pct: 0 }]);
it = await items(F1);
ok(r.ok && it[0].list === 110000 && it[0].disc === 15, "…y la pantalla lo vuelve a guardar: 15 % → $93.500", it[0]);
ok(await payable(F1) === 5 * 93500 + 10 * 20000, "Cuenta por pagar con el nuevo costo real", await payable(F1));
r = await setDisc(OWNER, F2, null, []);
ok(r.ok && (await head(F2)).disc_kind === null && (await items(F2)).every((x) => x.list === null && x.disc === null), "Quitar todos los descuentos deja todo en blanco", [await head(F2), await items(F2)]);

console.log("8. Anulado");
await as(OWNER, "select public.erp_cancel_purchase($1, 'prueba')", [FZ]);
r = await setDisc(SARA, FZ, null, []);
ok(r.ok === false && /anulado/.test(r.message), "Un ingreso anulado no se cambia", r);

console.log(`\n${pass} ok · ${fail} fallas`);
process.exit(fail ? 1 : 0);
