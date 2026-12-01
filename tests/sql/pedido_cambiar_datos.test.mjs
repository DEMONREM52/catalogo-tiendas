// Pruebas de 20261360: el dueño y los administradores cambian de dónde sale, para dónde va, quién lo pidió,
// prioridad, para cuándo y nota de un pedido interno, sin dañar lo que ya está hecho.
import { makeDb } from "./setup.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
// Lo mismo que tests/sql/pedido_agregar_quitar.test.mjs (acceso, nombre de quien actúa, mensajes del sistema).
const src = fs.readFileSync(path.join(here, "pedido_agregar_quitar.test.mjs"), "utf8");
const srFixture = src.slice(src.indexOf("const extra = `") + "const extra = `".length, src.indexOf("`;", src.indexOf("const extra = `")));
// Columnas y tablas de producción que usa la migración (las de 20261268, 1272, 1277, 1346 y 1348, en mínimo).
const extra = `
alter table public.erp_stock_requests add column if not exists priority text not null default 'normal';
alter table public.erp_stock_requests add column if not exists note text;
alter table public.erp_stock_requests add column if not exists needed_by date;
alter table public.erp_stock_requests add column if not exists requested_by uuid;
alter table public.erp_stock_requests add column if not exists requested_by_name text;
alter table public.erp_stock_requests add column if not exists handled_by uuid;
alter table public.erp_stock_requests add column if not exists handled_by_name text;
alter table public.erp_stock_requests add column if not exists transfer_id uuid;
alter table public.erp_stock_requests add column if not exists origin text not null default 'request';
alter table public.erp_warehouses add column if not exists kind text default 'point';
create table if not exists public.erp_sr_batches (id uuid primary key default gen_random_uuid(), store_id uuid, number int, source_point_id uuid);
alter table public.erp_stock_requests add column if not exists batch_id uuid references public.erp_sr_batches(id) on delete set null;
create table if not exists public.erp_sr_item_checks (item_id uuid not null, request_id uuid not null, side text not null, checked_by uuid,
  checked_by_name text, checked_at timestamptz default now(), primary key (item_id, side));
create table if not exists public.erp_sr_box (id uuid primary key default gen_random_uuid(), request_id uuid not null, store_id uuid, number int not null);
create table if not exists public.erp_sr_box_items (box_id uuid not null references public.erp_sr_box(id) on delete cascade, item_id uuid not null,
  request_id uuid not null, qty int not null, primary key (box_id, item_id));
create table if not exists public.erp_sr_notify (request_id uuid not null, user_id uuid not null, added_by uuid, created_at timestamptz default now(),
  primary key (request_id, user_id));
create or replace function public.erp__member_name(p_store uuid, p_user uuid)
returns text language sql stable security definer set search_path = public as $fn$
  select coalesce(
    (select nullif(btrim(coalesce(to_jsonb(su) ->> 'display_name', to_jsonb(su) ->> 'username', '')), '') from public.store_users su where su.store_id = p_store and su.user_id = p_user),
    (select 'Dueño' from public.stores s where s.id = p_store and s.owner_id = p_user),
    'Alguien');
$fn$;
`;
const combined = path.join(os.tmpdir(), `remhub_sr_edit_${process.pid}.sql`);
fs.writeFileSync(combined, [fs.readFileSync(path.join(here, "fixtures/prod_ventas.sql"), "utf8"), srFixture, extra].join("\n"));
process.on("unhandledRejection", (e) => { console.error("FALLA:", e?.message, e?.where ?? ""); process.exit(2); });
const { db } = await makeDb(combined, { twice: false });
fs.unlinkSync(combined);
const mig = fs.readFileSync(path.join(here, "migraciones", "20261360_pedido_cambiar_datos.sql"), "utf8");
await db.exec(mig);
await db.exec(mig);

const U = (n) => `a3600000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), ADMIN = U(2), SARA = U(3), MARIA = U(4), JUAN = U(5), EX = U(6), OTHER = U(7);
let pass = 0, fail = 0;
const ok = (c, l, x) => { if (c) { pass++; console.log("  ✔ " + l); } else { fail++; console.log("  ✘ " + l + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 500) : "")); } };
const raw = async (s, p) => (await db.query(s, p)).rows;
async function as(uid, s, p) {
  await db.query("select set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec("set role authenticated");
  try { return (await db.query(s, p)).rows; } finally { await db.exec("reset role"); await db.query("select set_config('test.uid', '', false)"); }
}
const err = async (u, s, p) => { try { await as(u, s, p); return null; } catch (e) { return e.message; } };
const lastMsg = async (R) => (await raw("select body from erp_stock_request_messages where request_id = $1 order by created_at desc limit 1", [R]))[0]?.body ?? "";
const req = async (R) => (await raw("select * from erp_stock_requests where id = $1", [R]))[0];

const [{ id: A }] = await raw("insert into stores (slug, name, owner_id) values ('vit', 'LA VITRINA', $1) returning id", [OWNER]);
const [{ id: A2 }] = await raw("insert into stores (slug, name, owner_id) values ('otra', 'OTRA', $1) returning id", [OTHER]);
const wh = async (store, code, name, active = true, kind = "point") =>
  (await raw("insert into erp_warehouses (store_id, code, name, active, kind) values ($1, $2, $3, $4, $5) returning id", [store, code, name, active, kind]))[0].id;
const BOD = await wh(A, "B", "Bodega principal", true, "warehouse"), BOD2 = await wh(A, "B2", "Bodega 2", true, "warehouse");
const VIT = await wh(A, "V", "P. LA VITRINA 514"), ZAM = await wh(A, "Z", "SEDE ZAMORA"), OLD = await wh(A, "O", "Punto cerrado", false);
const FOREIGN = await wh(A2, "X", "De otra tienda");
await raw(`insert into store_users (store_id, user_id, role, point_id, display_name, active) values
  ($1, $2, 'store_admin', null, 'Ana Admin', true), ($1, $3, 'seller', $4, 'Sara', true), ($1, $5, 'seller', $6, 'MARIA ELENA', true),
  ($1, $7, 'seller', $8, 'Juan', true), ($1, $9, 'seller', $6, 'Ex empleado', false)`, [A, ADMIN, SARA, BOD, MARIA, VIT, JUAN, ZAM, EX]);
const prod = async (name) => (await raw("insert into products (store_id, name) values ($1, $2) returning id", [A, name]))[0].id;
const CAM = await prod("CAMARA 2 LENTES"), BOMB = await prod("CAMARA BOMBILLO");
await raw("insert into erp_stock_levels (warehouse_id, product_id, store_id, qty) values ($1, $2, $5, 1100), ($1, $3, $5, 1069), ($4, $2, $5, 7), ($6, $3, $5, 3)", [BOD, CAM, BOMB, BOD2, A, ZAM]);
let n = 80;
const newReq = async (status = "pending", extraCols = {}) => {
  const [{ id }] = await raw(`insert into erp_stock_requests (store_id, from_point_id, to_point_id, number, status, requested_by, requested_by_name, priority)
    values ($1, $2, $3, $4, $5, $6, 'MARIA ELENA', 'normal') returning id`, [A, VIT, BOD, ++n, status, MARIA]);
  for (const [k, v] of Object.entries(extraCols)) await raw(`update erp_stock_requests set ${k} = $1 where id = $2`, [v, id]);
  await raw("insert into erp_stock_request_items (request_id, product_id, qty_requested, qty_approved, source_qty_at_request, dest_qty_at_request) values ($1, $2, 4, 4, 1100, 0), ($1, $3, 5, 6, 1069, 41)", [id, CAM, BOMB]);
  return id;
};
const edit = (uid, R, o = {}) => as(uid, "select public.erp_sr_edit($1, $2, $3, $4, $5, $6, $7, $8) r",
  [R, o.source ?? BOD, o.dest ?? VIT, o.by ?? null, o.priority ?? "normal", o.needed ?? null, o.note ?? null, o.reset ?? false]).then((x) => x[0].r);

console.log("Quién puede");
const R1 = await newReq();
ok((await as(OWNER, "select public.erp_sr_can_edit($1) c", [A]))[0].c === true, "El dueño puede");
ok((await as(ADMIN, "select public.erp_sr_can_edit($1) c", [A]))[0].c === true, "Un administrador puede");
ok((await as(SARA, "select public.erp_sr_can_edit($1) c", [A]))[0].c === false, "Una vendedora no");
ok((await as(OTHER, "select public.erp_sr_can_edit($1) c", [A]))[0].c === false, "El dueño de otra tienda no");
ok(/Solo el dueño o un administrador/.test(await err(SARA, "select public.erp_sr_edit($1, $2, $3, null, 'normal', null, null)", [R1, BOD2, VIT]) ?? ""), "Sara no puede cambiarlo");
ok(/Solo el dueño o un administrador/.test(await err(OTHER, "select public.erp_sr_edit($1, $2, $3, null, 'normal', null, null)", [R1, BOD2, VIT]) ?? ""), "Ni alguien de otra tienda");
const optNo = (await as(SARA, "select public.erp_sr_edit_options($1) o", [R1]))[0].o;
ok(optNo.can === false && !optNo.points && !optNo.people, "A Sara las opciones solo le dicen que no (sin lugares ni personas)", optNo);
ok((await err(null, "select public.erp_sr_edit_options($1)", [R1])) !== null || (await as(null, "select public.erp_sr_edit_options($1) o", [R1]))[0].o.can === false, "Sin sesión no");

console.log("Opciones");
const opt = (await as(ADMIN, "select public.erp_sr_edit_options($1) o", [R1]))[0].o;
ok(opt.can === true && opt.current.source_id === BOD && opt.current.dest_id === VIT && opt.current.requested_by === MARIA && opt.points_locked === null,
  "Trae de dónde sale, para dónde va y quién pidió, y se puede cambiar", opt.current);
ok(opt.points.some((p) => p.id === BOD2) && !opt.points.some((p) => p.id === OLD) && !opt.points.some((p) => p.id === FOREIGN), "Lugares activos de la tienda (ni cerrados ni de otra tienda)");
ok(opt.people.length === 5 && opt.people[0].role === "owner" && !opt.people.some((p) => p.user_id === EX) && opt.people.some((p) => p.name === "Juan" && p.point === "SEDE ZAMORA"),
  "Personas: el dueño primero, el equipo activo con su punto, sin los inactivos", opt.people);

console.log("Cambiar para dónde va y quién lo pidió");
let res = await edit(ADMIN, R1, { dest: ZAM, by: JUAN, priority: "urgent", needed: "2026-12-05", note: "Para la vitrina nueva" });
let r = await req(R1);
ok(res.ok && res.changed === 5 && r.from_point_id === ZAM && r.to_point_id === BOD && r.requested_by === JUAN && r.requested_by_name === "Juan"
  && r.priority === "urgent" && String(r.needed_by?.toISOString?.() ?? r.needed_by).startsWith("2026-12-05") && r.note === "Para la vitrina nueva" && r.status === "pending",
  "Cambia destino, quién pidió, prioridad, fecha y nota de una vez", { res, r });
let msg = await lastMsg(R1);
ok(msg.startsWith("✏️ Ana Admin cambió los datos del pedido:") && msg.includes("📥 va para P. LA VITRINA 514 → SEDE ZAMORA") && msg.includes("🙋 pidió MARIA ELENA → Juan")
  && msg.includes("⚡ prioridad normal → urgente") && msg.includes("📅 para cuándo sin fecha → 05/12/2026") && msg.includes("📝 nota: «Para la vitrina nueva»"), "Queda en el chat con lo de antes y lo de ahora", msg);
let items = await raw("select product_id, dest_qty_at_request, source_qty_at_request, qty_approved from erp_stock_request_items where request_id = $1", [R1]);
ok(items.find((i) => i.product_id === BOMB).dest_qty_at_request === 3 && items.find((i) => i.product_id === CAM).dest_qty_at_request === 0
  && items.find((i) => i.product_id === BOMB).source_qty_at_request === 1069 && items.find((i) => i.product_id === BOMB).qty_approved === 6,
  "Las existencias «al pedir» del destino son las del nuevo; lo de la bodega y lo que se envía no cambia", items);
const audit = (await raw("select detail from erp_audit_logs where action = 'stock_request.edited' and entity_id = $1 order by created_at desc limit 1", [R1]))[0]?.detail;
ok(audit && audit.before.dest_name === "P. LA VITRINA 514" && audit.after.dest_name === "SEDE ZAMORA" && audit.before.requested_by === MARIA && audit.after.requested_by === JUAN,
  "Queda en la auditoría con lo de antes y lo de después", audit);
const before = (await raw("select count(*)::int n from erp_stock_request_messages where request_id = $1", [R1]))[0].n;
res = await edit(ADMIN, R1, { dest: ZAM, by: JUAN, priority: "urgent", needed: "2026-12-05", note: "Para la vitrina nueva" });
ok(res.ok && res.changed === 0 && (await raw("select count(*)::int n from erp_stock_request_messages where request_id = $1", [R1]))[0].n === before,
  "Repetirlo igual no hace nada (ni mensaje)", res);
res = await edit(OWNER, R1, { dest: ZAM, by: JUAN, priority: "normal", needed: null, note: "" });
r = await req(R1);
ok(res.changed === 3 && r.priority === "normal" && r.needed_by === null && r.note === null && (await lastMsg(R1)).includes("📝 quitó la nota"), "Quitar fecha y nota", { res, msg: await lastMsg(R1) });

console.log("Validaciones");
ok(/mismo lugar/.test(await err(ADMIN, "select public.erp_sr_edit($1, $2, $2, null, 'normal', null, null)", [R1, BOD]) ?? ""), "No puede salir y llegar al mismo lugar");
ok(/activo de esta tienda/.test(await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, null, 'normal', null, null)", [R1, BOD, OLD]) ?? ""), "No a un punto cerrado");
ok(/activo de esta tienda/.test(await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, null, 'normal', null, null)", [R1, FOREIGN, ZAM]) ?? ""), "Ni a un lugar de otra tienda");
ok(/no es del equipo/.test(await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, $4, 'normal', null, null)", [R1, BOD, ZAM, EX]) ?? ""), "Quien pidió no puede ser alguien inactivo");
ok(/no es del equipo/.test(await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, $4, 'normal', null, null)", [R1, BOD, ZAM, OTHER]) ?? ""), "Ni alguien de otra tienda");
ok(/Prioridad/.test(await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, null, 'ya', null, null)", [R1, BOD, ZAM]) ?? ""), "Prioridad válida");
ok(/muy larga/.test(await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, null, 'normal', null, $4)", [R1, BOD, ZAM, "x".repeat(501)]) ?? ""), "Nota de máximo 500");
res = await edit(ADMIN, R1, { dest: ZAM, by: OWNER });
ok(res.ok && (await req(R1)).requested_by_name === "Dueño", "Puede quedar como que lo pidió el dueño", res);

console.log("Cambiar de dónde sale");
const R2 = await newReq("preparing", { handled_by: SARA, handled_by_name: "Sara" });
const [i1, i2] = (await raw("select id from erp_stock_request_items where request_id = $1 order by qty_requested", [R2])).map((x) => x.id);
await raw("insert into erp_sr_item_checks (item_id, request_id, side, checked_by_name) values ($1, $3, 'pack', 'Sara'), ($2, $3, 'pack', 'Sara')", [i1, i2, R2]);
const [{ id: BOX1 }] = await raw("insert into erp_sr_box (request_id, store_id, number) values ($1, $2, 1) returning id", [R2, A]);
await raw("insert into erp_sr_box_items (box_id, item_id, request_id, qty) values ($1, $2, $3, 4)", [BOX1, i1, R2]);
await raw("insert into erp_sr_box (request_id, store_id, number) values ($1, $2, 2)", [R2, A]);
let e = await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, null, 'normal', null, null, true)", [R2, BOD2, VIT]);
ok(/No se puede cambiar de dónde sale: 4 und\. ya están en 1 caja/.test(e ?? ""), "Con unidades en cajas no se cambia de dónde sale (y dice cómo)", e);
ok((await req(R2)).to_point_id === BOD && (await raw("select count(*)::int n from erp_sr_item_checks where request_id = $1", [R2]))[0].n === 2, "…y no tocó nada");
res = await edit(ADMIN, R2, { dest: ZAM });
ok(res.ok && (await req(R2)).from_point_id === ZAM && (await req(R2)).status === "preparing" && (await req(R2)).handled_by_name === "Sara", "Para dónde va sí se puede cambiar aunque ya estén empacando", res);
await raw("delete from erp_sr_box_items where box_id = $1", [BOX1]);
const optB = (await as(OWNER, "select public.erp_sr_edit_options($1) o", [R2]))[0].o;
ok(optB.pack_checks === 2 && optB.empty_boxes === 2 && optB.source_blockers.length === 0, "Opciones: 2 chuleados y 2 cajas vacías, sin bloqueos", optB);
res = await edit(OWNER, R2, { source: BOD2, dest: ZAM });
ok(res.ok === false && res.code === "CONFIRM_PACK" && res.checks === 2 && (await req(R2)).to_point_id === BOD, "Si ya chulearon, primero pide confirmación (y no cambia nada)", res);
res = await edit(OWNER, R2, { source: BOD2, dest: ZAM, reset: true });
r = await req(R2);
ok(res.ok && r.to_point_id === BOD2 && r.status === "pending" && r.handled_by === null && r.handled_by_name === null, "Confirmado: sale de Bodega 2, vuelve a «Enviado» sin quien lo atienda", { res, r });
ok((await raw("select count(*)::int n from erp_sr_item_checks where request_id = $1", [R2]))[0].n === 0 && (await raw("select count(*)::int n from erp_sr_box where request_id = $1", [R2]))[0].n === 0,
  "Se borró el chuleo de empaque y las cajas vacías");
items = await raw("select product_id, source_qty_at_request, qty_approved, qty_requested from erp_stock_request_items where request_id = $1", [R2]);
ok(items.find((i) => i.product_id === CAM).source_qty_at_request === 7 && items.find((i) => i.product_id === BOMB).source_qty_at_request === 0
  && items.find((i) => i.product_id === BOMB).qty_approved === 6 && items.length === 2, "Existencias «al pedir» de Bodega 2; productos y cantidades a enviar quedan", items);
msg = await lastMsg(R2);
ok(msg.includes("📤 sale de Bodega principal → Bodega 2") && msg.includes("Vuelve a «Enviado» para que lo tome Bodega 2") && msg.includes("se borró el chuleo de empaque de 2 productos")
  && msg.includes("se quitaron 2 cajas vacías"), "El chat explica qué pasó", msg);

const R3 = await newReq("pending");
await raw("insert into erp_stock_request_signatures (request_id, store_id, step, signer_name) values ($1, $2, 'packed', 'Sara')", [R3, A]);
e = await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, null, 'normal', null, null, true)", [R3, BOD2, VIT]);
ok(/Ya firmaron «Preparó»: para que salga de otro lugar, cancela este pedido/.test(e ?? ""), "Si ya firmaron, no se cambia de dónde sale", e);
const [{ id: LOTE }] = await raw("insert into erp_sr_batches (store_id, number, source_point_id) values ($1, 3, $2) returning id", [A, BOD]);
const R4 = await newReq("pending", { batch_id: LOTE });
e = await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, null, 'normal', null, null, true)", [R4, BOD2, VIT]);
ok(/Está en el lote #3/.test(e ?? ""), "Si está en un lote, primero se saca del lote", e);
res = await edit(ADMIN, R4, { dest: ZAM, priority: "urgent" });
ok(res.ok && (await req(R4)).from_point_id === ZAM, "En un lote sí se puede cambiar para dónde va", res);

console.log("En camino y cerrados");
const R5 = await newReq("dispatched", { transfer_id: U(99) });
e = await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, null, 'normal', null, null)", [R5, BOD2, VIT]);
ok(/Ya va en camino/.test(e ?? ""), "En camino no se cambian los lugares", e);
res = await edit(ADMIN, R5, { by: JUAN, note: "Lo recibe Juan" });
ok(res.ok && (await req(R5)).requested_by === JUAN && (await req(R5)).to_point_id === BOD, "En camino sí se cambia quién lo pidió y la nota", res);
const optD = (await as(ADMIN, "select public.erp_sr_edit_options($1) o", [R5]))[0].o;
ok(optD.can === true && /Ya va en camino/.test(optD.points_locked ?? ""), "Opciones: dice por qué no se cambian los lugares", optD.points_locked);
const R6 = await newReq("received");
ok(/está cerrado/.test(await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, $4, 'normal', null, null)", [R6, BOD, VIT, JUAN]) ?? ""), "Recibido: no se cambia nada");
ok((await as(ADMIN, "select public.erp_sr_edit_options($1) o", [R6]))[0].o.can === false, "Opciones de un recibido: no");
const R7 = await newReq("dispatched", { origin: "transfer" });
ok(/Ya va en camino/.test(await err(ADMIN, "select public.erp_sr_edit($1, $2, $3, null, 'normal', null, null)", [R7, BOD, ZAM]) ?? ""), "Pedido de un traslado de Inventario: lugares fijos");

console.log("Avisos");
const R8 = await newReq("pending");
await raw("insert into erp_sr_notify (request_id, user_id) values ($1, $2)", [R8, SARA]);
await edit(ADMIN, R8, { by: JUAN });
ok((await raw("select user_id from erp_sr_notify where request_id = $1 order by user_id", [R8])).map((x) => x.user_id).join() === [SARA, JUAN].sort().join(), "Con lista propia de avisos, quien pidió ahora entra a ella");
await edit(ADMIN, R1, { dest: ZAM, by: MARIA });
ok((await raw("select count(*)::int n from erp_sr_notify where request_id = $1", [R1]))[0].n === 0, "Sin lista propia no se crea una (siguen los avisos automáticos)");

console.log("Si en la base el estado y la prioridad son de un tipo propio (enum)");
await db.exec(`create type sr_status_t as enum ('pending', 'preparing', 'dispatched', 'received', 'rejected', 'cancelled');
  create type sr_priority_t as enum ('normal', 'urgent');
  alter table erp_stock_requests alter column status drop default, alter column status type sr_status_t using status::sr_status_t;
  alter table erp_stock_requests alter column priority drop default, alter column priority type sr_priority_t using priority::sr_priority_t;
  discard plans;`);
const R9 = await newReq("preparing", { handled_by_name: "Sara" });
res = await edit(ADMIN, R9, { source: BOD2, priority: "urgent" });
r = await req(R9);
ok(res.ok && r.status === "pending" && r.priority === "urgent" && r.to_point_id === BOD2, "También funciona", { res, r });

console.log(`\n${pass} bien, ${fail} mal`);
process.exit(fail ? 1 : 0);
