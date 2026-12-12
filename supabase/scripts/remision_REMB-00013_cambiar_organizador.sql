-- Corrige la remisión REMB-00013 (Bodega principal → Jeferson porras, a crédito, 02/12/2026, total $4.562.000):
--   QUITA   8 × ORGANIZADOR DE 4 NIVELES N44 a $40.000 = $320.000
--   AGREGA 10 × ORGANIZADORES DE BAÑO YH607-3 a $40.000 = $400.000   → total nuevo $4.642.000
--
-- Queda como si la remisión se hubiera hecho así desde el principio:
--   1. El documento: sale la línea del N44 y entra la del YH607-3 (ventas, informes y liquidaciones lo cuentan así).
--   2. Inventario de la bodega de la venta: vuelven las 8 N44 (kardex «sale_return») y salen las 10 YH607-3 («sale»).
--   3. El total del documento cambia; la cartera del cliente lo sigue sola (respeta abonos y notas).
--   4. Ganancia: se borra la del N44 y se calcula la del YH607-3 con la misma regla de la base.
--   5. Queda en la auditoría a nombre del dueño de la tienda.
--
-- PRECIO del YH607-3: escríbelo en v_precio (por ejemplo v_precio := 40000;).
-- Con v_precio := null el script intenta usar la lista (1 a 5, general o del punto) con que se vendió el resto de la remisión;
-- si los precios se escribieron a mano (no coinciden con ninguna lista), se detiene y muestra los precios y el costo del YH607-3.
-- La simulación avisa si el precio queda por debajo del costo.
--
-- Revisiones (si una falla, no se guarda nada y sale el motivo):
--   · REMB-00013 existe una sola vez, está confirmada, vale $4.562.000 y no tiene factura electrónica;
--   · no está en una liquidación (abierta o aprobada);
--   · el N44 está en la remisión, una sola vez, con 8 unidades a $40.000;
--   · el YH607-3 se encuentra por su referencia (en el nombre o en sus códigos) y es UNO solo:
--     si no aparece o hay varios, se detiene y los lista con su N.º interno → ponlo en v_usar;
--   · el YH607-3 no está ya en la remisión (si corres el script otra vez, no repite nada);
--   · hay 10 unidades del YH607-3 en la bodega de la venta.
--
-- El candado «documento confirmado no se edita» se apaga SOLO dentro de esta transacción, para estas dos líneas,
-- y se vuelve a encender antes de terminar. Los demás controles siguen activos.
--
-- Córrelo en Supabase → SQL Editor (todo junto). Viene en SIMULACIÓN (v_aplicar := false):
-- hace todo, muestra el resultado y lo deshace. Si se ve bien, cambia a true y córrelo otra vez.

do $$
declare
  v_aplicar        boolean := false;      -- ← cambia a true para guardar
  v_doc            text    := 'REMB-00013';
  v_total_pdf      numeric := 4562000;    -- total de la remisión antes de corregirla
  v_quitar_ref     text    := 'N44';      -- ORGANIZADOR DE 4 NIVELES N44
  v_quitar_qty     integer := 8;
  v_quitar_precio  numeric := 40000;
  v_agregar_ref    text    := 'YH607-3';  -- ORGANIZADORES DE BAÑO YH607-3
  v_agregar_qty    integer := 10;
  v_precio         numeric := 40000;      -- elegido: igual que el N44 (es su costo, ganancia $0); null = precio de la lista con que se vendió
  v_usar           integer := null;       -- N.º interno del YH607-3 si el script no lo encuentra o encuentra varios

  o           public.orders;
  v_owner     uuid;
  v_point     uuid;
  v_wh        uuid;
  v_wh_name   text;
  v_n         integer;
  v_lines     integer;
  v_list      text;
  v_q_prod    uuid;
  v_q_name    text;
  v_q_qty     integer;
  v_q_price   numeric;
  v_a_prod    uuid;
  v_a_name    text;
  v_a_no      integer;
  v_a_active  boolean;
  v_avail     integer;
  v_level     integer;
  v_level_hit integer;
  v_price_src text;
  v_src       text;
  v_step      integer;
  v_dir       text;
  v_pt_level  integer;
  v_pt_hit    integer;
  v_opts      text;
  v_a_cost    numeric;
  v_sum       numeric;
  v_new_total numeric;
  v_left      integer;
  v_take      integer;
  w           record;
  v_rx        text;
  v_trg       text;
  v_os        jsonb;
  v_before    jsonb;
  v_after     jsonb;
  v_fin       jsonb;
  v_fin_gone  jsonb;
begin
  -- 1. El documento
  select count(*) into v_n
  from public.orders x join public.erp_order_meta m on m.order_id = x.id
  where m.doc_number = v_doc;
  if v_n <> 1 then raise exception 'Encontré % documentos %, debe ser 1. No se cambió nada.', v_n, v_doc; end if;

  select x.* into o
  from public.orders x join public.erp_order_meta m on m.order_id = x.id
  where m.doc_number = v_doc
  for update of x;
  select m.point_id into v_point from public.erp_order_meta m where m.order_id = o.id;
  select s.owner_id into v_owner from public.stores s where s.id = o.store_id;

  if o.status::text not in ('confirmed', 'completed') then
    raise exception 'El documento % está «%»: edítalo desde el POS, no con este script.', v_doc, o.status;
  end if;
  if exists (select 1 from public.fiscal_documents d
             where d.source_id = o.id and d.source_type in ('pos_order', 'order')
               and d.document_type in ('invoice', 'pos_equivalent', 'export_invoice', 'contingency_invoice')
               and d.status <> 'VOID') then
    raise exception 'El documento % tiene factura electrónica: se corrige con notas, no con este script.', v_doc;
  end if;

  select count(*), coalesce(sum(oi.quantity * oi.price), 0) into v_lines, v_sum from public.order_items oi where oi.order_id = o.id;

  -- 2. ¿Ya se corrigió? (correrlo otra vez no repite nada)
  v_rx := '(^|[^A-Z0-9])YH[^A-Z0-9]*607[^A-Z0-9]*3($|[^A-Z0-9])';
  if not exists (select 1 from public.order_items oi join public.products p on p.id = oi.product_id
                 where oi.order_id = o.id
                   and (translate(upper(p.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN') ~ '(^|[^A-Z0-9])N[^A-Z0-9]*44($|[^A-Z0-9])'
                        or regexp_replace(upper(coalesce(p.sku, '')), '[^A-Z0-9]', '', 'g') = 'N44'))
     and exists (select 1 from public.order_items oi join public.products p on p.id = oi.product_id
                 where oi.order_id = o.id and translate(upper(p.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN') ~ v_rx) then
    raise exception '% ya está corregida: no tiene el N44 y ya tiene el YH607-3. No se cambió nada.', v_doc;
  end if;

  if o.total <> v_total_pdf then
    raise exception 'El total de % es % y en la remisión dice %: ya cambió. Avísame antes de seguir. No se cambió nada.',
      v_doc, to_char(o.total, 'FM$999G999G999'), to_char(v_total_pdf, 'FM$999G999G999');
  end if;

  -- 3. Que no esté en una liquidación
  if to_regclass('public.erp_settlement_sources') is not null and exists (
       select 1 from public.erp_settlement_sources ss join public.erp_settlements st on st.id = ss.settlement_id
       where ss.order_id = o.id and st.status in ('calculated', 'review', 'approved', 'partially_paid', 'paid')) then
    raise exception '% ya entró en una liquidación: cambiarla movería lo liquidado. Avísame antes de seguir. No se cambió nada.', v_doc;
  end if;

  -- 4. La línea que se quita (por referencia, solo entre las líneas de esta remisión)
  select count(distinct oi.product_id), string_agg(distinct p.name, ' | ') into v_n, v_list
  from public.order_items oi join public.products p on p.id = oi.product_id
  where oi.order_id = o.id
    and (translate(upper(p.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN') ~ '(^|[^A-Z0-9])N[^A-Z0-9]*44($|[^A-Z0-9])'
         or regexp_replace(upper(coalesce(p.sku, '')), '[^A-Z0-9]', '', 'g') = 'N44');
  if v_n <> 1 then
    raise exception 'En % hay % productos con la referencia %: %. No se cambió nada.', v_doc, v_n, v_quitar_ref, coalesce(v_list, 'ninguno');
  end if;
  select oi.product_id, max(p.name), sum(oi.quantity)::integer, max(oi.price)
    into v_q_prod, v_q_name, v_q_qty, v_q_price
  from public.order_items oi join public.products p on p.id = oi.product_id
  where oi.order_id = o.id
    and (translate(upper(p.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN') ~ '(^|[^A-Z0-9])N[^A-Z0-9]*44($|[^A-Z0-9])'
         or regexp_replace(upper(coalesce(p.sku, '')), '[^A-Z0-9]', '', 'g') = 'N44')
  group by oi.product_id;
  if v_q_qty <> v_quitar_qty or v_q_price <> v_quitar_precio then
    raise exception '«%» está en % con % unidades a % (en la remisión dice % a %). No se cambió nada.',
      v_q_name, v_doc, v_q_qty, to_char(v_q_price, 'FM$999G999G999'), v_quitar_qty, to_char(v_quitar_precio, 'FM$999G999G999');
  end if;

  -- 5. El producto que se agrega (por referencia en el nombre o en sus códigos; nunca por nombre parecido)
  if v_usar is not null then
    select p.id, p.name, p.product_no, coalesce(p.active, true) into v_a_prod, v_a_name, v_a_no, v_a_active
    from public.products p where p.store_id = o.store_id and p.product_no = v_usar;
    if v_a_prod is null then raise exception 'No hay un producto con N.º interno % (v_usar). No se cambió nada.', v_usar; end if;
  else
    with p as (
      select p.id, p.name, p.product_no, coalesce(p.active, true) as active,
        translate(upper(p.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN') as nombre,
        array_remove(
          array[regexp_replace(upper(coalesce(p.sku, '')), '[^A-Z0-9]', '', 'g'), regexp_replace(upper(coalesce(p.barcode, '')), '[^A-Z0-9]', '', 'g')]
          || array(select regexp_replace(upper(lc), '[^A-Z0-9]', '', 'g') from unnest(coalesce(p.legacy_codes, '{}'::text[])) as lc)
          || array(select regexp_replace(upper(sm.supplier_code), '[^A-Z0-9]', '', 'g') from public.erp_supplier_item_map sm where sm.product_id = p.id),
          '') as codigos
      from public.products p where p.store_id = o.store_id
    )
    select count(*), string_agg('N.º ' || coalesce(product_no::text, '?') || ' ' || name || case when active then '' else ' (inactivo)' end, ' | ' order by name)
      into v_n, v_list
    from p where nombre ~ v_rx or 'YH6073' = any (codigos);
    if v_n = 1 then
      with p as (
        select p.id, p.name, p.product_no, coalesce(p.active, true) as active, translate(upper(p.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN') as nombre,
          array_remove(
            array[regexp_replace(upper(coalesce(p.sku, '')), '[^A-Z0-9]', '', 'g'), regexp_replace(upper(coalesce(p.barcode, '')), '[^A-Z0-9]', '', 'g')]
            || array(select regexp_replace(upper(lc), '[^A-Z0-9]', '', 'g') from unnest(coalesce(p.legacy_codes, '{}'::text[])) as lc)
            || array(select regexp_replace(upper(sm.supplier_code), '[^A-Z0-9]', '', 'g') from public.erp_supplier_item_map sm where sm.product_id = p.id),
            '') as codigos
        from public.products p where p.store_id = o.store_id
      )
      select id, name, product_no, active into v_a_prod, v_a_name, v_a_no, v_a_active
      from p where nombre ~ v_rx or 'YH6073' = any (codigos);
    else
      -- Para elegir: los que tienen la referencia entera y los de la misma familia (YH607…).
      select string_agg('N.º ' || coalesce(p.product_no::text, '?') || ' ' || p.name || case when coalesce(p.active, true) then '' else ' (inactivo)' end, ' | ' order by p.name)
        into v_list
      from public.products p
      where p.store_id = o.store_id
        and (regexp_replace(translate(upper(p.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '[^A-Z0-9]', '', 'g') like '%YH607%'
             or regexp_replace(upper(coalesce(p.sku, '')), '[^A-Z0-9]', '', 'g') like '%YH607%'
             or regexp_replace(upper(coalesce(p.barcode, '')), '[^A-Z0-9]', '', 'g') like '%YH607%'
             or exists (select 1 from unnest(coalesce(p.legacy_codes, '{}'::text[])) lc where regexp_replace(upper(lc), '[^A-Z0-9]', '', 'g') like '%YH607%')
             or exists (select 1 from public.erp_supplier_item_map sm where sm.product_id = p.id
                        and regexp_replace(upper(sm.supplier_code), '[^A-Z0-9]', '', 'g') like '%YH607%'));
      if v_n = 0 then
        raise exception 'No encontré ningún producto con la referencia %. Parecidos (familia YH607): %. Si es uno de esos, pon su N.º interno en v_usar; si no existe, créalo primero (con su costo y existencias). No se cambió nada.',
          v_agregar_ref, coalesce(v_list, 'ninguno');
      end if;
      raise exception 'Hay % productos con la referencia %: %. Pon en v_usar el N.º interno del correcto. No se cambió nada.', v_n, v_agregar_ref, v_list;
    end if;
  end if;

  if exists (select 1 from public.order_items where order_id = o.id and product_id = v_a_prod) then
    raise exception '«%» ya está en %: no se agrega otra vez. No se cambió nada.', v_a_name, v_doc;
  end if;

  -- 6. Precio del YH607-3
  --    Sus precios y su costo, para elegir (salen en la simulación y si el script no puede deducir el precio).
  select 'Precio 1 ' || coalesce(to_char(p.price_1, 'FM$999G999G999'), '—') || ' · Precio 2 ' || coalesce(to_char(p.price_2, 'FM$999G999G999'), '—')
      || ' · Precio 3 ' || coalesce(to_char(p.price_3, 'FM$999G999G999'), '—') || ' · Precio 4 ' || coalesce(to_char(p.price_4, 'FM$999G999G999'), '—')
      || ' · Precio 5 ' || coalesce(to_char(p.price_5, 'FM$999G999G999'), '—') || ' · costo ' || coalesce(to_char(p.cost_price, 'FM$999G999G999'), 'sin costo'),
         p.cost_price
    into v_opts, v_a_cost
  from public.products p where p.id = v_a_prod;

  if v_precio is null then
    -- La lista con que se vendió: la que coincide con más líneas de la remisión,
    -- con los precios generales (1 a 5) o con los del punto de la venta si ese día tenía reglas de precio.
    select k, count(*) into v_level, v_level_hit
    from public.order_items oi join public.products p on p.id = oi.product_id
    cross join generate_series(1, 5) as k
    where oi.order_id = o.id
      and oi.price = case k when 1 then p.price_1 when 2 then p.price_2 when 3 then p.price_3 when 4 then p.price_4 else p.price_5 end
    group by k order by count(*) desc, k limit 1;
    v_src := 'general';
    if to_regclass('public.erp_price_rules') is not null and to_regclass('public.erp_profit_settings') is not null
       and to_regprocedure('public.erp__rule_for(uuid, uuid, uuid, timestamp with time zone)') is not null
       and to_regprocedure('public.erp__point_price(public.products, integer, public.erp_price_rules, integer, text)') is not null then
      select s.rounding_step, s.rounding_dir into v_step, v_dir from public.erp_profit_settings s where s.store_id = o.store_id;
      v_step := coalesce(v_step, 0);
      v_dir := coalesce(v_dir, 'nearest');
      select k, count(*) into v_pt_level, v_pt_hit
      from public.order_items oi join public.products p on p.id = oi.product_id
      cross join generate_series(1, 5) as k
      where oi.order_id = o.id
        and oi.price = public.erp__point_price(p, k, public.erp__rule_for(o.store_id, v_point, p.id, o.created_at), v_step, v_dir)
      group by k order by count(*) desc, k limit 1;
      if coalesce(v_pt_hit, 0) > coalesce(v_level_hit, 0) then
        v_level := v_pt_level;
        v_level_hit := v_pt_hit;
        v_src := 'punto';
      end if;
    end if;
    if v_level is null or v_level_hit * 2 < v_lines then
      raise exception 'Falta el precio del %: los precios de % no salen de una lista (solo % de % líneas coinciden con Precio 1 a 5), así que se escribieron a mano. Escribe en v_precio a cuánto va (por ejemplo: v_precio := 40000;) y córrelo otra vez. Del % [N.º %]: %. El % iba a %. No se cambió nada.',
        v_agregar_ref, v_doc, coalesce(v_level_hit, 0), v_lines, v_a_name, coalesce(v_a_no::text, '?'), v_opts, v_quitar_ref, to_char(v_q_price, 'FM$999G999G999');
    end if;
    if v_src = 'punto' then
      select public.erp__point_price(p, v_level, public.erp__rule_for(o.store_id, v_point, p.id, o.created_at), v_step, v_dir)
        into v_precio from public.products p where p.id = v_a_prod;
    else
      select case v_level when 1 then price_1 when 2 then price_2 when 3 then price_3 when 4 then price_4 else price_5 end
        into v_precio from public.products where id = v_a_prod;
    end if;
    if coalesce(v_precio, 0) <= 0 then
      raise exception '«%» no tiene Precio %. Escribe el precio en v_precio. Sus precios: %. No se cambió nada.', v_a_name, v_level, v_opts;
    end if;
    v_price_src := 'Precio ' || v_level || case when v_src = 'punto' then ' del punto' else '' end
                   || ' (con esa lista se vendieron ' || v_level_hit || ' de ' || v_lines || ' líneas)';
  else
    if v_precio <= 0 then raise exception 'v_precio debe ser mayor que 0.'; end if;
    v_price_src := 'escrito en v_precio';
  end if;
  if v_a_cost is not null and v_a_cost > 0 and v_precio < v_a_cost then
    v_price_src := v_price_src || ' · ¡OJO: por debajo del costo ' || to_char(v_a_cost, 'FM$999G999G999') || '!';
  end if;
  v_new_total := o.total - v_q_qty * v_q_price + v_agregar_qty * v_precio;

  -- 7. La bodega de donde salió esta venta y las unidades del YH607-3
  select to_jsonb(s) into v_os from public.erp_order_stock s where s.order_id = o.id;
  if v_os is null then raise exception 'El documento % no tiene registrado el descuento de inventario. No se cambió nada.', v_doc; end if;
  v_wh := coalesce((v_os->>'warehouse_id')::uuid, v_point);
  select w2.name into v_wh_name from public.erp_warehouses w2 where w2.id = v_wh;
  select coalesce(qty, 0) into v_avail from public.erp_stock_levels where warehouse_id = v_wh and product_id = v_a_prod;
  if coalesce(v_avail, 0) < v_agregar_qty then
    raise exception 'En % hay % unidades de «%» y se necesitan %. Registra primero el ingreso. No se cambió nada.',
      v_wh_name, coalesce(v_avail, 0), v_a_name, v_agregar_qty;
  end if;

  -- La ganancia del YH607-3 se calcula volviendo a registrar el inventario de la venta (borrar y crear):
  -- solo si esa tabla no tiene otros disparadores ni otras tablas que dependan de ella.
  if exists (select 1 from pg_trigger t where t.tgrelid = 'public.erp_order_stock'::regclass and not t.tgisinternal
             and t.tgname <> 'erp_order_stock_capture_finance') then
    raise exception 'erp_order_stock tiene otros disparadores en esta base: avísame antes de seguir. No se cambió nada.';
  end if;
  if exists (select 1 from pg_constraint c where c.contype = 'f' and c.confrelid = 'public.erp_order_stock'::regclass) then
    raise exception 'Otras tablas dependen de erp_order_stock: avísame antes de seguir. No se cambió nada.';
  end if;

  select jsonb_build_object('total', r.total, 'saldo', r.balance, 'estado', r.status) into v_before
  from public.erp_receivables r where r.order_id = o.id and r.status <> 'void' limit 1;

  -- Actuar como el dueño (kardex y auditoría quedan a su nombre).
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);

  -- 8. Las líneas (el candado de documento confirmado se apaga solo para este cambio)
  select t.tgname into v_trg from pg_trigger t
  where t.tgrelid = 'public.order_items'::regclass and not t.tgisinternal
    and t.tgfoid = 'public.prevent_confirmed_order_item_changes'::regproc;
  if v_trg is null then raise exception 'No encontré el candado de documentos confirmados. No se cambió nada.'; end if;

  execute format('alter table public.order_items disable trigger %I', v_trg);
  delete from public.order_items where order_id = o.id and product_id = v_q_prod;
  insert into public.order_items (order_id, product_id, quantity, price) values (o.id, v_a_prod, v_agregar_qty, v_precio);
  execute format('alter table public.order_items enable trigger %I', v_trg);

  -- 9. Inventario
  --    N44: vuelve a la bodega de donde salió (según el kardex de esta venta), como una devolución.
  v_left := v_q_qty;
  for w in
    select im.warehouse_id, sum(case when im.kind = 'out' then im.qty else -im.qty end)::integer as net
    from public.inventory_movements im
    where im.store_id = o.store_id and im.product_id = v_q_prod
      and (im.order_id = o.id or (im.ref_id = o.id and coalesce(im.ref_type, '') in ('order', 'sale', 'document')))
      and coalesce(im.movement_type, '') in ('sale', 'sale_return')
      and im.warehouse_id is not null
    group by im.warehouse_id
    having sum(case when im.kind = 'out' then im.qty else -im.qty end) > 0
    order by 2 desc
  loop
    exit when v_left <= 0;
    v_take := least(v_left, w.net);
    perform public.erp__move(o.store_id, w.warehouse_id, v_q_prod, v_take, 'sale_return', 'order', o.id, null,
      'Corrección ' || v_doc || ': se quitó de la remisión', 'Iba ' || v_agregar_ref || ' en lugar de ' || v_quitar_ref, true);
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then
    raise exception 'No encontré en el kardex la salida de las % unidades de «%» de %. No se cambió nada.', v_q_qty, v_q_name, v_doc;
  end if;
  --    YH607-3: sale de la misma bodega de la venta (misma función que usa la confirmación).
  perform public.erp__sale_out(o.store_id, v_wh, v_a_prod, v_agregar_qty, o.id, 'Venta ' || v_doc || ' (corrección: en lugar de ' || v_quitar_ref || ')', true);

  -- 10. Total del documento → la cartera lo sigue sola (orders_sync_receivable)
  update public.orders set total = v_new_total where id = o.id;
  if (select coalesce(sum(quantity * price), 0) from public.order_items where order_id = o.id) <> v_sum - v_q_qty * v_q_price + v_agregar_qty * v_precio then
    raise exception 'Las líneas de % no suman lo esperado después del cambio. No se cambió nada.', v_doc;
  end if;

  -- 11. Ganancia: la del N44 se va; la del YH607-3 se calcula con la regla de la base
  --     (se vuelve a registrar el inventario de la venta con los mismos datos; las demás líneas no se tocan).
  select to_jsonb(f) into v_fin_gone from public.erp_sale_finance f where f.order_id = o.id and f.product_id = v_q_prod;
  delete from public.erp_sale_finance where order_id = o.id and product_id = v_q_prod;
  delete from public.erp_order_stock where order_id = o.id;
  insert into public.erp_order_stock select * from jsonb_populate_record(null::public.erp_order_stock, v_os);
  select to_jsonb(f) into v_fin from public.erp_sale_finance f where f.order_id = o.id and f.product_id = v_a_prod;
  if v_fin is null then
    raise exception 'No se pudo calcular la ganancia del YH607-3 (%). No se cambió nada.',
      coalesce((select e.message from public.erp_finance_capture_errors e where e.order_id = o.id order by e.id desc limit 1), 'sin detalle');
  end if;

  select jsonb_build_object('total', r.total, 'saldo', r.balance, 'estado', r.status) into v_after
  from public.erp_receivables r where r.order_id = o.id and r.status <> 'void' limit 1;

  perform public.erp_audit(o.store_id, 'sale.line_replaced_script', 'orders', o.id,
    jsonb_build_object('doc', v_doc, 'receipt_no', o.receipt_no,
                       'removed', jsonb_build_object('product', v_q_name, 'qty', v_q_qty, 'price', v_q_price, 'finance', v_fin_gone),
                       'added', jsonb_build_object('product', v_a_name, 'product_no', v_a_no, 'qty', v_agregar_qty, 'price', v_precio, 'price_from', v_price_src),
                       'warehouse', v_wh_name, 'total_before', o.total, 'total_after', v_new_total,
                       'receivable_before', v_before, 'receivable_after', v_after,
                       'reason', 'En la remisión iba ' || v_agregar_ref || ' y se puso ' || v_quitar_ref || ' (corregida por script con autorización del dueño)'));

  raise notice '% · quita % × % (vuelven a %) · agrega % × % [N.º %]% a % (%) · total: % → % · cartera: % → % · costo unitario guardado del YH607-3: %',
    v_doc, v_q_qty, v_q_name, v_wh_name, v_agregar_qty, v_a_name, coalesce(v_a_no::text, '?'), case when v_a_active then '' else ' (INACTIVO)' end,
    to_char(v_precio, 'FM$999G999G999'), v_price_src,
    to_char(o.total, 'FM$999G999G999'), to_char(v_new_total, 'FM$999G999G999'), v_before, v_after, v_fin->>'unit_cost';

  if not v_aplicar then
    raise exception 'SIMULACIÓN OK (no se guardó nada): % · quita % × % · agrega % × % [N.º %] a % (%) · sus precios: % · total % → % · cartera %. Si está bien, cambia v_aplicar a true y córrelo otra vez.',
      v_doc, v_q_qty, v_q_name, v_agregar_qty, v_a_name, coalesce(v_a_no::text, '?'), to_char(v_precio, 'FM$999G999G999'), v_price_src, v_opts,
      to_char(o.total, 'FM$999G999G999'), to_char(v_new_total, 'FM$999G999G999'), v_after;
  end if;
end $$;

-- Revisión (después de guardarlo): no debe salir el N44, sí el YH607-3 con 10 unidades, y el total nuevo en el documento y en la cartera.
select m.doc_number, o.receipt_no, o.status, o.total, p.product_no, p.name as producto, oi.quantity, oi.price,
       r.total as cartera_total, r.balance as cartera_saldo
from public.orders o
join public.erp_order_meta m on m.order_id = o.id
join public.order_items oi on oi.order_id = o.id
join public.products p on p.id = oi.product_id
left join public.erp_receivables r on r.order_id = o.id and r.status <> 'void'
where m.doc_number = 'REMB-00013'
order by p.name;
