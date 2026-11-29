// Pruebas de 20261357: QR inteligente por punto. El cliente ve el producto con el precio y las existencias
// del punto (o agotado/inactivo con parecidos), se cuentan los escaneos sin datos del cliente y cada tienda
// solo ve sus llaves y sus conteos.
import { makeDb } from "./setup.mjs";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIG = path.join(here, "migraciones");
// Lo de producción que usa la migración (copiado de 20261031, 20261106, 20261345 y 20261355).
const extra = `
alter table public.products add column if not exists product_no integer;
alter table public.products add column if not exists category_id uuid;
alter table public.products add column if not exists legacy_codes text[];
alter table public.stores add column if not exists catalog_retail boolean default true;
alter table public.store_catalogs add column if not exists slug text;
alter table public.store_catalogs add column if not exists active boolean default true;
alter table public.store_catalogs add column if not exists access_key text;
alter table public.store_catalogs add column if not exists whatsapp text;
alter table public.store_catalogs add column if not exists sort_order integer default 0;
alter table public.store_catalogs add column if not exists price_level integer default 3;
create or replace function public.erp__norm_text(p text) returns text language sql immutable as $fn$
  select translate(lower(coalesce(p, '')), 'áéíóúüñàèìòù', 'aeiouunaeiou'); $fn$;
create or replace function public.product__code_key(p text) returns text language sql immutable as $fn$
  select regexp_replace(regexp_replace(public.erp__norm_text(btrim(coalesce(p, ''))), '^#+', ''), '\\s+', '', 'g'); $fn$;
create or replace function public.erp_can_any(p_store uuid, p_perms text[]) returns boolean language sql stable security definer set search_path = public as $fn$
  select auth.uid() is not null and (
    exists (select 1 from public.stores s where s.id = p_store and s.owner_id = auth.uid())
    or exists (select 1 from public.store_users su where su.store_id = p_store and su.user_id = auth.uid() and su.active
               and (su.role = 'store_admin' or su.permissions && p_perms))); $fn$;
create or replace function public.product__can_index(p_store uuid) returns boolean language sql stable security definer set search_path to 'public' as $fn$
  select public.erp_can_any(p_store, array['products', 'products_view', 'inventory', 'purchases', 'pos', 'stock_requests', 'stock_requests_manage', 'transfers']::text[]); $fn$;
create table if not exists public.erp_price_rules (id uuid primary key default gen_random_uuid(), store_id uuid, point_id uuid, product_id uuid,
  kind text, value numeric, status text default 'active', valid_from timestamptz default now() - interval '1 day', valid_to timestamptz);
-- catalog__items simplificado: precio del punto = regla fija del producto o el precio 3; existencias del punto.
create or replace function public.catalog__items(p_catalog uuid, p_ids uuid[] default null)
returns table(product_id uuid, category_key uuid, price numeric, base_price numeric, stock integer, featured boolean, sort_order integer, category_hidden boolean)
language sql stable security definer set search_path = public as $fn$
  select p.id, p.category_id,
    coalesce((select r.value from public.erp_price_rules r where r.point_id = c.point_id and r.product_id = p.id and r.status = 'active' limit 1), p.price_3),
    p.price_3,
    case when c.point_id is not null then greatest(coalesce(sl.qty, 0), 0) else p.stock end, false, 0, false
  from public.store_catalogs c join public.products p on p.store_id = c.store_id and p.active
  left join public.erp_stock_levels sl on sl.warehouse_id = c.point_id and sl.product_id = p.id
  where c.id = p_catalog and (p_ids is null or p.id = any (p_ids)); $fn$;
`;
const combined = path.join(os.tmpdir(), `remhub_qr_${process.pid}.sql`);
fs.writeFileSync(combined, extra);
process.on("unhandledRejection", (e) => { console.error("FALLA:", e?.message, e?.where ?? ""); process.exit(2); });
const { db } = await makeDb(combined, { twice: false });
fs.unlinkSync(combined);
const sql = fs.readFileSync(path.join(MIG, "20261357_qr_inteligente.sql"), "utf8");
await db.exec(sql);
await db.exec(sql);

let pass = 0, fail = 0;
const ok = (c, l, x) => { if (c) { pass++; console.log("  ✔ " + l); } else { fail++; console.log("  ✘ " + l + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 600) : "")); } };
const raw = async (s, p) => (await db.query(s, p)).rows;
async function as(uid, s, p, role = "authenticated") {
  await db.query("select set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec(`set role ${role}`);
  try { return (await db.query(s, p)).rows; } finally { await db.exec("reset role"); await db.query("select set_config('test.uid', '', false)"); }
}
const err = async (u, s, p, role) => { try { await as(u, s, p, role); return null; } catch (e) { return e.message; } };
const U = (n) => `9c000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), SELLER = U(2), OTHER = U(3), NOBODY = U(4);
const [{ id: S }] = await raw("insert into stores (slug, name, owner_id, whatsapp) values ('lavitrina', 'LA VITRINA', $1, '573000000000') returning id", [OWNER]);
const [{ id: S2 }] = await raw("insert into stores (slug, name, owner_id) values ('otra', 'OTRA', $1) returning id", [OTHER]);
await raw("insert into store_users (store_id, user_id, role, active, permissions) values ($1, $2, 'seller', true, '{pos}')", [S, SELLER]);
const wh = async (store, code, name) => (await raw("insert into erp_warehouses (store_id, code, name) values ($1, $2, $3) returning id", [store, code, name]))[0].id;
const ZAM = await wh(S, "Z", "ZAMORA"), CIS = await wh(S, "C", "CISNEROS"), VIT = await wh(S, "V", "LA VITRINA");
const W2 = await wh(S2, "X", "DE OTRA");
const [{ id: CAT }] = await raw("insert into product_categories (store_id, name) values ($1, 'HOGAR') returning id", [S]);
let n = 0;
const prod = async (name, sku, { price = 15000, cat = CAT, active = true, legacy = null, store = S } = {}) =>
  (await raw("insert into products (store_id, name, sku, product_no, category_id, price_3, price_retail, active, legacy_codes, stock) values ($1, $2, $3, $4, $5, $6, $6, $7, $8, 10) returning id",
    [store, name, sku, ++n, cat, price, active, legacy]))[0].id;
const ZAP = await prod("ZAPATERO 4 NIVELES", "RV1359", { legacy: ["RHOG127"] });
const OLLA = await prod("OLLA", "RV1360");
const TAZA = await prod("TAZA", "RV1361");
const VIEJO = await prod("PRODUCTO INACTIVO", "RV1362", { active: false });
await prod("DE OTRA TIENDA", "RV1359", { store: S2, cat: null });
const stock = async (w, p, q) => raw("insert into erp_stock_levels (warehouse_id, product_id, store_id, qty) values ($1, $2, $3, $4) on conflict (warehouse_id, product_id) do update set qty = excluded.qty", [w, p, S, q]);
await stock(ZAM, ZAP, 5); await stock(ZAM, OLLA, 3); await stock(ZAM, TAZA, 0);
await stock(CIS, ZAP, 0); await stock(CIS, OLLA, 2);
// Precios por punto: Zamora 20.000 y Cisneros 50.000 (La Vitrina usa el general, 15.000).
await raw("insert into erp_price_rules (store_id, point_id, product_id, kind, value) values ($1, $2, $3, 'fixed', 20000), ($1, $4, $3, 'fixed', 50000)", [S, ZAM, ZAP, CIS]);
await raw("insert into store_catalogs (store_id, name, slug, point_id) values ($1, 'Zamora', 'zamora', $2), ($1, 'Cisneros', 'cisneros', $3)", [S, ZAM, CIS]);
await raw("insert into store_catalogs (store_id, name, slug, point_id, access_key, sort_order) values ($1, 'Zamora privado', 'zamora-vip', $2, 'secreto', -1)", [S, ZAM]);
await raw("update store_catalogs set whatsapp = '573111111111' where slug = 'zamora'");

const key = async (uid, point, store = S) => (await as(uid, "select public.erp_qr_key($1, $2) r", [store, point]))[0].r;
const resolve = async (k, code, count = true, role = "anon") => (await as(null, "select public.qr_public_resolve($1, $2, $3) r", [k, code, count], role))[0].r;

// ---------------------------------------------------------------- llaves
const kz = await key(SELLER, ZAM);
ok(kz.ok && /^[A-Z2-9]{5}$/.test(kz.key), "El vendedor con POS obtiene la llave de Zamora (5 letras/números)", kz);
ok((await key(OWNER, ZAM)).key === kz.key, "La llave de un punto es siempre la misma");
const kc = await key(OWNER, CIS), kv = await key(OWNER, VIT), kg = await key(OWNER, null);
ok(new Set([kz.key, kc.key, kv.key, kg.key]).size === 4, "Cada punto (y el precio general) tiene su llave");
ok(kz.has_rules && kz.catalog?.slug === "zamora" && !("id" in kz.catalog) && !("whatsapp" in kz.catalog), "Dice si el punto tiene precios propios y su catálogo público (no el privado)", kz);
ok(!kv.has_rules && kv.catalog === null, "La Vitrina sin reglas ni catálogo: se avisa (precio general)", kv);
ok((await key(NOBODY, ZAM)).code === "FORBIDDEN", "Alguien sin permisos no crea llaves");
ok((await key(OWNER, W2)).ok === false, "Un punto de otra tienda no sirve");
ok((await key(OTHER, ZAM)).code === "FORBIDDEN", "El dueño de otra tienda no saca llaves de esta");
const keys = (await as(SELLER, "select public.erp_qr_store_keys($1) r", [S]))[0].r;
ok(keys.length === 4 && keys.includes(kz.key), "El lector conoce las llaves de su tienda", keys);
ok((await as(OTHER, "select public.erp_qr_store_keys($1) r", [S]))[0].r.length === 0, "Otra tienda no ve estas llaves");
ok(await err(SELLER, "select * from erp_qr_keys") !== null, "La tabla de llaves no se lee directo");

// ---------------------------------------------------------------- lo que ve el cliente
let r = await resolve(kz.key, "RV1359");
ok(r.ok && r.status === "available" && r.product.price === 20000 && r.product.stock === 5, "Zamora: $20.000 y 5 disponibles", r);
ok(r.catalog === "zamora" && r.point === "ZAMORA" && r.whatsapp === "573111111111" && r.store.slug === "lavitrina", "Va al catálogo de Zamora con el WhatsApp de Zamora", r);
r = await resolve(kc.key, "RV1359");
ok(r.status === "out" && r.product.price === 50000 && r.product.stock == null, "Cisneros: $50.000 pero agotado ahí", r);
ok(r.whatsapp === "573000000000", "Sin WhatsApp propio del catálogo: el de la tienda");
ok(r.similar.length === 1 && r.similar[0].name === "OLLA", "Agotado: ofrece parecidos con existencias en Cisneros", r.similar);
r = await resolve(kv.key, "RV1359");
ok(r.status === "available" && r.product.price === 15000 && r.catalog === null, "La Vitrina (sin catálogo de punto): precio general en el catálogo clásico", r);
r = await resolve(kz.key, "rhog127");
ok(r.status === "available" && r.product.id === ZAP, "Un código anterior también sirve (etiquetas viejas)", r);
r = await resolve(kz.key, "RV1362");
ok(r.status === "inactive" && r.product.price == null && r.similar.map((x) => x.name).sort().join() === "OLLA,ZAPATERO 4 NIVELES", "Inactivo: lo dice y muestra parecidos del punto (no los agotados)", r);
r = await resolve(kz.key, "NOEXISTE");
ok(r.ok && r.status === "missing" && r.product === null, "Código que no existe: «no encontrado», sin errores", r);
r = await resolve(kz.key, "RV1361");
ok(r.status === "out", "Existencia 0 en el punto = agotado");
ok((await resolve("ZZZZZ", "RV1359")).status === "invalid" && (await resolve("ab", "RV1359")).status === "invalid", "Llave inventada o mal escrita: inválida");
ok((await resolve(kz.key, "")).status === "invalid", "Sin código: inválido");
r = await resolve(kz.key, "RV1359", true, "authenticated");
ok(r.status === "available", "También con sesión");
ok(!JSON.stringify(await resolve(kz.key, "RV1359", false)).includes("cost"), "No expone costos");

// ---------------------------------------------------------------- conteo
const scans = async () => raw("select key, product_id, scans, point_id from erp_qr_scans order by scans desc");
let rows = await scans();
const zap = rows.find((x) => x.key === kz.key && x.product_id === ZAP);
ok(zap?.scans === 3 && zap.point_id === ZAM, "Cuenta los escaneos por producto y punto (3 en Zamora)", rows);
ok(!rows.some((x) => x.product_id === null), "Un código que no existe no se cuenta");
const before = (await scans()).reduce((a, x) => a + x.scans, 0);
await resolve(kz.key, "RV1359", false);
ok((await scans()).reduce((a, x) => a + x.scans, 0) === before, "Vista previa de enlace (robots): no cuenta");
const cols = (await raw("select column_name from information_schema.columns where table_name = 'erp_qr_scans'")).map((x) => x.column_name);
ok(!cols.some((c) => /ip|phone|agent|user|session/i.test(c)), "La tabla de conteos no guarda datos del cliente", cols);

// ---------------------------------------------------------------- informe
const rep = (await as(OWNER, "select public.erp_qr_scan_report($1, 30) r", [S]))[0].r;
ok(rep.ok && Number(rep.total) === before && rep.rows[0].name === "ZAPATERO 4 NIVELES", "El informe suma los escaneos y ordena por más escaneados", rep);
ok(rep.points.some((p) => p.point === "ZAMORA") && rep.points.some((p) => p.point === "CISNEROS"), "El informe separa por punto", rep.points);
ok((await as(SELLER, "select public.erp_qr_scan_report($1, 30) r", [S]))[0].r.code === "FORBIDDEN", "Solo POS no ve el informe");
ok((await as(OTHER, "select public.erp_qr_scan_report($1, 30) r", [S]))[0].r.code === "FORBIDDEN", "Otra tienda no ve el informe");
ok(await err(null, "select public.erp_qr_key($1, $2)", [S, ZAM], "anon") !== null, "Sin sesión no se crean llaves");
ok(await err(null, "select public.erp_qr_scan_report($1, 30)", [S], "anon") !== null, "Sin sesión no se ve el informe");

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
