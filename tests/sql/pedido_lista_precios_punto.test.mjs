// Pruebas de 20261362: lista de un pedido interno con los precios del punto que se elija.
// Los dos puntos del pedido siempre; otros, solo con acceso (dueño, administrador, todos los puntos). Nunca costos.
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
const combined = path.join(os.tmpdir(), `remhub_lista_pp_${process.pid}.sql`);
fs.writeFileSync(combined, [fs.readFileSync(path.join(here, "fixtures/prod_ventas.sql"), "utf8"), srFixture, pricing].join("\n"));
process.on("unhandledRejection", (e) => { console.error("FALLA:", e?.message, e?.where ?? ""); process.exit(2); });
const { db } = await makeDb(combined, { twice: false });
fs.unlinkSync(combined);
for (const f of ["20261358_etiquetas_pedido_precios.sql", "20261362_pedido_lista_precios_punto.sql", "20261362_pedido_lista_precios_punto.sql"]) {
  await db.exec(fs.readFileSync(path.join(here, "migraciones", f), "utf8"));
}

const U = (n) => `e7910000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), SARA = U(2), SANTI = U(3), OTRO = U(5), ADMIN = U(6), TODOS = U(7);
let pass = 0, fail = 0;
const ok = (c, l, x) => { if (c) { pass++; console.log("  ✔ " + l); } else { fail++; console.log("  ✘ " + l + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 400) : "")); } };
const raw = async (s, p) => (await db.query(s, p)).rows;
async function as(uid, s, p) {
  await db.query("select set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec("set role authenticated");
  try { return (await db.query(s, p)).rows; } finally { await db.exec("reset role"); await db.query("select set_config('test.uid', '', false)"); }
}
const err = async (u, s, p) => { try { await as(u, s, p); return null; } catch (e) { return e.message; } };

const [{ id: A }] = await raw("insert into stores (slug, name, owner_id) values ('lista-pp', 'LA VITRINA', $1) returning id", [OWNER]);
const wh = async (code, name, active = true) => (await raw("insert into erp_warehouses (store_id, code, name, active, kind) values ($1, $2, $3, $4, 'point') returning id", [A, code, name, active]))[0].id;
const B = await wh("B", "Bodega principal"), Z = await wh("Z", "Zamora"), C = await wh("C", "Cisneros"), S = await wh("S", "San Roque"), V = await wh("V", "Vieja", false);
await raw(`insert into store_users (store_id, user_id, role, point_id, display_name, active) values
  ($1, $2, 'seller', $3, 'Sara', true), ($1, $4, 'seller', $5, 'Santiago', true), ($1, $6, 'seller', $7, 'Otro', true),
  ($1, $8, 'store_admin', null, 'Admin', true), ($1, $9, 'seller', null, 'Todos', true)`, [A, SARA, B, SANTI, Z, OTRO, C, ADMIN, TODOS]);
const prod = async (n, p) => (await raw("insert into products (store_id, name, price_1, price_2, price_3, price_4, price_5, cost_price) values ($1, $2, $3, $4, $3, $3, $3, 1000) returning id", [A, n, p, p - 1000]))[0].id;
const ZAP = await prod("ZAPATERO", 15000), OLLA = await prod("OLLA", 30000), FUERA = await prod("NO VA EN EL PEDIDO", 9000);
// Zamora: zapatero fijo a 20.000 y lo demás +10 %. Cisneros: zapatero a 50.000. San Roque: +20 %. Bodega: sin reglas.
await raw("insert into erp_price_rules (store_id, point_id, scope, product_id, kind, value) values ($1, $2, 'product', $3, 'fixed', 20000), ($1, $4, 'product', $3, 'fixed', 50000)", [A, Z, ZAP, C]);
await raw("insert into erp_price_rules (store_id, point_id, scope, kind, value) values ($1, $2, 'point', 'pct', 10), ($1, $3, 'point', 'pct', 20)", [A, Z, S]);
// Zamora le pide a la Bodega.
const [{ id: R }] = await raw("insert into erp_stock_requests (store_id, from_point_id, to_point_id, number, status) values ($1, $2, $3, 84, 'received') returning id", [A, Z, B]);
await raw("insert into erp_stock_request_items (request_id, product_id, qty_requested) values ($1, $2, 5), ($1, $3, 2)", [R, ZAP, OLLA]);

const points = async (u) => (await as(u, "select point_id, name, role from public.erp_sr_price_points($1)", [R]));
const pp = async (u, pt) => new Map((await as(u, "select * from public.erp_sr_point_prices($1, $2)", [R, pt])).map((x) => [x.product_id, x]));

console.log("Puntos que se pueden elegir");
let ps = await points(SARA);
ok(ps.map((x) => x.name).join(",") === "Zamora,Bodega principal" && ps[0].role === "recibe" && ps[1].role === "despacha", "Quien despacha (Bodega): el punto que recibe y el suyo", ps);
ps = await points(SANTI);
ok(ps.length === 2, "Quien recibe (Zamora): los dos del pedido", ps);
ps = await points(OWNER);
// (La tienda nueva trae además su propia «Bodega principal» automática.)
const names = (l) => l.map((x) => x.name);
ok(ps[0].point_id === Z && ps[1].point_id === B && ["Cisneros", "San Roque"].every((n) => names(ps).includes(n)) && !names(ps).includes("Vieja"),
  "El dueño: todos los activos, primero los del pedido (sin el inactivo)", names(ps));
ok((await points(ADMIN)).length === ps.length && (await points(TODOS)).length === ps.length, "Administrador y quien tiene todos los puntos: todos");
ok(/No puedes ver este pedido/.test(await err(OTRO, "select * from public.erp_sr_price_points($1)", [R]) ?? ""), "Otro punto que no ve el pedido: no");

console.log("Precios del punto elegido");
let m = await pp(SARA, Z);
ok(m.size === 2 && !m.has(FUERA), "Solo los productos del pedido", [...m.keys()]);
ok(Number(m.get(ZAP).price_1) === 20000 && m.get(ZAP).has_rule === true, "Zamora: zapatero a $20.000 (regla fija)", m.get(ZAP));
ok(Number(m.get(OLLA).price_1) === 33000 && Number(m.get(OLLA).price_2) === 31900, "Zamora: olla +10 % en precio 1 y 2", m.get(OLLA));
m = await pp(SARA, B);
ok(Number(m.get(ZAP).price_1) === 15000 && Number(m.get(ZAP).price_2) === 14000 && m.get(ZAP).has_rule === false, "Bodega sin reglas: precio general", m.get(ZAP));
m = await pp(OWNER, C);
ok(Number(m.get(ZAP).price_1) === 50000 && Number(m.get(OLLA).price_1) === 30000, "El dueño saca Cisneros: zapatero 50.000; olla sin regla, general", [...m.values()]);
m = await pp(ADMIN, S);
ok(Number(m.get(OLLA).price_1) === 36000, "El administrador saca San Roque (+20 %)", m.get(OLLA));
ok(/No puedes ver los precios de ese punto/.test(await err(SARA, "select * from public.erp_sr_point_prices($1, $2)", [R, C]) ?? ""), "Quien despacha no saca precios de Cisneros (no tiene acceso)");
ok(/No puedes ver los precios de ese punto/.test(await err(OWNER, "select * from public.erp_sr_point_prices($1, $2)", [R, "00000000-0000-0000-0000-000000000000"]) ?? ""), "Un punto que no es de la tienda: no");
ok(/No puedes ver este pedido/.test(await err(null, "select * from public.erp_sr_point_prices($1, $2)", [R, Z]) ?? ""), "Sin sesión: no");
const cols = (await raw("select pg_get_function_result('public.erp_sr_point_prices(uuid, uuid)'::regprocedure) r"))[0].r;
ok(!/cost/i.test(cols), "No devuelve costos", cols);

console.log(`
${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
