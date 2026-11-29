-- =====================================================================
-- 20261357 · QR inteligente por punto (un solo QR para el cliente y para RemHub)
--
-- Decisión del usuario (29/11/2026):
--   · La etiqueta lleva un enlace corto: https://remhub.co/q/LLAVE/CÓDIGO
--       - LLAVE = tienda + punto (ZAMORA, CISNEROS…). Se crea sola la primera vez que se imprime.
--       - CÓDIGO = el código del producto (RV1359).
--   · El cliente lo escanea con cualquier app: ve el producto con el PRECIO y las EXISTENCIAS de ese punto
--     (catálogo público del punto) y el WhatsApp del punto. Agotado, inactivo o eliminado: lo dice, ofrece
--     WhatsApp y muestra productos parecidos del mismo punto.
--   · El lector de RemHub NO abre la página: saca el código y lo busca exacto (eso es de la app).
--   · Se cuentan los escaneos por producto, punto y día. Sin datos del cliente (ni IP, ni teléfono).
--   · Precio por punto: el de las reglas de precio del punto (Rentabilidad), el mismo que imprime la etiqueta.
--
-- No borra ni cambia datos. No cambia permisos existentes. Idempotente.
-- Requiere 20261106 (reglas de precio por punto, catalog__items) y 20261355 (product__code_key, legacy_codes).
-- =====================================================================

-- ------------------------------------------------------------------ 1. Llaves por punto
create table if not exists public.erp_qr_keys (
  key text primary key check (key ~ '^[A-Z2-9]{5}$'),
  store_id uuid not null references public.stores(id) on delete cascade,
  point_id uuid references public.erp_warehouses(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid
);
-- Una sola llave por punto (y una para «sin punto»: precio general).
create unique index if not exists erp_qr_keys_point_uq on public.erp_qr_keys (store_id, coalesce(point_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.erp_qr_keys enable row level security;
revoke all on public.erp_qr_keys from public, anon, authenticated;

-- ------------------------------------------------------------------ 2. Escaneos (solo conteos)
create table if not exists public.erp_qr_scans (
  key text not null references public.erp_qr_keys(key) on delete cascade,
  product_id uuid not null,
  day date not null,
  store_id uuid not null,
  point_id uuid,
  scans integer not null default 0,
  last_at timestamptz not null default now(),
  primary key (key, product_id, day)
);
create index if not exists erp_qr_scans_store_day on public.erp_qr_scans (store_id, day);
alter table public.erp_qr_scans enable row level security;
revoke all on public.erp_qr_scans from public, anon, authenticated;

-- ------------------------------------------------------------------ 3. Ayudantes
-- Llave nueva: 5 letras/números sin los que se confunden (0/O, 1/I/L).
create or replace function public.erp__qr_new_key()
returns text language plpgsql volatile security definer set search_path = public as $$
declare v_abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; v text; i integer;
begin
  loop
    v := '';
    for i in 1..5 loop v := v || substr(v_abc, 1 + floor(random() * length(v_abc))::integer, 1); end loop;
    exit when not exists (select 1 from public.erp_qr_keys k where k.key = v);
  end loop;
  return v;
end;
$$;
revoke all on function public.erp__qr_new_key() from public, anon, authenticated;

-- Catálogo público (sin clave de acceso) del punto: el primero activo. null = sin punto o sin catálogo.
create or replace function public.erp__qr_point_catalog(p_store uuid, p_point uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if p_point is null then return null; end if;
  select jsonb_build_object('id', c.id, 'slug', to_jsonb(c)->>'slug', 'name', c.name,
                            'level', coalesce((to_jsonb(c)->>'price_level')::integer, 3), 'whatsapp', to_jsonb(c)->>'whatsapp')
    into v
  from public.store_catalogs c
  where c.store_id = p_store and c.point_id = p_point
    and coalesce((to_jsonb(c)->>'active')::boolean, true)
    and nullif(btrim(coalesce(to_jsonb(c)->>'access_key', '')), '') is null
    and nullif(btrim(coalesce(to_jsonb(c)->>'slug', '')), '') is not null
  order by coalesce((to_jsonb(c)->>'sort_order')::integer, 0), c.name, c.id
  limit 1;
  return v;
end;
$$;
revoke all on function public.erp__qr_point_catalog(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------ 4. Llave para imprimir (Etiquetas)
create or replace function public.erp_qr_key(p_store uuid, p_point uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_key text; v_cat jsonb; v_point text; v_rules boolean := false; v_retail boolean;
begin
  if auth.uid() is null or not public.product__can_index(p_store) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'No tienes permiso para imprimir etiquetas de esta tienda.');
  end if;
  if p_point is not null then
    select w.name into v_point from public.erp_warehouses w where w.id = p_point and w.store_id = p_store;
    if v_point is null then return jsonb_build_object('ok', false, 'message', 'Ese punto no es de esta tienda.'); end if;
    v_rules := exists (select 1 from public.erp_price_rules r where r.store_id = p_store and r.point_id = p_point and r.status = 'active'
                         and r.valid_from <= now() and (r.valid_to is null or r.valid_to > now()));
  end if;
  select k.key into v_key from public.erp_qr_keys k
   where k.store_id = p_store and k.point_id is not distinct from p_point;
  if v_key is null then
    perform pg_advisory_xact_lock(hashtext('erp_qr_key:' || p_store::text || ':' || coalesce(p_point::text, '-')));
    select k.key into v_key from public.erp_qr_keys k where k.store_id = p_store and k.point_id is not distinct from p_point;
    if v_key is null then
      v_key := public.erp__qr_new_key();
      insert into public.erp_qr_keys (key, store_id, point_id, created_by) values (v_key, p_store, p_point, auth.uid());
    end if;
  end if;
  v_cat := public.erp__qr_point_catalog(p_store, p_point);
  select coalesce((to_jsonb(s)->>'catalog_retail')::boolean, true) into v_retail from public.stores s where s.id = p_store;
  return jsonb_build_object('ok', true, 'key', v_key, 'point', v_point, 'has_rules', v_rules,
    'catalog', case when v_cat is null then null else v_cat - 'id' - 'whatsapp' end, 'retail', coalesce(v_retail, true));
end;
$$;
revoke all on function public.erp_qr_key(uuid, uuid) from public, anon;
grant execute on function public.erp_qr_key(uuid, uuid) to authenticated;

-- Llaves de la tienda: el lector solo convierte los QR de esta tienda (uno de otra tienda no se confunde).
create or replace function public.erp_qr_store_keys(p_store uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null or not public.product__can_index(p_store) then '[]'::jsonb
    else coalesce((select jsonb_agg(k.key order by k.key) from public.erp_qr_keys k where k.store_id = p_store), '[]'::jsonb) end;
$$;
revoke all on function public.erp_qr_store_keys(uuid) from public, anon;
grant execute on function public.erp_qr_store_keys(uuid) to authenticated;

-- ------------------------------------------------------------------ 5. Lo que ve el cliente (público)
-- p_count: la página lo pide solo para personas (no robots ni vistas previas de enlaces).
create or replace function public.qr_public_resolve(p_key text, p_code text, p_count boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_k public.erp_qr_keys; v_store record; v_cat jsonb; v_cat_id uuid; v_ckey text; v_p record;
  v_status text; v_price numeric; v_stock integer; v_wa text; v_point text; v_similar jsonb := '[]'::jsonb; v_ids uuid[];
begin
  if p_key is null or upper(btrim(p_key)) !~ '^[A-Z2-9]{5}$' or char_length(coalesce(p_code, '')) not between 1 and 80 then
    return jsonb_build_object('ok', false, 'status', 'invalid');
  end if;
  select * into v_k from public.erp_qr_keys where key = upper(btrim(p_key));
  if not found then return jsonb_build_object('ok', false, 'status', 'invalid'); end if;
  select s.id, s.slug, s.name, s.whatsapp, s.logo_url, coalesce((to_jsonb(s)->>'catalog_retail')::boolean, true) as retail
    into v_store from public.stores s where s.id = v_k.store_id and s.active;
  if not found then return jsonb_build_object('ok', false, 'status', 'invalid'); end if;

  v_cat := public.erp__qr_point_catalog(v_k.store_id, v_k.point_id);
  v_cat_id := (v_cat->>'id')::uuid;
  if v_k.point_id is not null then select w.name into v_point from public.erp_warehouses w where w.id = v_k.point_id; end if;
  v_wa := coalesce(nullif(btrim(coalesce(v_cat->>'whatsapp', '')), ''), nullif(btrim(coalesce(v_store.whatsapp, '')), ''));

  -- El producto por su código EXACTO (código, número, barras o anterior). Si hay varios, el activo primero.
  v_ckey := public.product__code_key(p_code);
  select p.id, p.name, p.image_url, p.active, p.category_id, p.stock, p.price_retail into v_p
  from public.products p
  where p.store_id = v_k.store_id
    and (public.product__code_key(p.sku) = v_ckey or p.product_no::text = v_ckey or public.product__code_key(p.barcode) = v_ckey
         or exists (select 1 from unnest(coalesce(p.legacy_codes, '{}'::text[])) x where public.product__code_key(x) = v_ckey))
  order by coalesce(p.active, true) desc, (public.product__code_key(p.sku) = v_ckey) desc, p.name
  limit 1;

  if v_p.id is null then
    v_status := 'missing';
  elsif not coalesce(v_p.active, true) then
    v_status := 'inactive';
  elsif v_cat_id is not null then
    select x.price, x.stock into v_price, v_stock from public.catalog__items(v_cat_id, array[v_p.id]) x limit 1;
    v_status := case when coalesce(v_price, 0) <= 0 then 'out' when v_stock is not null and v_stock <= 0 then 'out' else 'available' end;
  elsif v_store.retail then
    v_price := v_p.price_retail; v_stock := v_p.stock;
    v_status := case when coalesce(v_price, 0) <= 0 then 'out' when v_stock is not null and v_stock <= 0 then 'out' else 'available' end;
  else
    v_status := 'out';
  end if;

  -- Parecidos: misma categoría, con existencias en el punto y precio de ese punto.
  if v_status <> 'available' and v_p.category_id is not null then
    select array_agg(p.id) into v_ids from (
      select p.id from public.products p
      where p.store_id = v_k.store_id and p.active and p.category_id = v_p.category_id and p.id <> v_p.id
      order by p.updated_at desc nulls last limit 60) p;
    if v_ids is not null then
      if v_cat_id is not null then
        select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'image_url', s.image_url, 'price', s.price) order by s.stock desc nulls first, s.name), '[]'::jsonb)
          into v_similar
        from (select p.id, p.name, p.image_url, x.price, x.stock
              from public.catalog__items(v_cat_id, v_ids) x join public.products p on p.id = x.product_id
              where coalesce(x.price, 0) > 0 and (x.stock is null or x.stock > 0)
              order by x.stock desc nulls first, p.name limit 8) s;
      elsif v_store.retail then
        select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'image_url', s.image_url, 'price', s.price_retail) order by s.name), '[]'::jsonb)
          into v_similar
        from (select p.id, p.name, p.image_url, p.price_retail from public.products p
              where p.id = any (v_ids) and coalesce(p.price_retail, 0) > 0 and (p.stock is null or p.stock > 0)
              order by p.name limit 8) s;
      end if;
    end if;
  end if;

  -- Conteo (sin datos del cliente). Solo productos de la tienda: un código inventado no ocupa espacio.
  if coalesce(p_count, false) and v_p.id is not null then
    insert into public.erp_qr_scans as q (key, product_id, day, store_id, point_id, scans, last_at)
    values (v_k.key, v_p.id, (now() at time zone 'America/Bogota')::date, v_k.store_id, v_k.point_id, 1, now())
    on conflict (key, product_id, day) do update set scans = q.scans + 1, last_at = now();
  end if;

  return jsonb_build_object('ok', true, 'status', v_status,
    'store', jsonb_build_object('slug', v_store.slug, 'name', v_store.name, 'logo_url', v_store.logo_url),
    'point', v_point, 'catalog', v_cat->>'slug', 'retail', v_store.retail, 'whatsapp', v_wa,
    'product', case when v_p.id is null then null else jsonb_build_object('id', v_p.id, 'name', v_p.name, 'image_url', v_p.image_url,
      'price', case when v_status in ('available', 'out') and coalesce(v_price, 0) > 0 then v_price end,
      'stock', case when v_status = 'available' then v_stock end) end,
    'similar', v_similar);
end;
$$;
revoke all on function public.qr_public_resolve(text, text, boolean) from public;
grant execute on function public.qr_public_resolve(text, text, boolean) to anon, authenticated;

-- ------------------------------------------------------------------ 6. Informe de escaneos
create or replace function public.erp_qr_scan_report(p_store uuid, p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_from date := (now() at time zone 'America/Bogota')::date - greatest(1, least(coalesce(p_days, 30), 366)) + 1; v_rows jsonb; v_points jsonb; v_days jsonb; v_total bigint;
begin
  if auth.uid() is null or not public.erp_can_any(p_store, array['products', 'products_view', 'inventory', 'profit_view']::text[]) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'No tienes permiso para ver los escaneos.');
  end if;
  select coalesce(sum(q.scans), 0) into v_total from public.erp_qr_scans q where q.store_id = p_store and q.day >= v_from;
  select coalesce(jsonb_agg(r order by r.scans desc, r.name), '[]'::jsonb) into v_rows from (
    select q.product_id, p.name, p.sku, coalesce(w.name, 'Sin punto') as point, sum(q.scans)::bigint as scans, max(q.last_at) as last_at
    from public.erp_qr_scans q
    left join public.products p on p.id = q.product_id
    left join public.erp_warehouses w on w.id = q.point_id
    where q.store_id = p_store and q.day >= v_from
    group by q.product_id, p.name, p.sku, w.name
    order by sum(q.scans) desc, p.name limit 300) r;
  select coalesce(jsonb_agg(r order by r.scans desc), '[]'::jsonb) into v_points from (
    select coalesce(w.name, 'Sin punto') as point, sum(q.scans)::bigint as scans
    from public.erp_qr_scans q left join public.erp_warehouses w on w.id = q.point_id
    where q.store_id = p_store and q.day >= v_from group by w.name) r;
  select coalesce(jsonb_agg(r order by r.day), '[]'::jsonb) into v_days from (
    select q.day, sum(q.scans)::bigint as scans from public.erp_qr_scans q
    where q.store_id = p_store and q.day >= v_from group by q.day) r;
  return jsonb_build_object('ok', true, 'from', v_from, 'total', v_total, 'points', v_points, 'days', v_days, 'rows', v_rows);
end;
$$;
revoke all on function public.erp_qr_scan_report(uuid, integer) from public, anon;
grant execute on function public.erp_qr_scan_report(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
