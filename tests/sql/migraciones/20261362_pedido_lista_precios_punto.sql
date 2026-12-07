-- =====================================================================
-- REMHUB · Imprimir la lista de un pedido interno con los precios de cualquier punto
--
-- Pedido del usuario (07/12/2026): «que aparezca el precio de cada punto para poder descargar la lista de cada
-- punto con sus precios» (Bodega, Cisneros, Zamora, San Roque…). En la hoja de impresión del pedido se elige
-- el punto y el nivel de precio (1 a 5).
--
--   erp_sr_price_points(p_request)        · los puntos que se pueden elegir
--   erp_sr_point_prices(p_request, p_point) · precios de VENTA (1 a 5) de los productos del pedido en ese punto
--
-- Quién: quien puede ver el pedido (erp__sr_visible). Los dos puntos del pedido (el que despacha y el que
-- recibe) siempre, como las etiquetas (20261358); cualquier otro punto, solo si tiene acceso a él
-- (erp_point_allowed: el dueño y quien tiene todos los puntos, todos). Nunca costos.
-- Mismo cálculo que el POS: regla del punto (% o fijo, por producto, categoría o punto) + redondeo de la
-- tienda. Sin regla: el precio general del producto.
--
-- No cambia datos ni otros permisos. Idempotente. Requiere 20261106 (reglas de precio) y 20261267 (erp__sr_visible).
-- =====================================================================

/** Puntos cuyos precios puede poner en la lista quien la imprime: primero el que recibe, luego el que despacha. */
create or replace function public.erp_sr_price_points(p_request uuid)
returns table (point_id uuid, name text, role text)
language plpgsql stable security definer set search_path = public as $$
declare r public.erp_stock_requests;
begin
  if auth.uid() is null or not public.erp__sr_visible(p_request) then
    raise exception 'No puedes ver este pedido.';
  end if;
  select * into r from public.erp_stock_requests where id = p_request;
  return query
    select w.id, w.name::text,
           case when w.id = r.from_point_id then 'recibe' when w.id = r.to_point_id then 'despacha' else 'otro' end
      from public.erp_warehouses w
     where w.store_id = r.store_id
       and (w.id in (r.from_point_id, r.to_point_id) or (w.active and public.erp_point_allowed(r.store_id, w.id)))
     order by case when w.id = r.from_point_id then 0 when w.id = r.to_point_id then 1 else 2 end, w.name;
end;
$$;
revoke all on function public.erp_sr_price_points(uuid) from public, anon;
grant execute on function public.erp_sr_price_points(uuid) to authenticated;

/** Precios de venta de los productos del pedido en un punto. has_rule = el punto tiene regla para ese producto. */
create or replace function public.erp_sr_point_prices(p_request uuid, p_point uuid)
returns table (product_id uuid, price_1 numeric, price_2 numeric, price_3 numeric, price_4 numeric, price_5 numeric, has_rule boolean)
language plpgsql stable security definer set search_path = public as $$
declare r public.erp_stock_requests; s public.erp_profit_settings;
begin
  if auth.uid() is null or not public.erp__sr_visible(p_request) then
    raise exception 'No puedes ver este pedido.';
  end if;
  select * into r from public.erp_stock_requests where id = p_request;
  if p_point is null
     or not exists (select 1 from public.erp_warehouses w where w.id = p_point and w.store_id = r.store_id)
     or not (p_point in (r.from_point_id, r.to_point_id) or public.erp_point_allowed(r.store_id, p_point)) then
    raise exception 'No puedes ver los precios de ese punto.';
  end if;
  select * into s from public.erp_profit_settings where store_id = r.store_id;
  return query
    select p.id,
           public.erp__point_price(p, 1, x, coalesce(s.rounding_step, 0), coalesce(s.rounding_dir, 'nearest')),
           public.erp__point_price(p, 2, x, coalesce(s.rounding_step, 0), coalesce(s.rounding_dir, 'nearest')),
           public.erp__point_price(p, 3, x, coalesce(s.rounding_step, 0), coalesce(s.rounding_dir, 'nearest')),
           public.erp__point_price(p, 4, x, coalesce(s.rounding_step, 0), coalesce(s.rounding_dir, 'nearest')),
           public.erp__point_price(p, 5, x, coalesce(s.rounding_step, 0), coalesce(s.rounding_dir, 'nearest')),
           x.id is not null
    from (select distinct i.product_id from public.erp_stock_request_items i where i.request_id = r.id) ids
    join public.products p on p.id = ids.product_id and p.store_id = r.store_id
    cross join lateral public.erp__rule_for(r.store_id, p_point, p.id) x;
end;
$$;
revoke all on function public.erp_sr_point_prices(uuid, uuid) from public, anon;
grant execute on function public.erp_sr_point_prices(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
