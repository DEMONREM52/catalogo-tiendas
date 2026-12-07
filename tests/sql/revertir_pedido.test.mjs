// Pruebas de 20261363: revertir un pedido interno paso a paso (Recibido → En camino → Preparando → Enviado),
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
const combined = path.join(os.tmpdir(), `remhub_rv_${process.pid}.sql`);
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
await db.exec(fs.readFileSync(path.join(MIG, "20261363_revertir_pedido.sql"), "utf8")); // idempotente

const U = (n) => `cf910000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), BODEGA = U(2), ZAMORA = U(3), ADMIN = U(4);
const [{ id: A }] = await raw("insert into stores (slug, name, owner_id) values ('rv', 'LA VITRINA', $1) returning id", [OWNER]);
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

console.log("Pedido normal: preparar, enviar y recibir con diferencias");
const [{ id: R }] = await raw("insert into erp_stock_requests (store_id, from_point_id, to_point_id, status, number) values ($1, $2, $3, 'pending', 84) returning id", [A, Z, B1]);
await raw("insert into erp_stock_request_items (request_id, product_id, qty_requested) values ($1, $2, 10), ($1, $3, 5)", [R, P, Q]);
await as(BODEGA, "select public.erp_stock_request_prepare($1, null)", [R]);
await sign(R, "packed"); await sign(R, "sent"); await sign(R, "delivered", "PEDRO");
const d1 = (await as(BODEGA, "select public.erp_stock_request_dispatch($1, 'PEDRO', 'JUAN', null) r", [R]))[0].r;
const T1 = d1.transfer_id;
ok((await level(B1, P)) === 90 && (await level(B1, Q)) === 95, "Al enviar salió de la Bodega");
await sign(R, "received", "SANTIAGO");
await as(ZAMORA, "select public.erp_stock_request_receive($1, $2::jsonb, 'mal contado')", [R, J([{ product_id: P, received_qty: 8 }, { product_id: Q, received_qty: 7 }])]);
ok((await req(R)).status === "received", "Recibido");
ok((await level(Z, P)) === 8 && (await level(B1, P)) === 92 && (await level(Z, Q)) === 7 && (await level(B1, Q)) === 93, "Recibido con diferencias (faltaron 2 OLLA, llegaron 2 BATIDORA de más)",
  [await level(Z, P), await level(B1, P), await level(Z, Q), await level(B1, Q)]);
ok((await docs(T1)).some((d) => d.kind === "transfer" && d.status === "active"), "Zamora quedó debiendo el traslado", await docs(T1));

console.log("Quién puede revertir");
ok(/Solo el dueño o un administrador/.test(await revertErr(BODEGA, R, "received", "x1") ?? ""), "La Bodega no revierte");
ok(/Solo el dueño o un administrador/.test(await revertErr(ZAMORA, R, "received", "x2") ?? ""), "Zamora no revierte");
ok(/Escribe por qué/.test(await revertErr(ADMIN, R, "received", "x3", "  ") ?? ""), "Sin motivo, no");
ok(/cambió mientras tanto/.test(await revertErr(ADMIN, R, "dispatched", "x4") ?? ""), "Si el pedido ya no está como lo vio, no hace nada");
ok(/llave/.test(await revertErr(ADMIN, R, "received", "") ?? ""), "Sin llave, no");

console.log("Recibido → En camino");
let rv = await revert(ADMIN, R, "received", "k1");
ok(rv.ok && rv.status === "dispatched", "El administrador lo devuelve a En camino", rv);
let r = await req(R);
ok(r.status === "dispatched" && r.closed_at === null && r.close_reason === null && r.transfer_id === T1, "En camino otra vez, con el mismo traslado", r);
ok((await level(Z, P)) === 0 && (await level(Z, Q)) === 0, "Lo que entró a Zamora salió", [await level(Z, P), await level(Z, Q)]);
ok((await level(B1, P)) === 90 && (await level(B1, Q)) === 95, "La Bodega quedó como con el traslado en camino (90 y 95)", [await level(B1, P), await level(B1, Q)]);
ok((await raw("select status from erp_transfers where id = $1", [T1]))[0].status === "in_transit", "El traslado vuelve a estar en tránsito");
ok((await raw("select count(*)::int n from erp_transfer_items where transfer_id = $1 and received_qty is not null", [T1]))[0].n === 0, "Sin cantidades recibidas en el traslado");
ok((await raw("select count(*)::int n from erp_stock_request_items where request_id = $1 and qty_received is not null", [R]))[0].n === 0, "Sin cantidades recibidas en el pedido");
ok((await docs(T1)).every((d) => d.status === "void"), "La deuda de ese traslado se anuló", await docs(T1));
ok(!(await steps(R)).includes("received") && (await steps(R)).includes("sent"), "Se borró solo la firma «Recibió»", await steps(R));
let m = await lastMsg(R);
ok(m.includes("↩️") && m.includes("de «Recibido» a «En camino»") && m.includes("Motivo: Se equivocaron al recibir"), "Queda en el chat con el motivo", m);
ok((await raw("select count(*)::int n from inventory_movements where ref_id = $1 and movement_type = 'transfer_revert'", [T1]))[0].n === 4, "Queda en el kardex (4 movimientos)");
rv = await revert(ADMIN, R, "received", "k1");
ok(rv.repeated === true && (await level(B1, P)) === 90 && (await level(Z, P)) === 0, "La misma llave otra vez no repite nada", rv);
ok((await raw("select count(*)::int n from erp_sr_reverts where request_id = $1", [R]))[0].n === 1, "Una sola fila en el historial");

console.log("Recibir otra vez, bien");
await sign(R, "received", "SANTIAGO");
await as(ZAMORA, "select public.erp_stock_request_receive($1, null, null)", [R]);
ok((await level(Z, P)) === 10 && (await level(Z, Q)) === 5 && (await level(B1, P)) === 90, "Ahora entra completo", [await level(Z, P), await level(Z, Q)]);
ok((await docs(T1)).filter((d) => d.status === "active").length === 1, "La deuda se cobra otra vez (una sola activa)", await docs(T1));

console.log("Paso a paso hasta el principio");
await revert(OWNER, R, "received", "k2");
ok((await req(R)).status === "dispatched" && (await level(Z, P)) === 0, "El dueño también revierte");
rv = await revert(OWNER, R, "dispatched", "k3", "Hay que cambiar cantidades");
r = await req(R);
ok(rv.status === "preparing" && r.status === "preparing" && r.transfer_id === null, "En camino → Preparando, suelto del traslado", r);
ok((await raw("select status from erp_transfers where id = $1", [T1]))[0].status === "cancelled", "El traslado quedó anulado");
ok((await level(B1, P)) === 100 && (await level(B1, Q)) === 100, "Las unidades volvieron a la Bodega", [await level(B1, P), await level(B1, Q)]);
ok(J(await steps(R)) === J(["packed"]), "Quedó solo la firma «Preparó»", await steps(R));
ok((await lastMsg(R)).includes("de «En camino» a «Preparando»"), "Queda en el chat");
rv = await revert(OWNER, R, "preparing", "k4", "Que lo tome otra persona");
r = await req(R);
ok(rv.status === "pending" && r.status === "pending" && r.handled_by_name === null, "Preparando → Enviado, sin quien lo atienda", r);
ok(/al principio/.test(await revertErr(OWNER, R, "pending", "k5") ?? ""), "Desde «Enviado» ya no hay paso atrás");
ok((await raw("select count(*)::int n from erp_sr_reverts where request_id = $1", [R]))[0].n === 4, "Historial con los 4 pasos");

console.log("Enviar otra vez después de revertir");
await as(BODEGA, "select public.erp_stock_request_prepare($1, null)", [R]);
ok(/firma "Revisó"/.test(await err(BODEGA, "select public.erp_stock_request_dispatch($1, null, null, null)", [R]) ?? ""), "Pide firmar «Revisó» otra vez");
await sign(R, "sent");
const d2 = (await as(BODEGA, "select public.erp_stock_request_dispatch($1, null, null, null) r", [R]))[0].r;
ok(d2.transfer_id !== T1 && (await level(B1, P)) === 90, "Sale con un traslado nuevo", d2);

console.log("Si ya vendieron lo recibido");
await sign(R, "received", "SANTIAGO");
await as(ZAMORA, "select public.erp_stock_request_receive($1, null, null)", [R]);
await raw("select public.erp__move($1, $2, $3, -10, 'sale', 'test', null, null, 'venta', null, true)", [A, Z, P]);
await revert(ADMIN, R, "received", "k6");
ok((await level(Z, P)) === -10, "Zamora queda en negativo", await level(Z, P));
ok((await lastMsg(R)).includes("⚠️ Inventario en negativo") && (await lastMsg(R)).includes("OLLA"), "Y lo avisa en el chat", await lastMsg(R));

console.log("Pedido que nació de un traslado de Inventario");
const [{ id: T3 }] = await as(OWNER, "select public.erp_create_transfer($1, $2, $3, 'directo', $4::jsonb) id", [A, B1, Z, J([{ product_id: Q, qty: 3 }])]);
const R3 = (await raw("select id from erp_stock_requests where transfer_id = $1", [T3]))[0].id;
ok(/anula el traslado en Traslados/.test(await revertErr(ADMIN, R3, "dispatched", "k7") ?? ""), "No vuelve a Preparando: se anula en Traslados");
await as(OWNER, "select public.erp_confirm_transfer($1, null, '')", [T3]);
ok((await req(R3)).status === "received", "Recibido desde Traslados");
rv = await revert(ADMIN, R3, "received", "k8");
ok(rv.status === "dispatched" && (await raw("select status from erp_transfers where id = $1", [T3]))[0].status === "in_transit", "Sí vuelve de Recibido a En camino (sin firmas de envío)", rv);

console.log("Cerrados");
const [{ id: R4 }] = await raw("insert into erp_stock_requests (store_id, from_point_id, to_point_id, status, number) values ($1, $2, $3, 'cancelled', 90) returning id", [A, Z, B1]);
ok(/cancelado no se revierte/.test(await revertErr(ADMIN, R4, "cancelled", "k9") ?? ""), "Un pedido cancelado no se revierte");

console.log(`\n${pass} pasaron, ${fail} fallaron`);
if (fail) process.exit(1);
