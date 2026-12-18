// Pruebas de 20261366: pedido interno o traslado se corrigen desde cualquiera de los dos lados, y el dueño o un
// administrador deshace una anulación. Con las funciones de enviar y recibir tal como están en Supabase
// (fixtures/prod_pedidos_nucleo_20261207.sql), igual que revertir_pedido.test.mjs.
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
  product_id uuid not null, qty_requested integer not null, qty_approved integer, qty_received integer, source_qty_at_request integer, dest_qty_at_request integer, note text,
  unique (request_id, product_id));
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
const combined = path.join(os.tmpdir(), `remhub_cda_${process.pid}.sql`);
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
for (const f of ["20261217_editar_traslado.sql", "20261277_pedido_checklist.sql", "20261280_pedido_traslado_unidos.sql", "20261282_anular_traslado_anula_pedido.sql",
  "20261283_comentarios_por_producto.sql", "20261348_cajas_pedidos.sql", "20261349_traslado_es_pedido.sql"]) {
  await db.exec(fs.readFileSync(path.join(MIG, f), "utf8"));
}

let pass = 0, fail = 0;
const ok = (c, l, x) => { if (c) { pass++; console.log("  ✔ " + l); } else { fail++; console.log("  ✘ " + l + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 500) : "")); } };
const raw = async (s, p) => (await db.query(s, p)).rows;
async function as(uid, s, p) {
  await db.query("select set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec("set role authenticated");
  try { return (await db.query(s, p)).rows; } finally { await db.exec("reset role"); await db.query("select set_config('test.uid', '', false)"); }
}
const err = async (u, s, p) => { try { await as(u, s, p); return null; } catch (e) { return e.message; } };
const J = (x) => JSON.stringify(x);

// Funciones de Supabase (07/12) que mueven el pedido: preparar, enviar, recibir y cerrar.
const BASE = fs.readFileSync(path.join(here, "fixtures/prod_pedidos_nucleo_20261207.sql"), "utf8");
const block = (head) => {
  const i = BASE.indexOf("-- ===== " + head);
  if (i < 0) throw new Error("No está en la línea base: " + head);
  const j = BASE.indexOf("\n-- ===== ", i + 10);
  return BASE.slice(i, j < 0 ? undefined : j);
};
for (const h of ["función: erp__sr_move_out(", "función: erp_stock_request_prepare(", "función: erp_stock_request_dispatch(",
  "función: erp_stock_request_receive(", "función: erp_stock_request_close(", "función: erp__transfer_internal_post()",
  "función de disparador: erp_sr_require_signatures()", "función de disparador: erp_sr_require_received_signature()",
  "disparador: erp_sr_require_signatures(", "disparador: erp_sr_require_received_signature("]) {
  await db.exec(block(h).replace(/^CREATE TRIGGER (\w+) /m, "DROP TRIGGER IF EXISTS $1 ON public.erp_stock_requests; CREATE TRIGGER $1 "));
}
await db.exec(`
create or replace function public.erp__store_boss(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    exists (select 1 from public.stores s where s.id = p_store and s.owner_id = auth.uid())
    or exists (select 1 from public.store_users su where su.store_id = p_store and su.user_id = auth.uid() and su.active and su.role = 'store_admin'))
$$;`);
// 20261360 (solo erp__sr_points_locked, para ver que sin traslado ya no bloquea) y 20261363.
const M60 = fs.readFileSync(path.join(MIG, "20261360_pedido_cambiar_datos.sql"), "utf8");
const pl = M60.indexOf("create or replace function public.erp__sr_points_locked");
await db.exec(M60.slice(pl, M60.indexOf("revoke all on function public.erp__sr_points_locked", pl)));
await db.exec(fs.readFileSync(path.join(MIG, "20261363_revertir_pedido.sql"), "utf8"));
const M = fs.readFileSync(path.join(MIG, "20261366_corregir_y_deshacer_anulacion.sql"), "utf8");
await db.exec(M);
await db.exec(M); // idempotente

const U = (n) => `cf930000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), BODEGA = U(2), ZAMORA = U(3), ADMIN = U(4);
await raw("insert into auth.users (id, email) values ($1, 'ROBIN')", [OWNER]);
const [{ id: A }] = await raw("insert into stores (slug, name, owner_id) values ('cda', 'LA VITRINA', $1) returning id", [OWNER]);
const B1 = (await raw("select public.erp_ensure_default_warehouse($1) id", [A]))[0].id;
const [{ id: Z }] = await raw("insert into erp_warehouses (store_id, code, name, active, kind) values ($1, 'Z', 'Sede Zamora', true, 'point') returning id", [A]);
await raw(`insert into store_users (store_id, user_id, role, point_id, display_name, active, permissions) values
  ($1, $2, 'seller', $3, 'Sara', true, '{transfers}'), ($1, $4, 'seller', $5, 'Santiago', true, '{}'), ($1, $6, 'store_admin', null, 'Admin', true, '{}')`,
  [A, BODEGA, B1, ZAMORA, Z, ADMIN]);
await raw("insert into erp_internal_points (point_id, store_id) values ($1, $2)", [Z, A]);
const prod = async (n) => (await raw("insert into products (store_id, name, stock, cost_price) values ($1, $2, 0, 1000) returning id", [A, n]))[0].id;
const P = await prod("OLLA"), Q = await prod("BATIDORA"), N = await prod("LICUADORA"), S = await prod("SARTEN");
for (const p of [P, Q, N, S]) await raw("select public.erp__move($1, $2, $3, 100, 'purchase', 'test', null, 1000, 'carga', null, true)", [A, B1, p]);
const level = async (wh, p) => Number((await raw("select coalesce((select qty from erp_stock_levels where warehouse_id = $1 and product_id = $2), 0) q", [wh, p]))[0].q);
const req = async (R) => (await raw("select * from erp_stock_requests where id = $1", [R]))[0];
const trf = async (T) => (await raw("select * from erp_transfers where id = $1", [T]))[0];
const msgs = async (R) => (await raw("select body from erp_stock_request_messages where request_id = $1 order by created_at", [R])).map((x) => x.body);
const lastMsg = async (R) => (await msgs(R)).at(-1) ?? "";
const sign = async (R, step, who = "JUAN") => raw("insert into erp_stock_request_signatures (request_id, store_id, step, signer_name) values ($1, $2, $3, $4)", [R, A, step, who]);
const steps = async (R) => (await raw("select step from erp_stock_request_signatures where request_id = $1 order by step", [R])).map((x) => x.step);
const items = async (R) => Object.fromEntries((await raw("select product_id, qty_requested, qty_approved, note from erp_stock_request_items where request_id = $1", [R]))
  .map((x) => [x.product_id, x]));
const revert = (u, R, from, key, reason = "Hay que cambiar el pedido") =>
  as(u, "select public.erp_sr_revert_step($1, $2, $3, $4) r", [R, from, reason, key]).then((x) => x[0].r);
const fix = (u, T, list, reason = "Se contó mal") =>
  as(u, "select public.erp_transfer_update_items($1, $2::jsonb, $3) r", [T, J(list), reason]).then((x) => x[0].r);
const unvoidT = (u, T, key, reason = "Fue sin querer") => as(u, "select public.erp_transfer_unvoid($1, $2, $3) r", [T, reason, key]).then((x) => x[0].r);
const unvoidR = (u, R, key, reason = "Fue sin querer") => as(u, "select public.erp_sr_unvoid($1, $2, $3) r", [R, reason, key]).then((x) => x[0].r);

// ------------------------------------------------------------------------------------------------------------
console.log("1. Traslado hecho en Inventario: se revierte a Preparando desde el pedido");
const [{ id: T1 }] = await as(OWNER, "select public.erp_create_transfer($1, $2, $3, 'directo', $4::jsonb) id", [A, B1, Z, J([{ product_id: P, qty: 10 }, { product_id: Q, qty: 5 }])]);
const R1 = (await raw("select id from erp_stock_requests where transfer_id = $1", [T1]))[0].id;
ok((await req(R1)).origin === "transfer" && (await req(R1)).status === "dispatched", "El traslado creó su pedido en camino");
ok((await level(B1, P)) === 90 && (await level(B1, Q)) === 95, "Salió de la Bodega");
let rv = await revert(ADMIN, R1, "dispatched", "a1");
let r = await req(R1);
ok(rv.ok && rv.status === "preparing" && r.status === "preparing" && r.transfer_id === null, "Ahora sí vuelve a Preparando (antes decía «anula el traslado en Traslados»)", { rv, r });
ok((await trf(T1)).status === "cancelled", "Su traslado quedó anulado");
ok((await level(B1, P)) === 100 && (await level(B1, Q)) === 100, "Las unidades volvieron a la Bodega", [await level(B1, P), await level(B1, Q)]);
ok(r.closed_at === null && !(await msgs(R1)).some((m) => m.includes("quedó cancelado")), "El pedido NO quedó cancelado por la anulación de su traslado");
ok((await lastMsg(R1)).includes("Era un traslado hecho en Inventario"), "El chat explica que ahora se corrige como pedido", await lastMsg(R1));
ok((await raw("select public.erp__sr_points_locked(r) l from erp_stock_requests r where id = $1", [R1]))[0].l === null, "«Cambiar datos» ya puede cambiar los lugares");
// Se corrige y se envía otra vez.
await raw("update erp_stock_request_items set qty_approved = 8 where request_id = $1 and product_id = $2", [R1, P]);
await sign(R1, "packed");
ok(/firma "Revisó"/.test(await err(BODEGA, "select public.erp_stock_request_dispatch($1, null, null, null)", [R1]) ?? ""), "Para enviar pide «Revisó»");
await sign(R1, "sent");
const d1 = (await as(BODEGA, "select public.erp_stock_request_dispatch($1, 'PEDRO', null, null) r", [R1]))[0].r;
const T1b = d1.transfer_id;
ok(T1b !== T1 && (await req(R1)).status === "dispatched" && (await level(B1, P)) === 92 && (await level(B1, Q)) === 95, "Sale con un traslado nuevo y lo corregido (8 OLLA)", d1);

// ------------------------------------------------------------------------------------------------------------
console.log("2. Pedido normal ya revisado: se corrige desde Traslados (dueño o administrador)");
const [{ id: R2 }] = await raw("insert into erp_stock_requests (store_id, from_point_id, to_point_id, status, number) values ($1, $2, $3, 'pending', 120) returning id", [A, Z, B1]);
await raw("insert into erp_stock_request_items (request_id, product_id, qty_requested) values ($1, $2, 10), ($1, $3, 5)", [R2, P, Q]);
await as(BODEGA, "select public.erp_stock_request_prepare($1, null)", [R2]);
await sign(R2, "packed"); await sign(R2, "sent"); await sign(R2, "delivered", "PEDRO");
const T2 = (await as(BODEGA, "select public.erp_stock_request_dispatch($1, 'PEDRO', 'JUAN', null) r", [R2]))[0].r.transfer_id;
const itP = (await raw("select id from erp_stock_request_items where request_id = $1 and product_id = $2", [R2, P]))[0].id;
// Cajas: 6 OLLA en la caja 1 y 4 en la caja 2; OLLA chuleada al empacar.
const [{ id: BX1 }] = await raw("insert into erp_sr_box (request_id, store_id, number) values ($1, $2, 1) returning id", [R2, A]);
const [{ id: BX2 }] = await raw("insert into erp_sr_box (request_id, store_id, number) values ($1, $2, 2) returning id", [R2, A]);
await raw("insert into erp_sr_box_items (box_id, item_id, request_id, qty) values ($1, $3, $4, 6), ($2, $3, $4, 4)", [BX1, BX2, itP, R2]);
await raw("insert into erp_sr_item_checks (item_id, request_id, side) values ($1, $2, 'pack')", [itP, R2]);
const ed = async (u, T) => (await as(u, "select public.erp_transfer_editable($1) r", [T]))[0].r;
ok((await ed(BODEGA, T2)).editable === false && (await ed(ADMIN, T2)).editable === true && (await ed(ADMIN, T2)).reviewed === true, "Ya revisado: lo puede corregir el administrador, no Sara", [await ed(BODEGA, T2), await ed(ADMIN, T2)]);
let fx = await fix(BODEGA, T2, [{ product_id: P, qty: 7 }, { product_id: N, qty: 2 }]);
ok(fx.ok === false && /solo el dueño o un administrador/.test(fx.error), "Sara (con permiso de traslados) no lo cambia después de «Revisó»", fx);
fx = await fix(ADMIN, T2, [{ product_id: P, qty: 7 }, { product_id: N, qty: 2 }], "Faltaban licuadoras y sobraban ollas");
ok(fx.ok && fx.changes === 3 && fx.after_review === true && fx.request_number === 120, "El administrador lo corrige (OLLA 10→7, BATIDORA quitada, LICUADORA nueva)", fx);
ok((await level(B1, P)) === 92 - 7 && (await level(B1, Q)) === 95 && (await level(B1, N)) === 98, "La Bodega se ajustó por la diferencia", [await level(B1, P), await level(B1, Q), await level(B1, N)]);
let its = await items(R2);
ok(its[P].qty_requested === 10 && its[P].qty_approved === 7, "En el pedido: OLLA pidió 10, va 7", its[P]);
ok(its[Q].qty_requested === 5 && its[Q].qty_approved === 0, "BATIDORA: pidió 5, ya no va (queda en 0, no se borra)", its[Q]);
ok(its[N]?.qty_requested === 2 && its[N].qty_approved === 2 && /Agregado al corregir el traslado/.test(its[N].note), "LICUADORA aparece en el pedido como agregada", its[N]);
const boxQ = await raw("select b.number, bi.qty from erp_sr_box_items bi join erp_sr_box b on b.id = bi.box_id where bi.item_id = $1 order by b.number", [itP]);
ok(J(boxQ) === J([{ number: 1, qty: 6 }, { number: 2, qty: 1 }]), "De las cajas salió lo que ya no cabe (3 de la caja 2)", boxQ);
ok((await raw("select count(*)::int n from erp_sr_item_checks where item_id = $1", [itP]))[0].n === 0, "La OLLA perdió su chulo (cambió)");
ok(J(await steps(R2)) === J(["delivered", "packed", "sent"]), "Las firmas se quedan (lo cambió el administrador después de revisado)", await steps(R2));
let m = await lastMsg(R2);
ok(m.includes("✏️ Admin corrigió los productos del traslado") && m.includes("ya estaba revisado") && m.includes("OLLA: 10 → 7")
  && m.includes("BATIDORA: se quitó (iban 5)") && m.includes("LICUADORA: nuevo, 2") && m.includes("Motivo: Faltaban licuadoras") && m.includes("salieron 3 de la caja 2"),
  "Todo queda en el chat del pedido", m);
// Y se recibe como siempre, con lo corregido.
await sign(R2, "received", "SANTIAGO");
await as(ZAMORA, "select public.erp_stock_request_receive($1, null, null)", [R2]);
ok((await req(R2)).status === "received" && (await level(Z, P)) === 7 && (await level(Z, N)) === 2 && (await level(Z, Q)) === 0, "Zamora recibe 7 OLLA y 2 LICUADORA",
  [await level(Z, P), await level(Z, N), await level(Z, Q)]);
fx = await fix(ADMIN, T2, [{ product_id: P, qty: 1 }]);
ok(fx.ok === false && /revierte el pedido a «En camino»/.test(fx.error), "Ya recibido: primero se revierte", fx);

// ------------------------------------------------------------------------------------------------------------
console.log("3. Traslado de Inventario sin revisar: Sara lo corrige y el pedido lo sigue");
const [{ id: T3 }] = await as(BODEGA, "select public.erp_create_transfer($1, $2, $3, 'x', $4::jsonb) id", [A, B1, Z, J([{ product_id: S, qty: 3 }])]);
const R3 = (await raw("select id from erp_stock_requests where transfer_id = $1", [T3]))[0].id;
await sign(R3, "packed");
await raw("insert into erp_transfer_signatures (transfer_id, store_id, step, signer_name) values ($1, $2, 'packed', 'JUAN')", [T3, A]);
fx = await fix(BODEGA, T3, [{ product_id: S, qty: 5 }]);
ok(fx.ok && fx.after_review === false && fx.packed_signature_removed === true, "Sara lo corrige antes de «Revisó»", fx);
its = await items(R3);
ok(its[S].qty_requested === 5 && its[S].qty_approved === 5, "El pedido (nació en Inventario) queda con 5", its[S]);
ok((await steps(R3)).length === 0 && (await raw("select count(*)::int n from erp_transfer_signatures where transfer_id = $1", [T3]))[0].n === 0, "Se quitó «Preparó» del pedido y del traslado");
ok((await lastMsg(R3)).includes("Se quitó la firma «Preparó»") && (await lastMsg(R3)).includes("SARTEN: 3 → 5"), "Y lo dice el chat", await lastMsg(R3));
ok((await level(B1, S)) === 95, "Salieron 2 más de la Bodega", await level(B1, S));

// ------------------------------------------------------------------------------------------------------------
console.log("4. Anular el traslado de un pedido y deshacer la anulación");
await as(OWNER, "select public.erp_cancel_transfer($1, 'me equivoqué de botón')", [T1b]);
r = await req(R1);
ok(r.status === "cancelled" && r.close_reason === "Traslado anulado: me equivoqué de botón", "El pedido quedó cancelado con el motivo", r);
m = (await msgs(R1)).find((x) => x.startsWith("🚫")) ?? "";
ok(m.startsWith("🚫 ROBIN anuló el traslado #") && m.includes("Motivo: me equivoqué de botón") && m.includes("Deshacer anulación"), "El chat dice quién lo anuló y por qué (antes: «alguien»)", m);
ok((await level(B1, P)) === 85 + 8 && (await level(B1, Q)) === 100, "La mercancía volvió a la Bodega", [await level(B1, P), await level(B1, Q)]);
ok(/Solo el dueño o un administrador/.test(await err(BODEGA, "select public.erp_sr_unvoid($1, 'x', 'b0')", [R1]) ?? ""), "Sara no deshace anulaciones");
ok(/Escribe por qué/.test(await err(ADMIN, "select public.erp_sr_unvoid($1, '  ', 'b1')", [R1]) ?? ""), "Sin motivo, no");
ok(/llave/.test(await err(ADMIN, "select public.erp_sr_unvoid($1, 'x', '')", [R1]) ?? ""), "Sin llave, no");
ok(/usa «↩️ Deshacer anulación»/.test(await err(ADMIN, "select public.erp_sr_revert_step($1, 'cancelled', 'x', 'b2')", [R1]) ?? ""), "«Revertir» en un cancelado lleva a «Deshacer anulación»");
let un = await unvoidR(ADMIN, R1, "b3");
r = await req(R1);
ok(un.ok && un.status === "in_transit" && un.request_status === "dispatched" && un.units === 13, "Desde el pedido: deshace la anulación del traslado", un);
ok(r.status === "dispatched" && r.closed_at === null && r.close_reason === null && r.transfer_id === T1b, "El pedido vuelve a «En camino» con el mismo traslado", r);
ok((await trf(T1b)).status === "in_transit" && (await trf(T1b)).cancelled_at === null, "El traslado vuelve a estar en tránsito");
ok((await level(B1, P)) === 85 && (await level(B1, Q)) === 95, "Las unidades salieron otra vez de la Bodega", [await level(B1, P), await level(B1, Q)]);
ok((await raw("select count(*)::int n from inventory_movements where ref_id = $1 and movement_type = 'transfer_unvoid'", [T1b]))[0].n === 2, "Queda en el kardex (2 movimientos)");
ok((await lastMsg(R1)).includes("↩️ Admin deshizo la anulación del traslado") && (await lastMsg(R1)).includes("Motivo: Fue sin querer"), "Y en el chat", await lastMsg(R1));
un = await unvoidR(ADMIN, R1, "b3");
ok(un.repeated === true && (await level(B1, P)) === 85, "La misma llave otra vez no repite nada", un);
ok((await raw("select count(*)::int n from erp_unvoids where transfer_id = $1", [T1b]))[0].n === 1, "Una sola fila en el historial");
ok(/no está anulado/.test(await err(ADMIN, "select public.erp_transfer_unvoid($1, 'x', 'b4')", [T1b]) ?? ""), "Un traslado en tránsito no tiene anulación que deshacer");
ok(/no está cancelado ni rechazado/.test(await err(ADMIN, "select public.erp_sr_unvoid($1, 'x', 'b5')", [R1]) ?? ""), "Un pedido en camino tampoco");
await sign(R1, "received", "SANTIAGO");
await as(ZAMORA, "select public.erp_stock_request_receive($1, null, null)", [R1]);
ok((await req(R1)).status === "received" && (await level(Z, P)) === 15, "Se recibe como siempre", await level(Z, P));

// Desde Traslados, el dueño: anular y deshacer otra vez (con el traslado directamente).
const [{ id: T5 }] = await as(OWNER, "select public.erp_create_transfer($1, $2, $3, 'x', $4::jsonb) id", [A, B1, Z, J([{ product_id: N, qty: 4 }])]);
const R5 = (await raw("select id from erp_stock_requests where transfer_id = $1", [T5]))[0].id;
await as(OWNER, "select public.erp_cancel_transfer($1, 'repetido')", [T5]);
ok((await req(R5)).status === "cancelled" && (await level(B1, N)) === 98, "Anulado desde Traslados");
un = await unvoidT(OWNER, T5, "c1", "No estaba repetido");
ok(un.ok && un.requests === `#${(await req(R5)).number}` && (await req(R5)).status === "dispatched" && (await level(B1, N)) === 94, "El dueño lo deshace desde Traslados y su pedido vuelve a «En camino»", un);

// ------------------------------------------------------------------------------------------------------------
console.log("5. Lo que no se puede deshacer");
ok(/se anuló al devolver el pedido #\d+ a «Preparando»/.test(await err(ADMIN, "select public.erp_transfer_unvoid($1, 'x', 'd1')", [T1]) ?? ""),
  "El traslado que se anuló al revertir su pedido a Preparando (ese pedido siguió)", await err(ADMIN, "select public.erp_transfer_unvoid($1, 'x', 'd1')", [T1]));
ok(/Llave de operación repetida/.test(await err(ADMIN, "select public.erp_transfer_unvoid($1, 'x', 'b3')", [T5]) ?? ""), "Una llave de otra operación no sirve");

// ------------------------------------------------------------------------------------------------------------
console.log("6. Pedido cancelado o rechazado antes de salir");
const [{ id: R6 }] = await raw("insert into erp_stock_requests (store_id, from_point_id, to_point_id, status, number) values ($1, $2, $3, 'pending', 130) returning id", [A, Z, B1]);
await raw("insert into erp_stock_request_items (request_id, product_id, qty_requested) values ($1, $2, 3)", [R6, P]);
await as(ZAMORA, "select public.erp_stock_request_close($1, 'cancel', 'ya no lo necesito')", [R6]);
ok((await req(R6)).status === "cancelled", "Zamora lo canceló");
un = await unvoidR(OWNER, R6, "e1", "Sí lo necesitan");
r = await req(R6);
ok(un.status === "pending" && r.status === "pending" && r.closed_at === null && r.close_reason === null, "Vuelve a «Enviado» (nadie lo había tomado)", r);
ok((await lastMsg(R6)).includes("deshizo la cancelación") && (await lastMsg(R6)).includes("ya no lo necesito"), "El chat cuenta qué se deshizo", await lastMsg(R6));
await as(BODEGA, "select public.erp_stock_request_prepare($1, null)", [R6]);
await as(BODEGA, "select public.erp_stock_request_close($1, 'reject', 'no hay')", [R6]);
ok((await req(R6)).status === "rejected", "La Bodega lo rechazó");
un = await unvoidR(ADMIN, R6, "e2", "Sí hay");
ok(un.status === "preparing" && (await req(R6)).status === "preparing", "Vuelve a «Preparando» (ya lo habían tomado)", un);
ok((await lastMsg(R6)).includes("deshizo el rechazo"), "Y dice «el rechazo»", await lastMsg(R6));

// ------------------------------------------------------------------------------------------------------------
console.log("7. Traslado viejo sin pedido, y si ya vendieron lo que volvió");
const [{ id: T7 }] = await as(OWNER, "select public.erp_create_transfer($1, $2, $3, 'viejo', $4::jsonb) id", [A, B1, Z, J([{ product_id: S, qty: 5 }])]);
await raw("delete from erp_stock_requests where transfer_id = $1", [T7]);
await as(OWNER, "select public.erp_cancel_transfer($1, 'x')", [T7]);
const sBefore = await level(B1, S);
await raw("select public.erp__move($1, $2, $3, $4, 'sale', 'test', null, null, 'venta', null, true)", [A, B1, S, -(sBefore - 2)]);
un = await unvoidT(ADMIN, T7, "f1", "Sí salió");
ok(un.ok && un.negative === true && un.requests === "" && (await level(B1, S)) === -3 && (await trf(T7)).status === "in_transit",
  "Sin pedido también se deshace; la Bodega queda en −3 y lo avisa", { un, s: await level(B1, S) });

console.log(`\n${pass} pasaron, ${fail} fallaron`);
if (fail) process.exit(1);
