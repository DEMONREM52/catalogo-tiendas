-- =====================================================================
-- REMHUB · Lo que se cuenta en «Llegó» se guarda al instante y lo ven todos
--
-- Pedido del usuario (08/12/2026): «cualquier cambio que se realice se haga inmediato, además que lo muestre a
-- todos lo mismo, que se mantenga actualizado». Hasta hoy lo escrito en «Llegó» (al recibir un pedido interno)
-- se quedaba solo en el celular de quien lo escribía: no se guardaba y nadie más lo veía.
--
--   erp_sr_count_set(p_request, p_items, p_clear) · guarda lo contado: p_items = [{ "item_id": uuid, "qty": int }]
--                                                   (qty null = quita ese conteo); p_clear = borra todo el conteo.
--   erp_sr_counts(p_request)                      · lo contado, con quién lo contó y cuándo.
--
-- Quién: quien recibe el pedido (como confirmar el recibido) o el dueño / un administrador. Solo mientras va en
-- camino. Cada guardado toca el pedido: la conexión en vivo del panel avisa a todos y lo vuelven a cargar.
-- El recibido sigue igual (erp_stock_request_receive): la pantalla le manda lo contado.
-- Si el pedido sale de «En camino» hacia atrás (revertir, 20261363) se borra el conteo: hay que contar de nuevo.
--
-- No toca las funciones del núcleo de pedidos. Idempotente. Requiere 20261360 (erp__store_boss) y 20261363
-- (erp__sr_status_label).
-- =====================================================================

create table if not exists public.erp_sr_receive_counts (
  item_id uuid primary key references public.erp_stock_request_items(id) on delete cascade,
  request_id uuid not null references public.erp_stock_requests(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  qty integer not null check (qty between 0 and 1000000),
  counted_by uuid,
  counted_by_name text,
  updated_at timestamptz not null default now()
);
create index if not exists erp_sr_receive_counts_request on public.erp_sr_receive_counts (request_id);
alter table public.erp_sr_receive_counts enable row level security;
revoke all on public.erp_sr_receive_counts from anon, authenticated;

/** Lo contado en «Llegó» de un pedido (quien puede ver el pedido). */
create or replace function public.erp_sr_counts(p_request uuid)
returns table (item_id uuid, qty integer, counted_by_name text, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.erp__sr_visible(p_request) then
    raise exception 'No puedes ver este pedido.';
  end if;
  return query
    select c.item_id, c.qty, c.counted_by_name, c.updated_at
      from public.erp_sr_receive_counts c
     where c.request_id = p_request;
end;
$$;
revoke all on function public.erp_sr_counts(uuid) from public, anon;
grant execute on function public.erp_sr_counts(uuid) to authenticated;

/** Guarda lo contado en «Llegó». Todo o nada. */
create or replace function public.erp_sr_count_set(p_request uuid, p_items jsonb, p_clear boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.erp_stock_requests; x record; v_who text; v_changed integer := 0; v_n integer;
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if not (coalesce((public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id)->>'request')::boolean, false)
          or public.erp__store_boss(r.store_id)) then
    raise exception 'Solo quien recibe el pedido anota lo que llegó.';
  end if;
  if r.status <> 'dispatched' then
    raise exception 'Lo que llegó se cuenta mientras el pedido va en camino (ahora está «%»).', public.erp__sr_status_label(r.status);
  end if;

  if coalesce(p_clear, false) then
    delete from public.erp_sr_receive_counts where request_id = r.id;
    get diagnostics v_changed = row_count;
  else
    if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
      raise exception 'No hay cantidades para guardar.';
    end if;
    if jsonb_array_length(p_items) > 1000 then raise exception 'Son demasiados productos a la vez.'; end if;
    v_who := public.erp_actor_name(r.store_id);
    for x in
      select (e->>'item_id')::uuid as item_id, e->'qty' as qty_json, i.id as found_id, p.name
        from jsonb_array_elements(p_items) e
        left join public.erp_stock_request_items i on i.id = (e->>'item_id')::uuid and i.request_id = r.id
        left join public.products p on p.id = i.product_id
    loop
      if x.found_id is null then raise exception 'Ese producto ya no está en el pedido.'; end if;
      if x.qty_json is null or jsonb_typeof(x.qty_json) = 'null' then
        delete from public.erp_sr_receive_counts where item_id = x.item_id;
        get diagnostics v_n = row_count;
        v_changed := v_changed + v_n;
        continue;
      end if;
      if jsonb_typeof(x.qty_json) <> 'number' or (x.qty_json #>> '{}') !~ '^\d{1,7}$' or (x.qty_json #>> '{}')::integer > 1000000 then
        raise exception 'Escribe una cantidad válida para %.', coalesce(x.name, 'el producto');
      end if;
      insert into public.erp_sr_receive_counts as c (item_id, request_id, store_id, qty, counted_by, counted_by_name, updated_at)
      values (x.item_id, r.id, r.store_id, (x.qty_json #>> '{}')::integer, auth.uid(), v_who, now())
      on conflict (item_id) do update
        set qty = excluded.qty, counted_by = excluded.counted_by, counted_by_name = excluded.counted_by_name, updated_at = now()
        where c.qty is distinct from excluded.qty;
      get diagnostics v_n = row_count;
      v_changed := v_changed + v_n;
    end loop;
  end if;

  -- Toca el pedido: la conexión en vivo del panel les avisa a todos.
  if v_changed > 0 then
    update public.erp_stock_requests set updated_at = now() where id = r.id;
  end if;
  return jsonb_build_object('ok', true, 'changed', v_changed);
end;
$$;
revoke all on function public.erp_sr_count_set(uuid, jsonb, boolean) from public, anon;
grant execute on function public.erp_sr_count_set(uuid, jsonb, boolean) to authenticated;

-- Si el pedido vuelve atrás desde «Recibido» o «En camino» (revertir), lo contado ya no sirve: se cuenta de nuevo.
create or replace function public.erp__sr_counts_reset()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and old.status in ('received', 'dispatched')
     and new.status in ('pending', 'preparing', 'dispatched') then
    delete from public.erp_sr_receive_counts where request_id = new.id;
  end if;
  return null;
end;
$$;
revoke all on function public.erp__sr_counts_reset() from public, anon, authenticated;
drop trigger if exists erp_sr_counts_reset on public.erp_stock_requests;
create trigger erp_sr_counts_reset after update of status on public.erp_stock_requests
  for each row execute function public.erp__sr_counts_reset();

notify pgrst, 'reload schema';
