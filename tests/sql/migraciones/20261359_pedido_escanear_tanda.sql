-- =====================================================================
-- 20261359 · Pedido interno: escanear pase y pase y guardar la tanda de una vez
--
-- Pedido del usuario (30/11/2026): «si tiene activo el código exacto, al escanear el código de barras o QR que se
-- agregue automáticamente, como una caja registradora, pase y pase, pero que igual se pueda cambiar la cantidad».
--
-- En «Agregar al pedido / al envío» y en «📦 Llegó algo más», lo leído se junta en una tanda (con sus cantidades)
-- y se guarda con un solo botón. Estas funciones guardan la tanda COMPLETA o NADA (una sola transacción), usando
-- las mismas funciones de siempre por producto (erp_sr_item_add de 20261275 y erp_sr_receive_extra de 20261343):
-- mismos permisos, mismas reglas, mismo mensaje en el chat y misma auditoría. Si un producto falla (por ejemplo,
-- no hay unidades en el origen), no se guarda ninguno y el error dice cuál.
--
-- Llave para no repetir (p_key): si la conexión se cae después de guardar y se vuelve a tocar el botón, la segunda
-- vez devuelve lo mismo sin agregar otra vez. Solo la ve quien la usó y en el mismo pedido.
--
-- No cambia datos existentes ni permisos. Idempotente. Requiere 20261275 y 20261343.
-- =====================================================================

create table if not exists public.erp_sr_batch_ops (
  key uuid primary key,
  request_id uuid not null references public.erp_stock_requests(id) on delete cascade,
  kind text not null check (kind in ('add', 'extra')),
  result jsonb not null,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists erp_sr_batch_ops_request_idx on public.erp_sr_batch_ops (request_id);
alter table public.erp_sr_batch_ops enable row level security;
revoke all on public.erp_sr_batch_ops from public, anon, authenticated;

/** Productos de la tanda: [{product_id, qty}], el mismo producto repetido se suma, en el orden en que se leyeron. */
create or replace function public.erp__sr_batch_items(p_items jsonb)
returns table (product_id uuid, qty integer)
language plpgsql immutable set search_path = public as $$
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'No hay productos para guardar.';
  end if;
  if jsonb_array_length(p_items) > 300 then
    raise exception 'Son demasiados productos de una vez (máximo 300). Guarda esta tanda en partes.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) x
    where jsonb_typeof(x) <> 'object'
       or coalesce(x ->> 'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(x ->> 'qty', '') !~ '^[0-9]{1,6}$'
  ) then
    raise exception 'Hay un producto o una cantidad que no sirve en la tanda.';
  end if;
  return query
    select (x ->> 'product_id')::uuid, sum((x ->> 'qty')::integer)::integer
    from jsonb_array_elements(p_items) with ordinality as e(x, ord)
    group by (x ->> 'product_id')::uuid
    order by min(ord);
end $$;
revoke all on function public.erp__sr_batch_items(jsonb) from public, anon, authenticated;

/** ¿Esta llave ya se usó? Devuelve lo que se guardó esa vez (o null). Otra persona u otro pedido: error. */
create or replace function public.erp__sr_batch_seen(p_key uuid, p_request uuid, p_kind text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.erp_sr_batch_ops;
begin
  if p_key is null then return null; end if;
  select * into o from public.erp_sr_batch_ops where key = p_key;
  if not found then return null; end if;
  if o.request_id <> p_request or o.kind <> p_kind or o.created_by is distinct from auth.uid() then
    raise exception 'Esa tanda ya se usó. Vuelve a abrir el pedido.';
  end if;
  return o.result || jsonb_build_object('repeated', true);
end $$;
revoke all on function public.erp__sr_batch_seen(uuid, uuid, text) from public, anon, authenticated;

/** Agregar al pedido (o al envío, si atiende) toda la tanda escaneada. */
create or replace function public.erp_sr_items_add_many(p_request uuid, p_items jsonb, p_note text default null, p_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.erp_stock_requests; x record; v_seen jsonb; v_n integer := 0; v_u integer := 0; v_res jsonb;
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  -- El mismo candado que toma cada producto: dos tandas del mismo pedido van una detrás de otra.
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  v_seen := public.erp__sr_batch_seen(p_key, r.id, 'add');
  if v_seen is not null then return v_seen; end if;
  for x in select * from public.erp__sr_batch_items(p_items) loop
    perform public.erp_sr_item_add(r.id, x.product_id, x.qty, p_note);
    v_n := v_n + 1;
    v_u := v_u + x.qty;
  end loop;
  v_res := jsonb_build_object('ok', true, 'products', v_n, 'units', v_u);
  if p_key is not null then
    insert into public.erp_sr_batch_ops (key, request_id, kind, result, created_by) values (p_key, r.id, 'add', v_res, auth.uid());
  end if;
  return v_res;
end $$;
revoke all on function public.erp_sr_items_add_many(uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.erp_sr_items_add_many(uuid, jsonb, text, uuid) to authenticated;

/** «Llegó algo más»: toda la tanda de lo que llegó sin venir en el envío. */
create or replace function public.erp_sr_receive_extra_many(p_request uuid, p_items jsonb, p_note text default null, p_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.erp_stock_requests; x record; v_seen jsonb; v_n integer := 0; v_u integer := 0; v_res jsonb;
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  v_seen := public.erp__sr_batch_seen(p_key, r.id, 'extra');
  if v_seen is not null then return v_seen; end if;
  for x in select * from public.erp__sr_batch_items(p_items) loop
    perform public.erp_sr_receive_extra(r.id, x.product_id, x.qty, p_note);
    v_n := v_n + 1;
    v_u := v_u + x.qty;
  end loop;
  v_res := jsonb_build_object('ok', true, 'products', v_n, 'units', v_u);
  if p_key is not null then
    insert into public.erp_sr_batch_ops (key, request_id, kind, result, created_by) values (p_key, r.id, 'extra', v_res, auth.uid());
  end if;
  return v_res;
end $$;
revoke all on function public.erp_sr_receive_extra_many(uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.erp_sr_receive_extra_many(uuid, jsonb, text, uuid) to authenticated;

notify pgrst, 'reload schema';
