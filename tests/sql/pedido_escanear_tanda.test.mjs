// Pruebas de 20261359: la tanda escaneada de un pedido interno se guarda completa o nada, sin repetirse.
import { makeDb } from "./setup.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
// Lo mismo que tests/sql/pedido_agregar_quitar.test.mjs (acceso, nombre de quien actúa, mensajes del sistema).
const src = fs.readFileSync(path.join(here, "pedido_agregar_quitar.test.mjs"), "utf8");
const srFixture = src.slice(src.indexOf("const extra = `") + "const extra = `".length, src.indexOf("`;", src.indexOf("const extra = `")));
// «Llegó algo más» de verdad necesita traslados y kardex: aquí una copia mínima con su misma regla clave
// (si ya viene en el envío, error) para probar que la tanda es todo o nada.
const extraStub = `
create table if not exists public.test_extra (request_id uuid, product_id uuid, qty int, note text);
create or replace function public.erp_sr_receive_extra(p_request uuid, p_product uuid, p_qty int, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare v_name text;
begin
  select name into v_name from public.products where id = p_product;
  if exists (select 1 from public.erp_stock_request_items where request_id = p_request and product_id = p_product) then
    raise exception '«%» ya viene en el envío: escribe en «Llegó» cuántas llegaron (pueden ser más de las enviadas).', v_name;
  end if;
  insert into public.test_extra values (p_request, p_product, p_qty, p_note);
  insert into public.erp_stock_request_items (request_id, product_id, qty_requested, qty_approved) values (p_request, p_product, p_qty, p_qty);
  return jsonb_build_object('ok', true);
end $fn$;
`;
const combined = path.join(os.tmpdir(), `remhub_sr_tanda_${process.pid}.sql`);
fs.writeFileSync(combined, [fs.readFileSync(path.join(here, "fixtures/prod_ventas.sql"), "utf8"), srFixture].join("\n"));
process.on("unhandledRejection", (e) => { console.error("FALLA:", e?.message, e?.where ?? ""); process.exit(2); });
const { db } = await makeDb(combined, { twice: false });
fs.unlinkSync(combined);
await db.exec(fs.readFileSync(path.join(here, "migraciones", "20261275_pedido_agregar_quitar.sql"), "utf8"));
await db.exec(extraStub);
const mig = fs.readFileSync(path.join(here, "migraciones", "20261359_pedido_escanear_tanda.sql"), "utf8");
await db.exec(mig);
await db.exec(mig);

const U = (n) => `a3590000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const K = (n) => `b3590000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), SARA = U(2), SANTI = U(3);
let pass = 0, fail = 0;
const ok = (c, l, x) => { if (c) { pass++; console.log("  ✔ " + l); } else { fail++; console.log("  ✘ " + l + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 400) : "")); } };
const raw = async (s, p) => (await db.query(s, p)).rows;
async function as(uid, s, p) {
  await db.query("select set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec("set role authenticated");
  try { return (await db.query(s, p)).rows; } finally { await db.exec("reset role"); await db.query("select set_config('test.uid', '', false)"); }
}
const err = async (u, s, p) => { try { await as(u, s, p); return null; } catch (e) { return e.message; } };
const J = (x) => JSON.stringify(x);

const [{ id: A }] = await raw("insert into stores (slug, name, owner_id) values ('tanda', 'LA VITRINA', $1) returning id", [OWNER]);
const [{ id: A2 }] = await raw("insert into stores (slug, name, owner_id) values ('otra', 'OTRA', $1) returning id", [OWNER]);
const wh = async (code, name) => (await raw("insert into erp_warehouses (store_id, code, name, active, kind) values ($1, $2, $3, true, 'point') returning id", [A, code, name]))[0].id;
const B = await wh("B", "Bodega"), P = await wh("P", "Pioneros");
await raw("insert into store_users (store_id, user_id, role, point_id, display_name) values ($1, $2, 'seller', $3, 'Sara'), ($1, $4, 'seller', $5, 'Santiago')", [A, SARA, B, SANTI, P]);
const prod = async (name, store = A) => (await raw("insert into products (store_id, name) values ($1, $2) returning id", [store, name]))[0].id;
const TERMO = await prod("TERMO"), CACEROLA = await prod("CACEROLA 20 CM"), TRIPODE = await prod("TRIPODE"), AJENO = await prod("DE OTRA TIENDA", A2);
const [{ id: R }] = await raw("insert into erp_stock_requests (store_id, from_point_id, to_point_id, number, status) values ($1, $2, $3, 9, 'preparing') returning id", [A, P, B]);
await raw("insert into erp_stock_request_items (request_id, product_id, qty_requested, qty_approved) values ($1, $2, 5, 5)", [R, TERMO]);
const qty = async (p) => (await raw("select qty_requested, qty_approved from erp_stock_request_items where request_id = $1 and product_id = $2", [R, p]))[0] ?? null;
const msgs = async () => Number((await raw("select count(*)::int n from erp_stock_request_messages where request_id = $1", [R]))[0].n);

// Sara (Bodega, atiende) escanea: cacerola, termo, cacerola otra vez, trípode ×3 (cambió la cantidad).
const tanda = [{ product_id: CACEROLA, qty: 1 }, { product_id: TERMO, qty: 1 }, { product_id: CACEROLA, qty: 1 }, { product_id: TRIPODE, qty: 3 }];
const m0 = await msgs();
const [{ r: res }] = await as(SARA, "select public.erp_sr_items_add_many($1, $2::jsonb, 'escaneado', $3) r", [R, J(tanda), K(1)]);
ok(res.ok && res.products === 3 && res.units === 6, "Guarda la tanda: 3 productos, 6 unidades (la cacerola repetida se suma)", res);
ok((await qty(CACEROLA))?.qty_approved === 2, "Cacerola: 2 al envío", await qty(CACEROLA));
ok((await qty(TERMO))?.qty_approved === 6, "Termo que ya estaba: 5 + 1 = 6", await qty(TERMO));
ok((await qty(TRIPODE))?.qty_approved === 3, "Trípode con la cantidad cambiada: 3", await qty(TRIPODE));
ok((await msgs()) - m0 === 3, "Un mensaje en el chat por producto, como siempre");

// La misma llave otra vez (se cayó la conexión y se tocó otra vez): no se repite.
const [{ r: again }] = await as(SARA, "select public.erp_sr_items_add_many($1, $2::jsonb, null, $3) r", [R, J(tanda), K(1)]);
ok(again.repeated === true && again.products === 3, "Misma llave: devuelve lo de antes sin agregar", again);
ok((await qty(CACEROLA))?.qty_approved === 2 && (await qty(TERMO))?.qty_approved === 6, "Las cantidades no cambiaron");
ok(/ya se usó/.test(await err(SANTI, "select public.erp_sr_items_add_many($1, $2::jsonb, null, $3)", [R, J(tanda), K(1)]) ?? ""), "La llave de otra persona no sirve");

// Todo o nada: un producto de otra tienda en medio → no se guarda ninguno.
const bad = [{ product_id: CACEROLA, qty: 4 }, { product_id: AJENO, qty: 1 }];
ok(/no es de la tienda/.test(await err(SARA, "select public.erp_sr_items_add_many($1, $2::jsonb, null, $3)", [R, J(bad), K(2)]) ?? ""), "Un producto de otra tienda: error");
ok((await qty(CACEROLA))?.qty_approved === 2, "…y la cacerola de esa tanda tampoco entró", await qty(CACEROLA));
ok(!(await raw("select 1 from erp_sr_batch_ops where key = $1", [K(2)])).length, "…ni quedó la llave (se puede corregir y volver a intentar)");

// Permisos y datos: los mismos de agregar un producto.
ok(/Solo quien atiende/.test(await err(SANTI, "select public.erp_sr_items_add_many($1, $2::jsonb)", [R, J([{ product_id: TERMO, qty: 1 }])]) ?? ""), "Quien pidió, ya tomado el pedido: no agrega");
ok(/Inicia sesión/.test(await err(null, "select public.erp_sr_items_add_many($1, $2::jsonb)", [R, J([{ product_id: TERMO, qty: 1 }])]) ?? ""), "Sin sesión: no");
ok(/No hay productos/.test(await err(SARA, "select public.erp_sr_items_add_many($1, '[]'::jsonb)", [R]) ?? ""), "Tanda vacía: no");
ok(/no sirve/.test(await err(SARA, "select public.erp_sr_items_add_many($1, $2::jsonb)", [R, J([{ product_id: "x'); drop table products; --", qty: 1 }])]) ?? ""), "Producto mal escrito: no");
ok(/no sirve/.test(await err(SARA, "select public.erp_sr_items_add_many($1, $2::jsonb)", [R, J([{ product_id: TERMO, qty: -2 }])]) ?? ""), "Cantidad negativa: no");
ok(/cantidad válida/.test(await err(SARA, "select public.erp_sr_items_add_many($1, $2::jsonb)", [R, J([{ product_id: TERMO, qty: 0 }])]) ?? ""), "Cantidad 0: no (la regla de siempre)");
const many = Array.from({ length: 301 }, () => ({ product_id: TERMO, qty: 1 }));
ok(/máximo 300/.test(await err(SARA, "select public.erp_sr_items_add_many($1, $2::jsonb)", [R, J(many)]) ?? ""), "Más de 300 de una vez: no");
ok(/permission denied/.test(await err(SARA, "select * from public.erp_sr_batch_ops") ?? ""), "La tabla de llaves no se lee desde el navegador");
ok(/permission denied/.test(await err(SARA, "select * from public.erp__sr_batch_items('[]'::jsonb)") ?? ""), "Las funciones internas no se llaman desde el navegador");
await db.exec("set role anon");
let anonErr = null;
try { await db.query("select public.erp_sr_items_add_many($1, '[]'::jsonb)", [R]); } catch (e) { anonErr = e.message; }
await db.exec("reset role");
ok(/permission denied/.test(anonErr ?? ""), "Anónimo: no");

// «Llegó algo más» en tanda: todo o nada.
const okExtra = [{ product_id: await prod("OLLA"), qty: 2 }, { product_id: await prod("SARTEN"), qty: 1 }];
const [{ r: ex }] = await as(SANTI, "select public.erp_sr_receive_extra_many($1, $2::jsonb, 'venía en la caja 2', $3) r", [R, J(okExtra), K(3)]);
ok(ex.ok && ex.products === 2 && ex.units === 3, "Llegó algo más: 2 productos, 3 unidades", ex);
ok(Number((await raw("select count(*)::int n from test_extra where note = 'venía en la caja 2'"))[0].n) === 2, "Cada uno con la misma nota");
const before = Number((await raw("select count(*)::int n from test_extra"))[0].n);
const mixed = [{ product_id: await prod("JARRA"), qty: 1 }, { product_id: TERMO, qty: 1 }];
ok(/ya viene en el envío/.test(await err(SANTI, "select public.erp_sr_receive_extra_many($1, $2::jsonb, null, $3)", [R, J(mixed), K(4)]) ?? ""), "Si uno ya viene en el envío: error");
ok(Number((await raw("select count(*)::int n from test_extra"))[0].n) === before, "…y no se anotó ninguno de esa tanda");
ok(/ya se usó/.test(await err(SANTI, "select public.erp_sr_receive_extra_many($1, $2::jsonb, null, $3)", [R, J(okExtra), K(1)]) ?? ""), "Una llave de «agregar» no sirve para «llegó algo más»");

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
