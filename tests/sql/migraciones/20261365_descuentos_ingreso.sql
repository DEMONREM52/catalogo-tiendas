-- =====================================================================
-- REMHUB · Descuentos en el ingreso de factura de proveedor
--
-- La factura del proveedor puede traer:
--   · descuento en un producto (un % sobre su costo);
--   · descuento a toda la factura (un % o un valor en pesos), antes del IVA.
--
-- Cómo queda guardado:
--   · erp_purchase_items.unit_cost sigue siendo el COSTO REAL (con los dos
--     descuentos). Con él se mueven inventario, costo promedio, último costo,
--     cuenta por pagar y precios por %. erp_receive_invoice y
--     erp_update_purchase NO cambian: la pantalla ya les manda ese costo.
--   · Nuevo, solo para mostrar y volver a editar:
--       erp_purchase_items.list_cost  costo antes de descuentos (el de la factura)
--       erp_purchase_items.disc_pct   % de descuento de ese producto
--       erp_purchases.disc_kind       'pct' | 'amount' (descuento a toda la factura)
--       erp_purchases.disc_value      el % o los pesos
--   · erp_purchase_set_discounts(ingreso, general, productos) los escribe de
--     una vez (todo o nada), con permiso «Compras» y, en un punto, solo en
--     ingresos de su punto. No toca cantidades, costos ni la cuenta por pagar.
--
-- Requiere 20261118_compras_desde_punto.sql (erp__my_point_ok). No borra
-- datos. Se puede correr dos veces.
-- =====================================================================

alter table public.erp_purchase_items add column if not exists list_cost numeric;
alter table public.erp_purchase_items add column if not exists disc_pct numeric;
alter table public.erp_purchases add column if not exists disc_kind text;
alter table public.erp_purchases add column if not exists disc_value numeric;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'erp_purchase_items_disc_chk') then
    alter table public.erp_purchase_items add constraint erp_purchase_items_disc_chk
      check ((list_cost is null or list_cost >= 0) and (disc_pct is null or (disc_pct >= 0 and disc_pct <= 100)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'erp_purchases_disc_chk') then
    alter table public.erp_purchases add constraint erp_purchases_disc_chk
      check ((disc_kind is null and disc_value is null)
          or (disc_kind = 'pct' and disc_value > 0 and disc_value < 100)
          or (disc_kind = 'amount' and disc_value > 0));
  end if;
end $$;

create or replace function public.erp_purchase_set_discounts(p_purchase uuid, p_general jsonb, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  pu record;
  it jsonb;
  v_kind text;
  v_value numeric;
  v_product uuid;
  v_wh uuid;
  v_list numeric;
  v_disc numeric;
  v_cost numeric;
  v_n integer := 0;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'message', 'Inicia sesión.'); end if;
  select id, store_id, warehouse_id, status into pu from public.erp_purchases where id = p_purchase for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Ingreso no encontrado.'); end if;
  if not public.erp_can(pu.store_id, 'purchases') then
    return jsonb_build_object('ok', false, 'message', 'Necesitas el permiso «Compras».');
  end if;
  if pu.status <> 'received' then return jsonb_build_object('ok', false, 'message', 'Este ingreso está anulado.'); end if;
  if not coalesce(public.erp__my_point_ok(pu.store_id, pu.warehouse_id), false)
     or exists (select 1 from public.erp_purchase_items i
                where i.purchase_id = pu.id
                  and not coalesce(public.erp__my_point_ok(pu.store_id, coalesce(i.warehouse_id, pu.warehouse_id)), false)) then
    return jsonb_build_object('ok', false, 'message', 'Este ingreso es de otro punto.');
  end if;

  -- Descuento a toda la factura.
  if p_general is not null and jsonb_typeof(p_general) = 'object' then
    v_kind := p_general->>'kind';
    v_value := round(coalesce(nullif(p_general->>'value', '')::numeric, 0), 4);
    if v_kind not in ('pct', 'amount') then
      return jsonb_build_object('ok', false, 'message', 'El descuento a toda la factura debe ser en % o en pesos.');
    end if;
    if v_value <= 0 then
      v_kind := null; v_value := null;
    elsif v_kind = 'pct' and v_value >= 100 then
      return jsonb_build_object('ok', false, 'message', 'El descuento a toda la factura debe ser menor al 100 %.');
    end if;
  end if;

  -- Lo de antes se borra y se escribe lo nuevo (solo las filas que cambian: el último costo no se recalcula de más).
  update public.erp_purchase_items set list_cost = null, disc_pct = null
  where purchase_id = pu.id and (list_cost is not null or disc_pct is not null);

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for it in select value from jsonb_array_elements(p_items) loop
      begin
        v_product := (it->>'product_id')::uuid;
        v_wh := nullif(it->>'warehouse_id', '')::uuid;
        v_list := round(coalesce(nullif(it->>'list_cost', '')::numeric, 0), 4);
        v_disc := round(coalesce(nullif(it->>'disc_pct', '')::numeric, 0), 4);
      exception when others then
        raise exception 'Un producto del descuento viene mal escrito.';
      end;
      if v_list < 0 or v_disc < 0 or v_disc > 100 then
        raise exception 'El costo o el %% de descuento de un producto no es válido.';
      end if;
      select unit_cost into v_cost from public.erp_purchase_items
      where purchase_id = pu.id and product_id = v_product and coalesce(warehouse_id, pu.warehouse_id) = coalesce(v_wh, pu.warehouse_id)
      limit 1;
      if not found then raise exception 'Un producto del descuento no está en este ingreso.'; end if;
      -- Un descuento no sube el costo (se permite un centavo por el redondeo).
      if v_list + 0.01 < v_cost then
        raise exception 'El costo antes del descuento no puede ser menor que el costo con descuento.';
      end if;
      -- Sin descuento en esa línea (ni el general): no se guarda nada.
      if v_disc = 0 and abs(v_list - v_cost) < 0.005 then continue; end if;
      update public.erp_purchase_items
      set list_cost = v_list, disc_pct = nullif(v_disc, 0)
      where purchase_id = pu.id and product_id = v_product and coalesce(warehouse_id, pu.warehouse_id) = coalesce(v_wh, pu.warehouse_id);
      v_n := v_n + 1;
    end loop;
  end if;

  update public.erp_purchases set disc_kind = v_kind, disc_value = v_value
  where id = pu.id and (disc_kind is distinct from v_kind or disc_value is distinct from v_value);

  return jsonb_build_object('ok', true, 'items', v_n, 'general', case when v_kind is null then null else jsonb_build_object('kind', v_kind, 'value', v_value) end);
end;
$$;

revoke all on function public.erp_purchase_set_discounts(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.erp_purchase_set_discounts(uuid, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
