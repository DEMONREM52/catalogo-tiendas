// Pruebas de 20261364: lo contado en «Llegó» se guarda al instante, lo ven todos y se borra al revertir.
// con las funciones de enviar y recibir tal como están en Supabase (fixtures/prod_pedidos_nucleo_20261207.sql).
import { makeDb } from "./setup.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIG = path.join(here, "migraciones");
const crlf = (s) => s.replace(/\r?\n/g, "\r\n");
const extra = `
create or replace function public.erp_can_any(p_store uuid, p_perms text[])
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    exists (select 1 from public.stores s where s.id = p_store and s.owner_id = auth.uid())
    or exists (select 1 from public.store_users su where su.store_id = p_store and su.user_id = auth.uid() and su.active
               and (su.role = 'store_admin' or su.permissions && p_perms)));
$$;
grant execute on function public.erp_can_any(uuid, text[]) to authenticated;
create table if not exists public.erp_transfer_signatures (id uuid primary key default gen_random_uuid(), transfer_id uuid, store_id uuid, step text,
  signer_name text, signer_doc text, signature text, notes text, via text, user_id uuid, signed_at timestamptz default now(), unique (transfer_id, step));
alter table public.erp_transfers add column if not exists checked_by_name text;
alter table public.erp_transfers add column if not exists track_token uuid default gen_random_uuid();
alter table public.erp_transfers add column if not exists track_expires_at timestamptz;
alter table public.erp_warehouses add column if not exists phone text;
alter table public.store_users add column if not exists point_id uuid;
alter table public.erp_stock_requests add column if not exists number int;
alter table public.erp_stock_requests add column if not exists transfer_id uuid;
alter table public.erp_stock_requests add column if not exists note text;
alter table public.erp_stock_requests add column if not exists requested_by_name text;
alter table public.erp_stock_requests add column if not exists handled_by_name text;
alter table public.erp_stock_requests add column if not exists last_message_at timestamptz;
alter table public.erp_stock_requests add column if not exists updated_at timestamptz default now();
alter table public.erp_stock_requests add column if not exists closed_at timestamptz;
alter table public.erp_stock_requests add column if not exists close_reason text;
alter table public.erp_stock_requests add column if not exists handled_by uuid;
alter table public.erp_stock_requests add column if not exists requested_by uuid;
create table if not exists public.erp_stock_request_items (id uuid primary key default gen_random_uuid(), request_id uuid not null references public.erp_stock_requests(id) on delete cascade,
  product_id uuid not null, qty_requested integer not null, qty_approved integer, qty_received integer, source_qty_at_request integer, dest_qty_at_request integer, note text);
create table if not exists public.erp_stock_request_signatures (id uuid primary key default gen_random_uuid(), request_id uuid not null, store_id uuid not null,
  step text not null, signer_name text not null, signer_doc text, signature text, notes text, via text not null default 'dashboard', user_id uuid, signed_at timestamptz not null default now());
create table if not exists public.erp_stock_request_messages (id uuid primary key default gen_random_uuid(), request_id uuid not null, store_id uuid,
  user_id uuid, user_name text, point_name text, body text not null, kind text not null default 'message', created_at timestamptz not null default clock_timestamp());
create or replace function public.erp__sr_access(p_store uuid, p_from uuid, p_to uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('attend', exists (select 1 from store_users where store_id = p_store and user_id = auth.uid() and point_id = p_to),
                            'request', exists (select 1 from store_users where store_id = p_store and user_id = auth.uid() and point_id = p_from),
                            'view', exists (select 1 from stores where id = p_store and owner_id = auth.uid()));
$$;
create or replace function public.erp__sr_visible(p_request uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from erp_stock_requests r cross join lateral (select public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id) a) x
    where r.id = p_request and ((x.a->>'attend')::boolean or (x.a->>'request')::boolean or (x.a->>'view')::boolean));
$$;
create or replace function public.erp__sr_system(p_request uuid, p_body text) returns void language sql security definer set search_path = public as $$
  insert into public.erp_stock_request_messages (request_id, user_id, kind, body) values (p_request, auth.uid(), 'system', p_body);
$$;
`;
const combined = path.join(os.tmpdir(), `remhub_cv_${process.pid}.sql`);
fs.writeFileSync(combined, [
  fs.readFileSync(path.join(here, "fixtures/prod_ventas.sql"), "utf8"),
  fs.readFileSync(path.join(MIG, "20261106_rentabilidad_precios_punto.sql"), "utf8"),
  crlf(fs.readFileSync(path.join(here, "fixtures/prod_finanzas.sql"), "utf8")),
  extra,
  crlf(fs.readFileSync(path.join(here, "fixtures/prod_traslados.sql"), "utf8")),
  ...["20261124_credito_traslados.sql", "20261125_rentabilidad_cadena.sql", "20261126_varias_bodegas.sql"].map((f) => fs.readFileSync(path.join(MIG, f), "utf8")),
].join("\n"));
process.on("unhandledRejection", (e) => { console.error("FALLA:", e?.message, e?.where ?? ""); process.exit(2); });
const { db } = await makeDb(combined, { twice: false });
fs.unlinkSync(combined);
for (const f of ["20261277_pedido_checklist.sql", "20261280_pedido_traslado_unidos.sql", "20261283_comentarios_por_producto.sql", "20261348_cajas_pedidos.sql", "20261349_traslado_es_pedido.sql", "20261349_traslado_es_pedido.sql"]) {
  await db.exec(fs.readFileSync(path.join(MIG, f), "utf8"));
}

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

// Funciones de Supabase (07/12) que mueven el pedido: preparar, enviar, recibir.
const BASE = fs.readFileSync(path.join(here, "fixtures/prod_pedidos_nucleo_20261207.sql"), "utf8");
const block = (head) => {
  const i = BASE.indexOf("-- ===== " + head);
  if (i < 0) throw new Error("No está en la línea base: " + head);
  const j = BASE.indexOf("\n-- ===== ", i + 10);
  return BASE.slice(i, j < 0 ? undefined : j);
};
for (const h of ["función: erp__sr_move_out(", "función: erp_stock_request_prepare(", "función: erp_stock_request_dispatch(",
  "función: erp_stock_request_receive(", "función: erp__transfer_internal_post()", "función de disparador: erp_sr_require_signatures()",
  "función de disparador: erp_sr_require_received_signature()", "disparador: erp_sr_require_signatures(", "disparador: erp_sr_require_received_signature("]) {
  await db.exec(block(h).replace(/^CREATE TRIGGER (\w+) /m, "DROP TRIGGER IF EXISTS $1 ON public.erp_stock_requests; CREATE TRIGGER $1 "));
}
await db.exec(`
create or replace function public.erp__store_boss(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    exists (select 1 from public.stores s where s.id = p_store and s.owner_id = auth.uid())
    or exists (select 1 from public.store_users su where su.store_id = p_store and su.user_id = auth.uid() and su.active and su.role = 'store_admin'))
$$;`);
await db.exec(fs.readFileSync(path.join(MIG, "20261363_revertir_pedido.sql"), "utf8"));
await db.exec(fs.readFileSync(path.join(MIG, "20261363_revertir_pedido.sql"), "utf8"));
for (let k = 0; k < 2; k++) await db.exec(fs.readFileSync(path.join(MIG, "20261364_pedido_conteo_en_vivo.sql"), "utf8")); // idempotente

const U = (n) => `cf920000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), BODEGA = U(2), ZAMORA = U(3), ADMIN = U(4);
const [{ id: A }] = await raw("insert into stores (slug, name, owner_id) values ('cv', 'LA VITRINA', $1) returning id", [OWNER]);
const B1 = (await raw("select public.erp_ensure_default_warehouse($1) id", [A]))[0].id;
const [{ id: Z }] = await raw("insert into erp_warehouses (store_id, code, name, active, kind) values ($1, 'Z', 'Sede Zamora', true, 'point') returning id", [A]);
await raw("insert into store_users (store_id, user_id, role, point_id, display_name, active) values ($1, $2, 'seller', $3, 'Sara', true), ($1, $4, 'seller', $5, 'Santiago', true), ($1, $6, 'store_admin', null, 'Admin', true)", [A, BODEGA, B1, ZAMORA, Z, ADMIN]);
await raw("insert into erp_internal_points (point_id, store_id) values ($1, $2)", [Z, A]);
const prod = async (n) => (await raw("insert into products (store_id, name, stock, cost_price) values ($1, $2, 0, 1000) returning id", [A, n]))[0].id;
const P = await prod("OLLA"), Q = await prod("BATIDORA");
for (const p of [P, Q]) await raw("select public.erp__move($1, $2, $3, 100, 'purchase', 'test', null, 1000, 'carga', null, true)", [A, B1, p]);
const level = async (wh, p) => Number((await raw("select coalesce((select qty from erp_stock_levels where warehouse_id = $1 and product_id = $2), 0) q", [wh, p]))[0].q);
const req = async (R) => (await raw("select * from erp_stock_requests where id = $1", [R]))[0];
const lastMsg = async (R) => (await raw("select body from erp_stock_request_messages where request_id = $1 order by created_at desc limit 1", [R]))[0]?.body ?? "";
const sign = async (R, step, who = "JUAN") => raw("insert into erp_stock_request_signatures (request_id, store_id, step, signer_name) values ($1, $2, $3, $4)", [R, A, step, who]);
const steps = async (R) => (await raw("select step from erp_stock_request_signatures where request_id = $1 order by step", [R])).map((x) => x.step);
const docs = async (T) => (await raw("select kind, status from erp_internal_docs where transfer_id = $1 order by created_at", [T]));
const revert = (u, R, from, key, reason = "Se equivocaron al recibir") =>
  as(u, "select public.erp_sr_revert_step($1, $2, $3, $4) r", [R, from, reason, key]).then((x) => x[0].r);
const revertErr = (u, R, from, key, reason = "Se equivocaron al recibir") =>
  err(u, "select public.erp_sr_revert_step($1, $2, $3, $4)", [R, from, reason, key]);

const counts = async (R) => (await as(ZAMORA, "select item_id, qty, counted_by_name from public.erp_sr_counts($1) order by qty", [R]));
const setCounts = (u, R, items, clear = false) => as(u, "select public.erp_sr_count_set($1, $2::jsonb, $3) r", [R, items === null ? null : J(items), clear]).then((x) => x[0].r);
const setErr = (u, R, items, clear = false) => err(u, "select public.erp_sr_count_set($1, $2::jsonb, $3)", [R, items === null ? null : J(items), clear]);
const updatedAt = async (R) => (await raw("select updated_at::text u from erp_stock_requests where id = $1", [R]))[0].u;

console.log("Pedido en camino");
const [{ id: R }] = await raw("insert into erp_stock_requests (store_id, from_point_id, to_point_id, status, number) values ($1, $2, $3, 'pending', 78) returning id", [A, Z, B1]);
await raw("insert into erp_stock_request_items (request_id, product_id, qty_requested) values ($1, $2, 3), ($1, $3, 5)", [R, P, Q]);
const items = await raw("select id, product_id from erp_stock_request_items where request_id = $1", [R]);
const IP = items.find((x) => x.product_id === P).id, IQ = items.find((x) => x.product_id === Q).id;
ok(/mientras el pedido va en camino/.test(await setErr(ZAMORA, R, [{ item_id: IP, qty: 0 }]) ?? ""), "Antes de salir no se cuenta lo que llegó");
await as(BODEGA, "select public.erp_stock_request_prepare($1, null)", [R]);
await sign(R, "packed"); await sign(R, "sent");
await as(BODEGA, "select public.erp_stock_request_dispatch($1, null, null, null)", [R]);
ok((await req(R)).status === "dispatched", "Va en camino");

console.log("Contar «Llegó»");
ok(/Solo quien recibe/.test(await setErr(BODEGA, R, [{ item_id: IP, qty: 0 }]) ?? ""), "Quien despacha no anota lo que llegó");
const before = await updatedAt(R);
let res = await setCounts(ZAMORA, R, [{ item_id: IP, qty: 0 }]);
ok(res.ok && res.changed === 1, "Zamora anota que llegaron 0 del zapatero", res);
let c = await counts(R);
ok(c.length === 1 && c[0].item_id === IP && c[0].qty === 0 && c[0].counted_by_name, "Queda guardado, con quién lo contó", c);
ok((await updatedAt(R)) !== before, "Toca el pedido: la conexión en vivo avisa a todos");
ok((await as(BODEGA, "select count(*)::int n from public.erp_sr_counts($1)", [R]))[0].n === 1, "La Bodega también ve lo contado");
ok(/No puedes ver/.test(await err(U(77), "select * from public.erp_sr_counts($1)", [R]) ?? ""), "Alguien ajeno no lo ve");
const same = await updatedAt(R);
res = await setCounts(ZAMORA, R, [{ item_id: IP, qty: 0 }]);
ok(res.changed === 0 && (await updatedAt(R)) === same, "Guardar lo mismo no cambia nada ni avisa");
res = await setCounts(ADMIN, R, [{ item_id: IP, qty: 2 }, { item_id: IQ, qty: 6 }]);
c = await counts(R);
ok(res.changed === 2 && c.map((x) => x.qty).join() === "2,6", "Un administrador también cuenta (2 y 6)", c);
ok(/cantidad válida/.test(await setErr(ZAMORA, R, [{ item_id: IP, qty: -1 }]) ?? ""), "Negativo, no");
ok(/cantidad válida/.test(await setErr(ZAMORA, R, [{ item_id: IP, qty: "3" }]) ?? ""), "Texto, no");
ok(/ya no está en el pedido/.test(await setErr(ZAMORA, R, [{ item_id: U(99), qty: 1 }]) ?? ""), "Un producto que no es del pedido, no");
ok((await counts(R)).map((x) => x.qty).join() === "2,6", "Si algo falla no se guarda nada (todo o nada)");
res = await setCounts(ZAMORA, R, [{ item_id: IQ, qty: null }]);
ok(res.changed === 1 && (await counts(R)).length === 1, "qty null quita ese conteo");
res = await setCounts(ZAMORA, R, null, true);
ok(res.changed === 1 && (await counts(R)).length === 0, "Borrar todo el conteo");

console.log("Recibir con lo contado y revertir");
await setCounts(ZAMORA, R, [{ item_id: IP, qty: 2 }]);
await sign(R, "received", "SANTIAGO");
await as(ZAMORA, "select public.erp_stock_request_receive($1, $2::jsonb, 'faltó 1')", [R, J([{ product_id: P, received_qty: 2 }, { product_id: Q, received_qty: 5 }])]);
ok((await req(R)).status === "received" && (await counts(R)).length === 1, "Recibido: lo contado se queda como constancia");
ok(/mientras el pedido va en camino/.test(await setErr(ZAMORA, R, [{ item_id: IP, qty: 3 }]) ?? ""), "Recibido: ya no se cambia lo contado");
await revert(ADMIN, R, "received", "c1");
ok((await req(R)).status === "dispatched" && (await counts(R)).length === 0, "Al revertir a En camino se borra lo contado (se cuenta de nuevo)");
await setCounts(ZAMORA, R, [{ item_id: IP, qty: 3 }]);
await revert(ADMIN, R, "dispatched", "c2", "Cambiar cantidades");
ok((await counts(R)).length === 0, "Y al volver a Preparando también");

console.log(`\n${pass} pasaron, ${fail} fallaron`);
if (fail) process.exit(1);
