// Pruebas de 20261361: guardar en caja chulea solo, sacar o borrar quita el chulo, borrar una caja con productos.
import { makeDb } from "./setup.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const extra = `
alter table public.store_users add column if not exists point_id uuid;
alter table public.erp_stock_requests add column if not exists number int;
alter table public.erp_stock_requests add column if not exists updated_at timestamptz default now();
create table if not exists public.erp_stock_request_items (id uuid primary key default gen_random_uuid(), request_id uuid not null references public.erp_stock_requests(id) on delete cascade, product_id uuid not null,
  qty_requested integer not null, qty_approved integer, qty_received integer);
create table if not exists public.erp_stock_request_messages (id uuid primary key default gen_random_uuid(), request_id uuid not null, store_id uuid,
  user_id uuid, user_name text, body text not null, kind text not null default 'message', created_at timestamptz not null default clock_timestamp());
create or replace function public.erp__sr_perms(p_store uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from stores where id = p_store and owner_id = auth.uid())
    then jsonb_build_object('pt', null, 'manage', true, 'transfers', true, 'req', true)
    else jsonb_build_object('pt', (select point_id from store_users where store_id = p_store and user_id = auth.uid()),
      'manage', false, 'transfers', exists (select 1 from store_users where store_id = p_store and user_id = auth.uid()), 'req', true) end;
$$;
create or replace function public.erp__sr_access(p_store uuid, p_from uuid, p_to uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'attend', ((p->>'manage')::boolean or (p->>'transfers')::boolean) and ((p->>'pt') is null or (p->>'pt')::uuid = p_to),
    'request', ((p->>'pt') is null or (p->>'pt')::uuid = p_from)) from (select public.erp__sr_perms(p_store) p) x;
$$;
create or replace function public.erp__sr_visible(p_request uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from erp_stock_requests r cross join lateral (select public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id) a) x
    where r.id = p_request and ((x.a->>'attend')::boolean or (x.a->>'request')::boolean));
$$;
create or replace function public.erp_actor_name(p_store uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select display_name from store_users where store_id = p_store and user_id = auth.uid()), 'Dueño');
$$;
create or replace function public.erp__sr_system(p_request uuid, p_body text) returns void language sql security definer set search_path = public as $$
  insert into public.erp_stock_request_messages (request_id, user_id, kind, body) values (p_request, auth.uid(), 'system', p_body);
$$;
`;
const combined = path.join(os.tmpdir(), `remhub_sr_cajas_rapidas_${process.pid}.sql`);
fs.writeFileSync(combined, [fs.readFileSync(path.join(here, "fixtures/prod_ventas.sql"), "utf8"), extra].join("\n"));
process.on("unhandledRejection", (e) => { console.error("FALLA:", e?.message, e?.where ?? ""); process.exit(2); });
const { db } = await makeDb(combined, { twice: false });
fs.unlinkSync(combined);
const mig = (f) => fs.readFileSync(path.join(here, "migraciones", f), "utf8");
await db.exec(mig("20261277_pedido_checklist.sql"));
await db.exec(mig("20261348_cajas_pedidos.sql"));
await db.exec(mig("20261361_cajas_rapidas.sql"));
await db.exec(mig("20261361_cajas_rapidas.sql"));

const U = (n) => `a2400000-0000-0000-0000-${String(n).padStart(12, "0")}`;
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
const J = (x) => JSON.stringify(x);
const put = (u, R, box, items, nw = null, key = null) => as(u, "select public.erp_sr_box_put($1, $2, $3::jsonb, $4::jsonb, $5) r", [R, box, J(items), nw ? J(nw) : null, key]).then((x) => x[0].r);
const take = (u, box, items) => as(u, "select public.erp_sr_box_take($1, $2::jsonb) r", [box, items ? J(items) : null]).then((x) => x[0].r);
const del = (u, box, empty) => as(u, empty === undefined ? "select public.erp_sr_box_delete($1) r" : "select public.erp_sr_box_delete($1, $2) r", empty === undefined ? [box] : [box, empty]).then((x) => x[0].r);
const check = (u, R, item, on = true) => as(u, "select public.erp_sr_item_check($1, $2, 'pack', $3) r", [R, item, on]);
const packed = async (R) => (await raw("select item_id, checked_by_name, checked_at from erp_sr_item_checks where request_id = $1 and side = 'pack'", [R]));
const isPacked = async (item) => Number((await raw("select count(*) n from erp_sr_item_checks where item_id = $1 and side = 'pack'", [item]))[0].n) === 1;
const inBoxes = async (item) => Number((await raw("select coalesce(sum(qty),0) n from erp_sr_box_items where item_id = $1", [item]))[0].n);
const msgs = async (R) => (await raw("select body from erp_stock_request_messages where request_id = $1 order by created_at", [R])).map((x) => x.body);
const done = (list) => list.filter((m) => m.startsWith("📦✅")).length;

const [{ id: A }] = await raw("insert into stores (slug, name, owner_id) values ('cajas-r', 'LA VITRINA', $1) returning id", [OWNER]);
const wh = async (code, name) => (await raw("insert into erp_warehouses (store_id, code, name, active, kind) values ($1, $2, $3, true, 'point') returning id", [A, code, name]))[0].id;
const B = await wh("B", "Bodega"), Z = await wh("Z", "Zamora"), C = await wh("C", "Centro");
await raw("insert into store_users (store_id, user_id, role, point_id, display_name) values ($1, $2, 'seller', $3, 'Sara'), ($1, $4, 'seller', $5, 'Santiago'), ($1, $6, 'seller', $7, 'Otro')",
  [A, SARA, B, SANTI, Z, OTRO, C]);
const prod = async (n) => (await raw("insert into products (store_id, name) values ($1, $2) returning id", [A, n]))[0].id;
const P = [];
for (const n of ["COJIN", "CEPILLO", "RELOJ K41", "OLLA"]) P.push(await prod(n));
const snapshot = async () => J(await raw("select * from products where store_id = $1 order by id", [A]));
const stock0 = await snapshot();
// Zamora le pide a la Bodega: la Bodega (Sara) despacha. COJÍN 10, CEPILLO 6, RELOJ 4, OLLA 2.
const [{ id: R }] = await raw("insert into erp_stock_requests (store_id, from_point_id, to_point_id, number, status) values ($1, $2, $3, 600, 'preparing') returning id", [A, Z, B]);
const I = [];
for (const [k, p] of P.entries()) I.push((await raw("insert into erp_stock_request_items (request_id, product_id, qty_requested) values ($1, $2, $3) returning id", [R, p, [10, 6, 4, 2][k]]))[0].id);

console.log("Guardar en caja = chulear");
const c1 = await put(SARA, R, null, [{ item_id: I[1], qty: 6 }, { item_id: I[0], qty: 4 }]);
ok(c1.number === 1 && c1.checked === 1, "Caja 1: CEPILLO completo (6 de 6) se chulea solo; COJÍN (4 de 10) no", c1);
let pk = await packed(R);
ok(pk.length === 1 && pk[0].item_id === I[1] && pk[0].checked_by_name === "Sara", "El chulo queda a nombre de quien guardó", pk);
const c1b = await put(SARA, R, c1.box_id, [{ item_id: I[0], qty: 6 }]);
ok(c1b.checked === 1 && (await isPacked(I[0])), "Agregar a la Caja 1 lo que faltaba del COJÍN: se chulea", c1b);
// Chuleado a mano y metido a medias: guardar nunca quita un chulo.
await check(SARA, R, I[2]);
const c2 = await put(SARA, R, null, [{ item_id: I[2], qty: 1 }]);
ok(c2.number === 2 && c2.checked === 0 && (await isPacked(I[2])), "RELOJ chuleado a mano y 1 de 4 en la Caja 2: sigue chuleado", c2);

console.log("Mover no cambia los chulos");
const before = (await packed(R)).find((x) => x.item_id === I[1]).checked_at;
const nMsgs = (await msgs(R)).length;
const mv = (await as(SARA, "select public.erp_sr_box_move($1, $2, $3::jsonb) r", [c1.box_id, c2.box_id, J([{ item_id: I[1], qty: 6 }])]))[0].r;
ok(mv.ok && mv.to === 2 && (await isPacked(I[1])), "CEPILLO pasa entero de la Caja 1 a la 2: sigue chuleado", mv);
ok(String((await packed(R)).find((x) => x.item_id === I[1]).checked_at) === String(before), "…con su hora de siempre (no se quitó y se puso)");
ok((await msgs(R)).length === nMsgs, "Mover no escribe en el chat", (await msgs(R)).slice(nMsgs));
const mv2 = (await as(SARA, "select public.erp_sr_box_move($1, null, $2::jsonb) r", [c2.box_id, J([{ item_id: I[1], qty: 2 }])]))[0].r;
ok(mv2.to === 3 && (await isPacked(I[1])), "Partirlo en una caja nueva (Caja 3): sigue chuleado", mv2);
ok(await raw("select current_setting('remhub.sr_box_no_sync', true) v").then((x) => (x[0].v ?? "") === ""), "Después de mover, guardar vuelve a chulear (la marca interna se apaga)");

console.log("Sacar quita el chulo");
let t = await take(SARA, c1.box_id, [{ item_id: I[0], qty: 3 }]);
ok(t.unchecked === 1 && !(await isPacked(I[0])), "Sacar 3 del COJÍN: ya no está completo, pierde el chulo", t);
t = await take(SARA, c1.box_id, [{ item_id: I[0], qty: 1 }]);
ok(t.unchecked === 0, "Sacar otra: nada más que quitar", t);
await put(SARA, R, c1.box_id, [{ item_id: I[0], qty: 4 }]);
ok(await isPacked(I[0]), "Volver a meterlas: chuleado otra vez");
t = await take(SARA, c2.box_id, [{ item_id: I[2], qty: 1 }]);
ok(t.unchecked === 1 && !(await isPacked(I[2])), "RELOJ (chuleado a mano) sale de su caja y no queda completo: pierde el chulo", t);
await check(SARA, R, I[2]);
t = await take(SARA, c1.box_id, null);
ok(t.units === 10 && t.unchecked === 1 && !(await isPacked(I[0])) && (await isPacked(I[2])), "Vaciar la Caja 1: el COJÍN pierde el chulo; el RELOJ (no estaba ahí) lo conserva", t);
ok(await isPacked(I[1]), "CEPILLO, en otras cajas, sigue chuleado");

console.log("Lista completa en el chat, una vez");
await check(SARA, R, I[2], false);
await put(SARA, R, c1.box_id, [{ item_id: I[0], qty: 10 }]);
await put(SARA, R, c1.box_id, [{ item_id: I[2], qty: 4 }]);
ok(done(await msgs(R)) === 0, "Aún falta la OLLA: no dice que terminó");
const KEY = "c0000000-0000-0000-0000-000000000061";
const last = await put(SARA, R, null, [{ item_id: I[3], qty: 2 }], { name: "Ollas" }, KEY);
let m = await msgs(R);
ok(last.checked === 1 && done(m) === 1 && m.at(-1) === "📦✅ Sara terminó de chulear el empaque: 4 de 4 productos listos.", "La última caja completa la lista: queda en el chat", m.slice(-3));
const again = await put(SARA, R, null, [{ item_id: I[3], qty: 2 }], { name: "Ollas" }, KEY);
ok(again.repeated && done(await msgs(R)) === 1, "Doble toque: no repite caja ni aviso", again);

console.log("Borrar caja con todo");
ok(/tiene productos/.test(await err(SARA, "select public.erp_sr_box_delete($1)", [c1.box_id]) ?? ""), "Sin confirmar (como antes): una caja con productos no se borra");
ok(/tiene productos/.test(await err(SARA, "select public.erp_sr_box_delete($1, false)", [c1.box_id]) ?? ""), "p_empty = false: tampoco");
ok(/Solo quien despacha/.test(await err(SANTI, "select public.erp_sr_box_delete($1, true)", [c1.box_id]) ?? ""), "Quien pidió no borra cajas");
ok(/Solo quien despacha/.test(await err(OTRO, "select public.erp_sr_box_delete($1, true)", [c1.box_id]) ?? ""), "Otro punto tampoco");
await as(SARA, "select public.erp_sr_box_close($1, true)", [c1.box_id]);
const d = await del(SARA, c1.box_id, true);
m = await msgs(R);
ok(d.ok && d.number === 1 && d.refs === 2 && d.units === 14 && d.unchecked === 2, "Borrar la Caja 1 (cerrada, COJÍN 10 + RELOJ 4) de una vez", d);
ok((await inBoxes(I[0])) === 0 && (await inBoxes(I[2])) === 0 && !(await isPacked(I[0])) && !(await isPacked(I[2])), "Sus productos vuelven a «sin caja» y sin chulo");
ok(await isPacked(I[1]) && await isPacked(I[3]), "Los de otras cajas siguen chuleados");
ok(m.at(-1) === "🗑️ Sara borró la Caja 1: 2 ref. · 14 und. volvieron a «sin caja».", "Queda en el chat", m.at(-1));
ok((await del(SARA, c1.box_id, true)).repeated === true, "Doble toque: responde bien sin hacer nada");
const nums = (await raw("select number from erp_sr_box where request_id = $1 order by number", [R])).map((x) => x.number).join(",");
ok(nums === "2,3,4", "Las demás cajas conservan su número", nums);
const vacia = await put(SARA, R, null, [{ item_id: I[0], qty: 1 }]);
await take(SARA, vacia.box_id, null);
const nm = (await msgs(R)).length;
const dv = await del(SARA, vacia.box_id);
ok(dv.ok && dv.refs === 0 && (await msgs(R)).length === nm, "Una caja vacía se borra como siempre (sin aviso en el chat)", dv);

console.log("Después de salir");
ok((await snapshot()) === stock0, "Cajas y chulos no mueven el inventario");
await raw("update erp_stock_requests set status = 'dispatched' where id = $1", [R]);
ok(/ya salió|ya no se cambian/.test(await err(SARA, "select public.erp_sr_box_delete($1, true)", [c2.box_id]) ?? ""), "Pedido en camino: ya no se borran cajas");
const pk2 = await packed(R);
ok(pk2.length === 2, "Los chulos de empaque quedan como estaban", pk2.length);
ok(Number((await raw("select public.erp__sr_box_sync_checks(r, array[$2::uuid], false) n from erp_stock_requests r where r.id = $1", [R, I[1]]))[0].n) === 0 && (await isPacked(I[1])), "Fuera de pendiente/preparando, la ayuda no toca chulos");
ok(/permission denied|denegado/i.test(await err(SARA, "select public.erp__sr_box_sync_checks(null::erp_stock_requests, '{}'::uuid[], true)") ?? ""), "La ayuda interna no se llama desde afuera");

console.log(`\n${pass} bien, ${fail} mal`);
process.exit(fail ? 1 : 0);
