// Pruebas de 20261358: etiquetas desde un pedido interno con los precios del punto que lo recibe.
// Quien puede ver el pedido saca los precios de VENTA de ese punto, solo de los productos del pedido.
import { makeDb } from "./setup.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
// Pedidos internos: lo mismo que tests/sql/cajas_pedidos.test.mjs (erp__sr_visible, ítems).
const src = fs.readFileSync(path.join(here, "cajas_pedidos.test.mjs"), "utf8");
const srFixture = src.slice(src.indexOf("const extra = `") + "const extra = `".length, src.indexOf("`;", src.indexOf("const extra = `")));
// Reglas de precio por punto (copiado de 20261106, sin las partes que no se usan aquí).
const pricing = `
create table if not exists public.erp_profit_settings (store_id uuid primary key, rounding_step integer not null default 0, rounding_dir text not null default 'nearest');
create table if not exists public.erp_price_rules (id uuid primary key default gen_random_uuid(), store_id uuid not null, point_id uuid not null,
  scope text not null, category_id uuid, product_id uuid, kind text not null, value numeric(14,4) not null default 0,
  valid_from timestamptz not null default now() - interval '1 day', valid_to timestamptz, status text not null default 'active', created_at timestamptz default now());
create or replace function public.erp__round_step(p numeric, p_step integer, p_dir text) returns numeric language sql immutable as $fn$
  select case when p is null then null when coalesce(p_step, 0) = 0 then round(p, 2)
    when p_dir = 'up' then ceil(round(p, 2) / p_step) * p_step when p_dir = 'down' then floor(round(p, 2) / p_step) * p_step
    else round(round(p, 2) / p_step) * p_step end; $fn$;
create or replace function public.erp__rule_for(p_store uuid, p_point uuid, p_product uuid, p_at timestamptz default now())
returns public.erp_price_rules language sql stable security definer set search_path = public as $fn$
  select r.* from public.erp_price_rules r
  where r.store_id = p_store and r.point_id = p_point and r.status = 'active' and r.valid_from <= p_at and (r.valid_to is null or r.valid_to > p_at)
    and ((r.scope = 'product' and r.product_id = p_product) or r.scope = 'point')
  order by case r.scope when 'product' then 1 when 'category' then 2 else 3 end, r.valid_from desc limit 1; $fn$;
create or replace function public.erp__point_price(p_product public.products, p_level integer, p_rule public.erp_price_rules, p_step integer, p_dir text)
returns numeric language sql immutable as $fn$
  select case when p_rule.id is null or p_rule.kind = 'none' then round(coalesce(public.catalog__price(p_product, p_level), 0), 2)
    when p_rule.kind = 'fixed' then round(p_rule.value, 2)
    else public.erp__round_step(coalesce(public.catalog__price(p_product, p_level), 0) * (1 + p_rule.value / 100), p_step, p_dir) end; $fn$;
`;
const combined = path.join(os.tmpdir(), `remhub_etq_pedido_${process.pid}.sql`);
fs.writeFileSync(combined, [fs.readFileSync(path.join(here, "fixtures/prod_ventas.sql"), "utf8"), srFixture, pricing].join("\n"));
process.on("unhandledRejection", (e) => { console.error("FALLA:", e?.message, e?.where ?? ""); process.exit(2); });
const { db } = await makeDb(combined, { twice: false });
fs.unlinkSync(combined);
const mig = fs.readFileSync(path.join(here, "migraciones", "20261358_etiquetas_pedido_precios.sql"), "utf8");
await db.exec(mig);
await db.exec(mig);

const U = (n) => `e7900000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), SARA = U(2), SANTI = U(3), OTRO = U(5);
let pass = 0, fail = 0;
const ok = (c, l, x) => { if (c) { pass++; console.log("  ✔ " + l); } else { fail++; console.log("  ✘ " + l + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 400) : "")); } };
const raw = async (s, p) => (await db.query(s, p)).rows;
async function as(uid, s, p) {
  await db.query("select set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec("set role authenticated");
  try { return (await db.query(s, p)).rows; } finally { await db.exec("reset role"); await db.query("select set_config('test.uid', '', false)"); }
}
const err = async (u, s, p) => { try { await as(u, s, p); return null; } catch (e) { return e.message; } };

const [{ id: A }] = await raw("insert into stores (slug, name, owner_id) values ('etq', 'LA VITRINA', $1) returning id", [OWNER]);
const wh = async (code, name) => (await raw("insert into erp_warehouses (store_id, code, name, active, kind) values ($1, $2, $3, true, 'point') returning id", [A, code, name]))[0].id;
const B = await wh("B", "Bodega"), Z = await wh("Z", "Zamora"), C = await wh("C", "Cisneros");
await raw("insert into store_users (store_id, user_id, role, point_id, display_name) values ($1, $2, 'seller', $3, 'Sara'), ($1, $4, 'seller', $5, 'Santiago'), ($1, $6, 'seller', $7, 'Otro')",
  [A, SARA, B, SANTI, Z, OTRO, C]);
const prod = async (n, p3) => (await raw("insert into products (store_id, name, price_1, price_2, price_3, price_4, price_5, cost_price) values ($1, $2, $3, $3, $3, $3, $3, 1000) returning id", [A, n, p3]))[0].id;
const ZAP = await prod("ZAPATERO", 15000), OLLA = await prod("OLLA", 30000), FUERA = await prod("NO VA EN EL PEDIDO", 9000);
// Zamora: el zapatero a 20.000 fijo y todo lo demás +10 %. Cisneros: el zapatero a 50.000.
await raw("insert into erp_price_rules (store_id, point_id, scope, product_id, kind, value) values ($1, $2, 'product', $3, 'fixed', 20000), ($1, $4, 'product', $3, 'fixed', 50000)", [A, Z, ZAP, C]);
await raw("insert into erp_price_rules (store_id, point_id, scope, kind, value) values ($1, $2, 'point', 'pct', 10)", [A, Z]);
// Zamora le pide a la Bodega: Sara (Bodega) despacha y no tiene acceso a Zamora.
const [{ id: R }] = await raw("insert into erp_stock_requests (store_id, from_point_id, to_point_id, number, status) values ($1, $2, $3, 74, 'preparing') returning id", [A, Z, B]);
await raw("insert into erp_stock_request_items (request_id, product_id, qty_requested) values ($1, $2, 5), ($1, $3, 2)", [R, ZAP, OLLA]);

const prices = async (u) => as(u, "select product_id, price_3 from public.erp_sr_label_prices($1) order by price_3", [R]);
const bySara = await prices(SARA);
ok(bySara.length === 2, "Quien despacha (Bodega) saca los precios de Zamora de los productos del pedido", bySara);
ok(Number(bySara.find((x) => x.product_id === ZAP)?.price_3) === 20000, "Zapatero a $20.000 (regla fija de Zamora, no la de Cisneros)", bySara);
ok(Number(bySara.find((x) => x.product_id === OLLA)?.price_3) === 33000, "Olla con el +10 % de Zamora", bySara);
ok(!bySara.some((x) => x.product_id === FUERA), "Solo los productos del pedido");
ok((await prices(SANTI)).length === 2, "Quien recibe (Zamora) también");
ok((await prices(OWNER)).length === 2, "El dueño también");
ok(/No puedes ver este pedido/.test(await err(OTRO, "select * from public.erp_sr_label_prices($1)", [R]) ?? ""), "Alguien de otro punto que no ve el pedido: no");
ok(/No puedes ver este pedido/.test(await err(null, "select * from public.erp_sr_label_prices($1)", [R]) ?? ""), "Sin sesión: no");
const cols = (await raw("select pg_get_function_result('public.erp_sr_label_prices(uuid)'::regprocedure) r"))[0].r;
ok(!/cost/i.test(cols), "No devuelve costos", cols);
// Un punto sin reglas: nada (las etiquetas salen con el precio general, como siempre).
const [{ id: R2 }] = await raw("insert into erp_stock_requests (store_id, from_point_id, to_point_id, number, status) values ($1, $2, $3, 75, 'preparing') returning id", [A, B, Z]);
await raw("insert into erp_stock_request_items (request_id, product_id, qty_requested) values ($1, $2, 1)", [R2, ZAP]);
ok((await as(SARA, "select * from public.erp_sr_label_prices($1)", [R2])).length === 0, "Destino sin reglas de precio: vacío (precio general)");

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
