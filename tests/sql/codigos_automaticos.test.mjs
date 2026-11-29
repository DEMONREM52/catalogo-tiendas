// Pruebas de 20261355: códigos automáticos (PREFIJO + N.º interno) por tienda, categoría o producto,
// los códigos viejos se siguen encontrando y la búsqueda exacta por código (1598 nunca trae 15980).
import { makeDb } from "./setup.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIG = path.join(here, "migraciones");
// Funciones de producción que usa la migración (copiadas de prod_rendimiento_5.sql y 20261031).
const extra = `
create unique index if not exists products_store_sku_uq on public.products (store_id, sku) where sku is not null and btrim(sku) <> '';
create unique index if not exists products_store_barcode_uq on public.products (store_id, barcode) where barcode is not null;
alter table public.products add column if not exists product_no integer;
alter table public.products add column if not exists category_id uuid;
alter table public.store_users add column if not exists display_name text;
create or replace function public.erp__norm_text(p text) returns text language sql immutable as $fn$
  select translate(lower(coalesce(p, '')), 'áéíóúüñàèìòù', 'aeiouunaeiou'); $fn$;
create or replace function public.product__code_key(p text) returns text language sql immutable as $fn$
  select regexp_replace(regexp_replace(public.erp__norm_text(btrim(coalesce(p, ''))), '^#+', ''), '\\s+', '', 'g'); $fn$;
create or replace function public.erp_can_any(p_store uuid, p_perms text[]) returns boolean language sql stable security definer set search_path = public as $fn$
  select auth.uid() is not null and (
    exists (select 1 from public.stores s where s.id = p_store and s.owner_id = auth.uid())
    or exists (select 1 from public.store_users su where su.store_id = p_store and su.user_id = auth.uid() and su.active
               and (su.role = 'store_admin' or su.permissions && p_perms))); $fn$;
create or replace function public.erp_can(p_store uuid, p_perm text) returns boolean language sql stable security definer set search_path = public as $fn$
  select public.erp_can_any(p_store, array[p_perm]) $fn$;
create or replace function public.product__can_index(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $fn$
  select public.erp_can_any(p_store, array['products', 'products_view', 'inventory', 'purchases', 'pos', 'stock_requests', 'stock_requests_manage', 'transfers']::text[]); $fn$;
create table if not exists public.erp_audit_logs (id bigserial primary key, store_id uuid, user_id uuid, action text, entity text, entity_id uuid, detail jsonb);
create or replace function public.erp_audit(p_store uuid, p_action text, p_entity text, p_entity_id uuid, p_detail jsonb)
returns void language sql security definer set search_path = public as $fn$
  insert into public.erp_audit_logs (store_id, user_id, action, entity, entity_id, detail) values (p_store, auth.uid(), p_action, p_entity, p_entity_id, p_detail); $fn$;
create or replace function public.erp__actor_label(p_store uuid) returns text language sql stable as $fn$ select 'Dueño' $fn$;
create table if not exists public.erp_supplier_item_map (store_id uuid, supplier_id uuid, product_id uuid, supplier_code text, updated_at timestamptz default now());
-- products__code_guard de producción (20261031).
create or replace function public.products__free_code(p_store uuid, p_no integer, p_id uuid) returns text language plpgsql stable security definer set search_path = public as $fn$
declare v_code text;
begin
  if p_no is null then return null; end if;
  foreach v_code in array array[p_no::text, 'P' || p_no, 'P' || p_no || '-' || left(p_id::text, 4)] loop
    if not exists (select 1 from public.products o where o.store_id = p_store and o.id <> p_id and lower(btrim(o.sku)) = lower(v_code)) then return v_code; end if;
  end loop;
  return null;
end $fn$;
create or replace function public.products__code_guard() returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if tg_op = 'INSERT' then
    select coalesce(max(p.product_no), 0) + 1 into new.product_no from public.products p where p.store_id = new.store_id;
  else
    new.product_no := coalesce(old.product_no, new.product_no);
  end if;
  new.sku := nullif(btrim(coalesce(new.sku, '')), '');
  if new.sku is null then new.sku := public.products__free_code(new.store_id, new.product_no, new.id); end if;
  return new;
end $fn$;
drop trigger if exists products_code_guard on public.products;
create trigger products_code_guard before insert or update on public.products for each row execute function public.products__code_guard();
`;
const combined = path.join(os.tmpdir(), `remhub_codes_${process.pid}.sql`);
fs.writeFileSync(combined, extra);
process.on("unhandledRejection", (e) => { console.error("FALLA:", e?.message, e?.where ?? ""); process.exit(2); });
const { db } = await makeDb(combined, { twice: false });
fs.unlinkSync(combined);
const sql = fs.readFileSync(path.join(MIG, "20261355_codigos_automaticos.sql"), "utf8");
await db.exec(sql);
await db.exec(sql);

let pass = 0, fail = 0;
const ok = (c, l, x) => { if (c) { pass++; console.log("  ✔ " + l); } else { fail++; console.log("  ✘ " + l + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 500) : "")); } };
const raw = async (s, p) => (await db.query(s, p)).rows;
async function as(uid, s, p) {
  await db.query("select set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec("set role authenticated");
  try { return (await db.query(s, p)).rows; } finally { await db.exec("reset role"); await db.query("select set_config('test.uid', '', false)"); }
}
const err = async (u, s, p) => { try { await as(u, s, p); return null; } catch (e) { return e.message; } };
const U = (n) => `c0de0000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), ADMIN = U(2), SELLER = U(3), OTHER = U(4);
const [{ id: S }] = await raw("insert into stores (slug, name, owner_id) values ('cod', 'LA VITRINA', $1) returning id", [OWNER]);
const [{ id: S2 }] = await raw("insert into stores (slug, name, owner_id) values ('cod2', 'OTRA', $1) returning id", [OTHER]);
await raw("insert into store_users (store_id, user_id, role, active, permissions) values ($1, $2, 'store_admin', true, '{products}'), ($1, $3, 'seller', true, '{pos,products}')", [S, ADMIN, SELLER]);
const [{ id: JOY }] = await raw("insert into product_categories (store_id, name) values ($1, 'JOYERIA') returning id", [S]);
const [{ id: HOGAR }] = await raw("insert into product_categories (store_id, name) values ($1, 'HOGAR') returning id", [S]);
const prod = async (store, name, sku, barcode = null, cat = null) =>
  (await raw("insert into products (store_id, name, sku, barcode, category_id) values ($1, $2, $3, $4, $5) returning id, product_no, sku", [store, name, sku, barcode, cat]))[0];
const get = async (id) => (await raw("select sku, barcode, legacy_codes, product_no, code_prefix from products where id = $1", [id]))[0];

// Productos como hoy: uno sin código (toma su número), referencias a mano, uno con código de barras.
const P1 = await prod(S, "OLLA EXPRESS", null, null, HOGAR);          // sku = 1
const P2 = await prod(S, "MALUMETA RYL002", "W 0806 RYL018", null, HOGAR); // a mano, sin barras
const P3 = await prod(S, "ANILLO PLATA", "88130", "7701234567897", JOY);    // a mano y con barras
const P4 = await prod(S, "TAZA", "P4", null, null);                    // código «P»
const P5 = await prod(S2, "DE OTRA TIENDA", "88130", null, null);
for (let i = 0; i < 6; i++) await prod(S, `RELLENO ${i}`, null); // llega al N.º 10
const P11 = await prod(S, "ESTE ES EL 11", null);
ok(P1.sku === "1" && P11.product_no === 11, "Antes de activar: todo como hoy (sin código toma su número)", [P1, P11]);

const setup = (uid, enabled, prefix, cats, apply, key = null) =>
  as(uid, "select public.erp_product_codes_setup($1, $2, $3, $4::jsonb, $5, $6) r", [S, enabled, prefix, JSON.stringify(cats), apply, key]).then((r) => r[0].r);

// ---------------------------------------------------------------- permisos y validación
ok((await setup(SELLER, true, "RV", [], false)).code === "FORBIDDEN", "Un vendedor con permiso de productos no cambia los códigos");
ok((await setup(OTHER, true, "RV", [], false)).code === "FORBIDDEN", "Otra tienda no puede");
ok(/solo letras/.test((await setup(OWNER, true, "R1", [], false)).message), "Prefijo con números: no (RV + 1359 se confundiría)");
ok(/solo letras/.test((await setup(OWNER, true, "RV", [{ id: JOY, prefix: "JOY-" }], false)).message), "Prefijo de categoría con signos: no");
ok(/no es de esta tienda/.test((await setup(OWNER, true, "RV", [{ id: "00000000-0000-0000-0000-000000000000", prefix: "X" }], false)).message), "Categoría ajena: no");

// ---------------------------------------------------------------- vista previa (no cambia nada)
const pre = await setup(ADMIN, true, "rv", [{ id: JOY, prefix: "joy" }], false);
ok(pre.ok && pre.total === 11 && pre.change === 11 && pre.to_barcode === 2 && pre.to_legacy === 1, "Vista previa: 11 cambian; 2 códigos a mano pasan a barras y 1 a anteriores", pre);
const s3 = pre.samples.find((s) => s.name === "ANILLO PLATA");
ok(s3 && s3.after === "JOY3" && s3.kept === "legacy", "El anillo (JOYERIA) queda JOY3; su 88130 va a anteriores (ya tiene barras)", s3);
ok((await get(P2.id)).sku === "W 0806 RYL018", "La vista previa no guardó nada");

// ---------------------------------------------------------------- activar
ok(/llave/.test((await setup(OWNER, true, "RV", [{ id: JOY, prefix: "JOY" }], true, "")).message), "Guardar pide llave");
const done = await setup(OWNER, true, "RV", [{ id: JOY, prefix: "JOY" }], true, "k1");
ok(done.ok && done.applied && done.change === 11, "Activado", done);
const again = await setup(OWNER, true, "RV", [{ id: JOY, prefix: "JOY" }], true, "k1");
ok(again.repeated === true, "Tocar dos veces no lo repite");
const g1 = await get(P1.id), g2 = await get(P2.id), g3 = await get(P3.id), g4 = await get(P4.id), g11 = await get(P11.id);
ok(g1.sku === "RV1" && g1.barcode === null && g1.legacy_codes === null, "Sin código a mano: RV1 (el número solo no se guarda aparte)", g1);
ok(g2.sku === "RV2" && g2.barcode === "W 0806 RYL018", "Código a mano sin barras: pasa a código de barras", g2);
ok(g3.sku === "JOY3" && g3.barcode === "7701234567897" && JSON.stringify(g3.legacy_codes) === '["88130"]', "Con barras: el código a mano queda como anterior", g3);
ok(g4.sku === "RV4" && g4.barcode === "P4", "El código P4 también se conserva", g4);
ok(g11.sku === "RV11", "RV11");
ok((await get(P5.id)).sku === "88130", "La otra tienda no cambia");
ok((await raw("select count(*)::int n from erp_audit_logs where action = 'producto.codigos_automaticos'"))[0].n === 1, "Queda en la auditoría");

// ---------------------------------------------------------------- nadie lo edita; lo escrito va a barras
await raw("update products set sku = 'MI-CODIGO' where id = $1", [P1.id]);
const e1 = await get(P1.id);
ok(e1.sku === "RV1" && e1.barcode === "MI-CODIGO", "Editar el código no lo cambia: lo escrito pasa a código de barras", e1);
const N = await prod(S, "NUEVO CON CODIGO", "ZX-9");
const gn = await get(N.id);
ok(gn.sku === `RV${gn.product_no}` && gn.barcode === "ZX-9", "Producto nuevo: código automático; lo que escribió va a barras", gn);
const N2 = await prod(S, "NUEVO JOYA", null, null, JOY);
ok((await get(N2.id)).sku === `JOY${N2.product_no}`, "Producto nuevo en JOYERIA: prefijo de la categoría");
await raw("update products set product_no = 999 where id = $1", [P1.id]);
ok((await get(P1.id)).product_no === 1, "El N.º interno no se puede cambiar");

// ---------------------------------------------------------------- prefijo propio y cambios de prefijo
await raw("update products set code_prefix = 'ESP' where id = $1", [P11.id]);
const c11 = await get(P11.id);
ok(c11.sku === "ESP11" && JSON.stringify(c11.legacy_codes) === '["RV11"]', "Prefijo propio del producto manda; RV11 queda como anterior", c11);
ok(/products_code_prefix_letters/.test(await err(OWNER, "update products set code_prefix = 'es1' where id = $1", [P11.id]) ?? (await raw("select 1").then(() => "")) ), "Prefijo propio con números: no");
await raw("update product_categories set code_prefix = 'JY' where id = $1", [JOY]);
const c3 = await get(P3.id);
ok(c3.sku === "JY3" && c3.legacy_codes.includes("JOY3") && c3.legacy_codes.includes("88130"), "Cambia el prefijo de la categoría: sus productos rehacen el código y guardan el viejo", c3);
await raw("update products set category_id = $2 where id = $1", [P3.id, HOGAR]);
ok((await get(P3.id)).sku === "RV3", "Cambia de categoría: toma el prefijo de la tienda");

// ---------------------------------------------------------------- búsqueda exacta
for (let i = 0; i < 1; i++) await prod(S, "RELLENO 13", null);
const look = async (code, uid = SELLER) => (await as(uid, "select public.erp_product_code_lookup($1, $2) r", [S, code]))[0].r;
const ids = (r) => (r.items ?? []).map((x) => x.name).sort();
ok(JSON.stringify(ids(await look("RV1"))) === '["OLLA EXPRESS"]', "RV1 trae solo la olla (no RV10, RV11, RV13…)", await look("RV1"));
ok(JSON.stringify(ids(await look("rv 1"))) === '["OLLA EXPRESS"]', "Sin importar mayúsculas ni espacios");
ok(JSON.stringify(ids(await look("1"))) === '["OLLA EXPRESS"]', "El número solo: también exacto (1 no trae 10, 11, 13)", await look("1"));
ok(JSON.stringify(ids(await look("W 0806 RYL018"))) === '["MALUMETA RYL002"]', "El código viejo (ahora en barras) se encuentra");
ok(JSON.stringify(ids(await look("88130"))) === '["ANILLO PLATA"]', "El código viejo guardado como anterior se encuentra (y no el de la otra tienda)");
ok(JSON.stringify(ids(await look("JOY3"))) === '["ANILLO PLATA"]', "La etiqueta impresa con el prefijo viejo se sigue encontrando");
ok(JSON.stringify(ids(await look("#7701234567897"))) === '["ANILLO PLATA"]', "Código de barras (el # al inicio no cuenta)");
await raw("insert into erp_supplier_item_map (store_id, product_id, supplier_code) values ($1, $2, 'PROV-55')", [S, P1.id]);
ok((await look("prov-55")).items[0]?.how === "supplier", "Código de proveedor");
ok((await look("RYL")).items.length === 0, "Un pedazo no trae nada: es exacto");
ok((await look("RV1", OTHER)).code === "FORBIDDEN", "Otra tienda no busca aquí");

// ---------------------------------------------------------------- apagar
const off = await setup(OWNER, false, null, [], true, "k2");
ok(off.ok && off.applied, "Se puede apagar");
await raw("update products set sku = 'A-MANO' where id = $1", [P1.id]);
ok((await get(P1.id)).sku === "A-MANO", "Apagado: el código vuelve a ser editable (como antes)");
ok(JSON.stringify(ids(await look("JOY3"))) === '["ANILLO PLATA"]', "Apagado: los códigos anteriores se siguen encontrando");

// ---------------------------------------------------------------- 20261356: permisos por columna
// Producción: products se lee y edita por columna (20261107/20261114). Sin 20261356 el POS fallaba con
// «permission denied for table products» al pedir legacy_codes.
await db.exec("revoke select, update on public.products from authenticated");
await db.exec("grant select (id, name, sku, barcode, product_no, store_id, active) on public.products to authenticated");
await db.exec("grant update (name, sku, barcode) on public.products to authenticated");
const before = await err(SELLER, "select id, legacy_codes from products where store_id = $1", [S]);
ok(/permission denied/i.test(before ?? ""), "Sin 20261356: pedir legacy_codes falla (lo que pasó en el POS)", before);
const fix = fs.readFileSync(path.join(MIG, "20261356_codigos_automaticos_permisos_columnas.sql"), "utf8");
await db.exec(fix);
await db.exec(fix);
ok((await err(SELLER, "select id, code_prefix, legacy_codes from products where store_id = $1", [S])) === null, "Con 20261356: se leen code_prefix y legacy_codes");
const can = async (col, priv) => (await raw("select has_column_privilege('authenticated', 'public.products', $1, $2) v", [col, priv]))[0].v;
ok(await can("code_prefix", "UPDATE"), "El prefijo propio se puede editar");
ok(!(await can("legacy_codes", "UPDATE")), "Los códigos anteriores no se editan desde la app");
ok(!(await can("cost_price", "SELECT")), "El costo sigue escondido");

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
