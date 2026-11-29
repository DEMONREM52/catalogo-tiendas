-- =====================================================================
-- 20261355 · Códigos automáticos de producto (PREFIJO + N.º interno) y búsqueda exacta por código
--
-- Decisión del usuario (29/11/2026):
--   · El código de cada producto lo arma el sistema: PREFIJO + su N.º interno (product_no, fijo desde
--     20261031). Ej.: RV1359. Nadie lo edita. Quien quiera otro código lo pone en «Código de barras».
--   · El prefijo puede ser de la tienda, de la categoría principal o propio del producto (el más
--     específico manda). Sin prefijo, el código es el número solo (1359). Solo letras, de 1 a 5 (así
--     RV + 1359 nunca se confunde con R + V1359).
--   · Se activa TIENDA POR TIENDA, con vista previa. Al activar, los códigos escritos a mano pasan al
--     código de barras; si el producto ya tiene uno (u otro producto ya usa ese), quedan como «códigos
--     anteriores». Los dos se siguen encontrando exacto (las etiquetas impresas siguen sirviendo).
--   · Si después cambia el prefijo (o el producto cambia de categoría), el código viejo también queda
--     como anterior.
--   · erp_product_code_lookup: búsqueda EXACTA por código para la casilla «Código» de los buscadores
--     (código, número solo, código de barras, códigos anteriores y de proveedor). 1598 nunca trae 15980.
--
-- Tiendas que no lo activan: todo sigue como hoy. No borra datos. No cambia permisos. Idempotente.
-- Requiere 20261031 (product_no, products__code_guard) y 20261345 (product__can_index).
-- =====================================================================

-- ------------------------------------------------------------------ 1. Columnas y configuración
alter table public.products add column if not exists code_prefix text;
alter table public.products add column if not exists legacy_codes text[];
alter table public.product_categories add column if not exists code_prefix text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.products'::regclass and conname = 'products_code_prefix_letters') then
    alter table public.products add constraint products_code_prefix_letters check (code_prefix is null or code_prefix ~ '^[A-Z]{1,5}$');
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.product_categories'::regclass and conname = 'product_categories_code_prefix_letters') then
    alter table public.product_categories add constraint product_categories_code_prefix_letters check (code_prefix is null or code_prefix ~ '^[A-Z]{1,5}$');
  end if;
end $$;

create table if not exists public.erp_product_code_settings (
  store_id uuid primary key references public.stores(id) on delete cascade,
  enabled boolean not null default false,
  prefix text check (prefix is null or prefix ~ '^[A-Z]{1,5}$'),
  enabled_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  updated_by_name text
);
alter table public.erp_product_code_settings enable row level security;
revoke all on public.erp_product_code_settings from public, anon, authenticated;
grant select on public.erp_product_code_settings to authenticated;
drop policy if exists erp_product_code_settings_read on public.erp_product_code_settings;
create policy erp_product_code_settings_read on public.erp_product_code_settings for select to authenticated
  using (public.product__can_index(store_id));

-- Cada activación o cambio queda con su llave (no se repite si se toca dos veces).
create table if not exists public.erp_product_code_runs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  op_key text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (store_id, op_key)
);
alter table public.erp_product_code_runs enable row level security;
revoke all on public.erp_product_code_runs from public, anon, authenticated;

-- ------------------------------------------------------------------ 2. El código automático
create or replace function public.product__auto_code(p_store uuid, p_prefix text, p_category uuid, p_no integer)
returns text language sql stable security definer set search_path = public as $$
  select case when p_no is null then null else coalesce(
    nullif(p_prefix, ''),
    (select nullif(c.code_prefix, '') from public.product_categories c where c.id = p_category and c.store_id = p_store),
    (select nullif(s.prefix, '') from public.erp_product_code_settings s where s.store_id = p_store),
    '') || p_no::text end;
$$;
revoke all on function public.product__auto_code(uuid, text, uuid, integer) from public, anon, authenticated;

-- Guarda un código viejo para que se siga encontrando: al código de barras si está libre (en la
-- activación) o en «códigos anteriores». El número solo no se guarda (ya se encuentra por el número).
create or replace function public.product__keep_code(p_row public.products, p_code text, p_to_barcode boolean)
returns public.products language plpgsql stable security definer set search_path = public as $$
declare v text := nullif(btrim(coalesce(p_code, '')), '');
begin
  if v is null or v = p_row.product_no::text or v is not distinct from p_row.sku then return p_row; end if;
  if lower(v) = lower(coalesce(p_row.barcode, '')) or lower(v) = any (select lower(x) from unnest(coalesce(p_row.legacy_codes, '{}'::text[])) x) then
    return p_row;
  end if;
  if p_to_barcode and nullif(btrim(coalesce(p_row.barcode, '')), '') is null
     and not exists (select 1 from public.products o where o.store_id = p_row.store_id and o.id <> p_row.id and lower(btrim(o.barcode)) = lower(v)) then
    p_row.barcode := v;
  else
    p_row.legacy_codes := array_append(coalesce(p_row.legacy_codes, '{}'::text[]), v);
  end if;
  return p_row;
end;
$$;
revoke all on function public.product__keep_code(public.products, text, boolean) from public, anon, authenticated;

-- Corre DESPUÉS de products_code_guard (orden alfabético): el número interno ya está puesto.
create or replace function public.products__code_auto()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text; v_typed text;
begin
  if coalesce(current_setting('erp.codes_apply', true), '') = '1' then return new; end if;
  if not exists (select 1 from public.erp_product_code_settings s where s.store_id = new.store_id and s.enabled) then
    return new;
  end if;
  v_code := public.product__auto_code(new.store_id, new.code_prefix, new.category_id, new.product_no);
  if v_code is null or new.sku is not distinct from v_code then return new; end if;
  -- Lo que alguien escribió como código (al crear o al editar) no se pierde: va al código de barras.
  v_typed := case when tg_op = 'INSERT' or new.sku is distinct from old.sku then new.sku end;
  new.sku := v_code;
  if v_typed is not null then new := public.product__keep_code(new, v_typed, true); end if;
  -- Cambió el prefijo o la categoría: el código anterior (de etiquetas ya impresas) se sigue encontrando.
  if tg_op = 'UPDATE' and old.sku is distinct from v_code then new := public.product__keep_code(new, old.sku, false); end if;
  return new;
end;
$$;
revoke all on function public.products__code_auto() from public, anon, authenticated;
drop trigger if exists products_code_zauto on public.products;
create trigger products_code_zauto before insert or update on public.products
  for each row execute function public.products__code_auto();

-- Al cambiar el prefijo de una categoría, sus productos rehacen el código.
create or replace function public.product_categories__code_prefix()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.code_prefix is distinct from old.code_prefix
     and exists (select 1 from public.erp_product_code_settings s where s.store_id = new.store_id and s.enabled) then
    update public.products p set sku = p.sku where p.store_id = new.store_id and p.category_id = new.id;
  end if;
  return null;
end;
$$;
revoke all on function public.product_categories__code_prefix() from public, anon, authenticated;
drop trigger if exists product_categories_code_prefix on public.product_categories;
create trigger product_categories_code_prefix after update of code_prefix on public.product_categories
  for each row execute function public.product_categories__code_prefix();

-- ------------------------------------------------------------------ 3. Activar, ver antes y cambiar prefijos
create or replace function public.erp__code_admin(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.erp_can(p_store, 'products') and (
    exists (select 1 from public.stores s where s.id = p_store and s.owner_id = auth.uid())
    or exists (select 1 from public.store_users u where u.store_id = p_store and u.user_id = auth.uid() and u.active and u.role = 'store_admin')
    or exists (select 1 from public.user_profiles up where up.user_id = auth.uid() and up.role = 'admin'));
$$;
revoke all on function public.erp__code_admin(uuid) from public, anon, authenticated;

-- p_categories: [{"id": "...", "prefix": "ACC"}] (prefix vacío o null = sin prefijo propio).
-- p_apply = false: solo dice qué cambiaría (con ejemplos). p_apply = true: lo guarda (con p_key).
create or replace function public.erp_product_codes_setup(p_store uuid, p_enabled boolean, p_prefix text, p_categories jsonb, p_apply boolean, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_prefix text := nullif(upper(btrim(coalesce(p_prefix, ''))), '');
  v_cat jsonb; v_cp text; v_done jsonb; v_res jsonb; v_was boolean;
  r record; v_row public.products; v_new text;
  n_total integer := 0; n_change integer := 0; n_barcode integer := 0; n_legacy integer := 0; n_same integer := 0;
  v_samples jsonb := '[]'::jsonb;
begin
  if not public.erp__code_admin(p_store) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'Solo el dueño o un administrador con permiso de Productos cambia los códigos.');
  end if;
  if v_prefix is not null and v_prefix !~ '^[A-Z]{1,5}$' then
    return jsonb_build_object('ok', false, 'message', 'El prefijo lleva solo letras, de 1 a 5 (ej. RV). Sin números ni signos.');
  end if;
  if p_categories is not null and jsonb_typeof(p_categories) <> 'array' then
    return jsonb_build_object('ok', false, 'message', 'Lista de categorías inválida.');
  end if;
  for v_cat in select * from jsonb_array_elements(coalesce(p_categories, '[]'::jsonb)) loop
    v_cp := nullif(upper(btrim(coalesce(v_cat->>'prefix', ''))), '');
    if v_cp is not null and v_cp !~ '^[A-Z]{1,5}$' then
      return jsonb_build_object('ok', false, 'message', format('El prefijo «%s» lleva solo letras, de 1 a 5.', v_cat->>'prefix'));
    end if;
    if not exists (select 1 from public.product_categories c where c.id = (v_cat->>'id')::uuid and c.store_id = p_store) then
      return jsonb_build_object('ok', false, 'message', 'Una categoría no es de esta tienda.');
    end if;
  end loop;
  if p_apply then
    if coalesce(btrim(p_key), '') = '' then return jsonb_build_object('ok', false, 'message', 'Falta la llave de la operación.'); end if;
    perform pg_advisory_xact_lock(hashtext('erp_product_codes:' || p_store::text));
    select result into v_done from public.erp_product_code_runs where store_id = p_store and op_key = p_key;
    if found then return v_done || jsonb_build_object('repeated', true); end if;
  end if;

  -- Vista previa: cómo quedaría cada producto con esta configuración.
  if coalesce(p_enabled, false) then
    for r in
      select p.*, coalesce(nullif(p.code_prefix, ''), nullif(upper(btrim(coalesce(c.x->>'prefix', ''))), ''),
                           case when c.x is null then nullif(pc.code_prefix, '') end, v_prefix, '') as eff_prefix
      from public.products p
      left join public.product_categories pc on pc.id = p.category_id and pc.store_id = p_store
      left join lateral (select e as x from jsonb_array_elements(coalesce(p_categories, '[]'::jsonb)) e
                         where (e->>'id')::uuid = p.category_id limit 1) c on true
      where p.store_id = p_store
      order by p.product_no
    loop
      n_total := n_total + 1;
      v_new := r.eff_prefix || r.product_no::text;
      if r.sku is not distinct from v_new then n_same := n_same + 1; continue; end if;
      n_change := n_change + 1;
      select * into v_row from public.products where id = r.id;
      v_row.sku := v_new;
      v_row := public.product__keep_code(v_row, r.sku, true);
      if v_row.barcode is distinct from r.barcode then n_barcode := n_barcode + 1;
      elsif coalesce(cardinality(v_row.legacy_codes), 0) > coalesce(cardinality(r.legacy_codes), 0) then n_legacy := n_legacy + 1; end if;
      if jsonb_array_length(v_samples) < 40 then
        v_samples := v_samples || jsonb_build_object('name', r.name, 'no', r.product_no, 'before', r.sku, 'after', v_new,
          'kept', case when v_row.barcode is distinct from r.barcode then 'barcode'
                       when coalesce(cardinality(v_row.legacy_codes), 0) > coalesce(cardinality(r.legacy_codes), 0) then 'legacy' end);
      end if;
    end loop;
  end if;
  v_res := jsonb_build_object('ok', true, 'enabled', coalesce(p_enabled, false), 'prefix', v_prefix, 'total', n_total, 'change', n_change,
                              'same', n_same, 'to_barcode', n_barcode, 'to_legacy', n_legacy, 'samples', v_samples);
  if not p_apply then return v_res; end if;

  -- Guardar: categorías, configuración y luego cada producto (el disparador arma el código).
  select enabled into v_was from public.erp_product_code_settings where store_id = p_store;
  for v_cat in select * from jsonb_array_elements(coalesce(p_categories, '[]'::jsonb)) loop
    update public.product_categories set code_prefix = nullif(upper(btrim(coalesce(v_cat->>'prefix', ''))), '')
     where id = (v_cat->>'id')::uuid and store_id = p_store
       and code_prefix is distinct from nullif(upper(btrim(coalesce(v_cat->>'prefix', ''))), '');
  end loop;
  insert into public.erp_product_code_settings as s (store_id, enabled, prefix, enabled_at, updated_at, updated_by, updated_by_name)
  values (p_store, coalesce(p_enabled, false), v_prefix, case when p_enabled then now() end, now(), auth.uid(), public.erp__actor_label(p_store))
  on conflict (store_id) do update set enabled = excluded.enabled, prefix = excluded.prefix,
    enabled_at = case when excluded.enabled and not s.enabled then now() else s.enabled_at end,
    updated_at = now(), updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name;

  if coalesce(p_enabled, false) then
    -- Mientras se reparten los códigos, el disparador no interviene (la marca la pone SOLO esta función).
    perform set_config('erp.codes_apply', '1', true);
    -- 1) Los códigos escritos a mano se guardan (código de barras o anteriores) y se liberan con un temporal,
    --    para que ningún código nuevo choque con uno viejo de otro producto.
    for r in select p.id, p.sku from public.products p where p.store_id = p_store
               and p.sku is distinct from public.product__auto_code(p_store, p.code_prefix, p.category_id, p.product_no)
             order by p.product_no loop
      select * into v_row from public.products where id = r.id;
      v_row.sku := public.product__auto_code(p_store, v_row.code_prefix, v_row.category_id, v_row.product_no);
      v_row := public.product__keep_code(v_row, r.sku, true);
      update public.products set barcode = v_row.barcode, legacy_codes = v_row.legacy_codes, sku = 'tmp-' || id::text where id = r.id;
    end loop;
    -- 2) Cada uno toma su código automático.
    update public.products p set sku = public.product__auto_code(p_store, p.code_prefix, p.category_id, p.product_no)
     where p.store_id = p_store and p.sku like 'tmp-%';
    perform set_config('erp.codes_apply', '', true);
  end if;

  v_res := v_res || jsonb_build_object('applied', true, 'was_enabled', coalesce(v_was, false));
  insert into public.erp_product_code_runs (store_id, op_key, result, created_by) values (p_store, p_key, v_res, auth.uid());
  perform public.erp_audit(p_store, 'producto.codigos_automaticos', 'erp_product_code_settings', p_store,
    jsonb_build_object('enabled', coalesce(p_enabled, false), 'prefix', v_prefix, 'categories', coalesce(p_categories, '[]'::jsonb),
                       'changed', n_change, 'to_barcode', n_barcode, 'to_legacy', n_legacy));
  return v_res;
end;
$$;
revoke all on function public.erp_product_codes_setup(uuid, boolean, text, jsonb, boolean, text) from public, anon;
grant execute on function public.erp_product_codes_setup(uuid, boolean, text, jsonb, boolean, text) to authenticated;

-- ------------------------------------------------------------------ 4. Búsqueda exacta por código
-- Exacto (sin mayúsculas, tildes ni espacios; «#» al inicio no cuenta) contra: código, número solo,
-- código de barras, códigos anteriores y códigos de proveedor. Nunca por parecido.
create or replace function public.erp_product_code_lookup(p_store uuid, p_code text, p_active_only boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_key text := public.product__code_key(p_code); v jsonb; v_sup uuid[];
begin
  if auth.uid() is null or not public.product__can_index(p_store) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'No tienes permiso para buscar productos.');
  end if;
  if coalesce(v_key, '') = '' then return jsonb_build_object('ok', true, 'items', '[]'::jsonb); end if;
  if to_regclass('public.erp_supplier_item_map') is not null then
    execute 'select coalesce(array_agg(distinct product_id), ''{}'') from public.erp_supplier_item_map
             where store_id = $1 and public.product__code_key(supplier_code) = $2'
      into v_sup using p_store, v_key;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'sku', p.sku, 'barcode', p.barcode, 'product_no', p.product_no,
           'active', coalesce(p.active, true),
           'how', case when public.product__code_key(p.sku) = v_key then 'code'
                       when p.product_no::text = v_key then 'number'
                       when public.product__code_key(p.barcode) = v_key then 'barcode'
                       when p.id = any (coalesce(v_sup, '{}')) then 'supplier'
                       else 'previous' end) order by p.name), '[]'::jsonb)
    into v
  from public.products p
  where p.store_id = p_store
    and (not coalesce(p_active_only, false) or coalesce(p.active, true))
    and (public.product__code_key(p.sku) = v_key or p.product_no::text = v_key or public.product__code_key(p.barcode) = v_key
         or p.id = any (coalesce(v_sup, '{}'))
         or exists (select 1 from unnest(coalesce(p.legacy_codes, '{}'::text[])) x where public.product__code_key(x) = v_key));
  return jsonb_build_object('ok', true, 'items', v);
end;
$$;
revoke all on function public.erp_product_code_lookup(uuid, text, boolean) from public, anon;
grant execute on function public.erp_product_code_lookup(uuid, text, boolean) to authenticated;
