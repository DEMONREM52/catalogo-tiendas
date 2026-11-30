-- =====================================================================
-- 20261358 · Etiquetas desde un pedido interno con los precios del punto que lo recibe
--
-- Decisión del usuario (30/11/2026): «ya con que tenga permisos para ver los pedidos, que pueda imprimir las
-- etiquetas desde la lista», para marcar la mercancía con los precios de otro punto sin sacarlas una por una.
--
-- erp_point_prices solo responde a quien tiene acceso a ese punto (erp_point_allowed). Quien despacha en la
-- Bodega casi nunca tiene acceso a Zamora, y sus etiquetas salían con el precio general. Esta función da los
-- precios de VENTA (1 a 5) del punto que recibe, SOLO de los productos de ESE pedido y SOLO a quien puede ver
-- el pedido (erp__sr_visible). Nunca costos. Mismo cálculo que erp_point_prices (regla del punto + redondeo).
--
-- No cambia datos ni otros permisos. Idempotente. Requiere 20261106 (reglas de precio) y 20261267 (erp__sr_visible).
-- =====================================================================

create or replace function public.erp_sr_label_prices(p_request uuid)
returns table (product_id uuid, price_1 numeric, price_2 numeric, price_3 numeric, price_4 numeric, price_5 numeric)
language plpgsql stable security definer set search_path = public as $$
declare r public.erp_stock_requests; s public.erp_profit_settings;
begin
  if auth.uid() is null or not public.erp__sr_visible(p_request) then
    raise exception 'No puedes ver este pedido.';
  end if;
  select * into r from public.erp_stock_requests where id = p_request;
  -- Sin reglas de precio en el punto que recibe: nada (las etiquetas usan el precio general, como siempre).
  if not exists (select 1 from public.erp_price_rules pr where pr.store_id = r.store_id and pr.point_id = r.from_point_id and pr.status = 'active') then
    return;
  end if;
  select * into s from public.erp_profit_settings where store_id = r.store_id;
  return query
    select p.id,
           public.erp__point_price(p, 1, x, coalesce(s.rounding_step, 0), coalesce(s.rounding_dir, 'nearest')),
           public.erp__point_price(p, 2, x, coalesce(s.rounding_step, 0), coalesce(s.rounding_dir, 'nearest')),
           public.erp__point_price(p, 3, x, coalesce(s.rounding_step, 0), coalesce(s.rounding_dir, 'nearest')),
           public.erp__point_price(p, 4, x, coalesce(s.rounding_step, 0), coalesce(s.rounding_dir, 'nearest')),
           public.erp__point_price(p, 5, x, coalesce(s.rounding_step, 0), coalesce(s.rounding_dir, 'nearest'))
    from (select distinct i.product_id from public.erp_stock_request_items i where i.request_id = r.id) ids
    join public.products p on p.id = ids.product_id and p.store_id = r.store_id
    cross join lateral public.erp__rule_for(r.store_id, r.from_point_id, p.id) x
    where x.id is not null;
end;
$$;
revoke all on function public.erp_sr_label_prices(uuid) from public, anon;
grant execute on function public.erp_sr_label_prices(uuid) to authenticated;

notify pgrst, 'reload schema';
