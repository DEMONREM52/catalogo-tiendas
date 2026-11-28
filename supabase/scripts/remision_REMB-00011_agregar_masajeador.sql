-- Agrega a la remisión REMB-00011 (#364, Jeferson porras, a crédito) la línea que faltó:
--   24 × MASAJEADOR DE CUELLO DE MANITOS ZP21 a $50.000 = $1.200.000
--
-- Hace lo mismo que si la línea hubiera estado al confirmar la venta:
--   1. Agrega la línea al documento (ventas, informes y liquidaciones la cuentan).
--   2. Descuenta las 24 unidades de la bodega de donde salió esta venta (kardex: «sale»).
--   3. Sube el total del documento; la cartera del cliente sube sola (respeta abonos y notas).
--   4. Guarda la ganancia de la línea con la misma regla de la base (costo y precio de referencia).
--   5. Queda en la auditoría como hecha por el dueño de la tienda.
--
-- Revisiones (si una falla, no se guarda nada y sale el motivo):
--   · el documento existe una sola vez, está confirmado y no tiene factura electrónica;
--   · el producto se encuentra por su referencia ZP21 y es UNO solo (si hay parecidos, los lista y se detiene);
--   · el producto no está ya en el documento (así no se agrega dos veces si lo corres otra vez);
--   · hay 24 unidades en la bodega de la venta.
--
-- El candado «documento confirmado no se edita» se apaga SOLO dentro de esta transacción, para
-- esta línea, y se vuelve a encender antes de terminar. Los demás controles siguen activos.
--
-- Córrelo en Supabase → SQL Editor (todo junto). Viene en SIMULACIÓN (v_aplicar := false):
-- hace todo, muestra el resultado y lo deshace. Si se ve bien, cambia a true y córrelo otra vez.

do $$
declare
  v_aplicar  boolean := false;          -- ← cambia a true para guardar
  v_doc      text    := 'REMB-00011';
  v_receipt  integer := 364;
  v_ref      text    := 'ZP21';         -- referencia del modelo (sin espacios ni guiones)
  v_qty      integer := 24;
  v_price    numeric := 50000;

  o          public.orders;
  v_owner    uuid;
  v_point    uuid;
  v_wh       uuid;
  v_wh_name  text;
  v_prod     uuid;
  v_name     text;
  v_n        integer;
  v_list     text;
  v_avail    integer;
  v_trg      text;
  v_os       jsonb;
  v_before   jsonb;
  v_after    jsonb;
  v_fin      jsonb;
begin
  -- 1. El documento
  select count(*) into v_n
  from public.orders x join public.erp_order_meta m on m.order_id = x.id
  where m.doc_number = v_doc and x.receipt_no = v_receipt;
  if v_n <> 1 then raise exception 'Encontré % documentos % con #% (debe ser 1). No se cambió nada.', v_n, v_doc, v_receipt; end if;

  select x.* into o
  from public.orders x join public.erp_order_meta m on m.order_id = x.id
  where m.doc_number = v_doc and x.receipt_no = v_receipt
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
    raise exception 'El documento % tiene factura electrónica: se corrige con nota débito, no con este script.', v_doc;
  end if;

  -- 2. El producto (por referencia, nunca solo por nombre)
  select count(*), string_agg(p.name || coalesce(' [' || p.sku || ']', '') || case when p.active then '' else ' (inactivo)' end, ' | ')
    into v_n, v_list
  from public.products p
  where p.store_id = o.store_id
    and (regexp_replace(upper(p.name), '[^A-Z0-9]', '', 'g') like '%' || v_ref || '%'
         or regexp_replace(upper(coalesce(p.sku, '')), '[^A-Z0-9]', '', 'g') like '%' || v_ref || '%');
  if v_n = 0 then
    raise exception 'No encontré ningún producto con la referencia % en la tienda. Créalo primero (con su costo) y vuelve a correr el script.', v_ref;
  elsif v_n > 1 then
    raise exception 'Hay % productos con la referencia %: %. Dime cuál es y ajusto el script.', v_n, v_ref, v_list;
  end if;
  select p.id, p.name into v_prod, v_name
  from public.products p
  where p.store_id = o.store_id
    and (regexp_replace(upper(p.name), '[^A-Z0-9]', '', 'g') like '%' || v_ref || '%'
         or regexp_replace(upper(coalesce(p.sku, '')), '[^A-Z0-9]', '', 'g') like '%' || v_ref || '%');

  if exists (select 1 from public.order_items where order_id = o.id and product_id = v_prod) then
    raise exception '«%» ya está en %: no se agrega otra vez.', v_name, v_doc;
  end if;

  -- 3. La bodega de donde salió esta venta
  select to_jsonb(s) into v_os from public.erp_order_stock s where s.order_id = o.id;
  if v_os is null then raise exception 'El documento % no tiene registrado el descuento de inventario. No se cambió nada.', v_doc; end if;
  v_wh := coalesce((v_os->>'warehouse_id')::uuid, v_point);
  select w.name into v_wh_name from public.erp_warehouses w where w.id = v_wh;
  select coalesce(qty, 0) into v_avail from public.erp_stock_levels where warehouse_id = v_wh and product_id = v_prod;
  if coalesce(v_avail, 0) < v_qty then
    raise exception 'En % hay % unidades de «%» y se necesitan %. Registra primero el ingreso.', v_wh_name, coalesce(v_avail, 0), v_name, v_qty;
  end if;

  -- La re-captura de la ganancia (paso 6) borra y vuelve a crear el registro de inventario de la venta:
  -- solo se hace si esa tabla no tiene otros disparadores ni otras tablas que dependan de ella.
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

  -- 4. La línea (el candado de documento confirmado se apaga solo para esta inserción)
  select t.tgname into v_trg from pg_trigger t
  where t.tgrelid = 'public.order_items'::regclass and not t.tgisinternal
    and t.tgfoid = 'public.prevent_confirmed_order_item_changes'::regproc;
  if v_trg is null then raise exception 'No encontré el candado de documentos confirmados. No se cambió nada.'; end if;

  execute format('alter table public.order_items disable trigger %I', v_trg);
  insert into public.order_items (order_id, product_id, quantity, price) values (o.id, v_prod, v_qty, v_price);
  execute format('alter table public.order_items enable trigger %I', v_trg);

  -- 5. Inventario: sale de la misma bodega de la venta (misma función que usa la confirmación)
  perform public.erp__sale_out(o.store_id, v_wh, v_prod, v_qty, o.id, 'Venta ' || v_doc || ' (línea agregada)', true);

  -- 6. Total del documento → la cartera lo sigue sola (orders_sync_receivable)
  update public.orders set total = total + v_qty * v_price, updated_at = now() where id = o.id;

  -- 7. Ganancia de la línea con la regla de la base: se vuelve a registrar el inventario de la venta
  --    con los mismos datos; las líneas que ya tenían su ganancia no se tocan (on conflict do nothing).
  delete from public.erp_order_stock where order_id = o.id;
  insert into public.erp_order_stock select * from jsonb_populate_record(null::public.erp_order_stock, v_os);
  select to_jsonb(f) into v_fin from public.erp_sale_finance f where f.order_id = o.id and f.product_id = v_prod;
  if v_fin is null then
    raise exception 'No se pudo calcular la ganancia de la línea (%). No se cambió nada.',
      coalesce((select e.message from public.erp_finance_capture_errors e where e.order_id = o.id order by e.id desc limit 1), 'sin detalle');
  end if;

  select jsonb_build_object('total', r.total, 'saldo', r.balance, 'estado', r.status) into v_after
  from public.erp_receivables r where r.order_id = o.id and r.status <> 'void' limit 1;

  perform public.erp_audit(o.store_id, 'sale.line_added_script', 'orders', o.id,
    jsonb_build_object('doc', v_doc, 'receipt_no', o.receipt_no, 'product', v_name, 'qty', v_qty, 'price', v_price,
                       'warehouse', v_wh_name, 'total_before', o.total, 'total_after', o.total + v_qty * v_price,
                       'receivable_before', v_before, 'receivable_after', v_after,
                       'reason', 'Línea que faltó al hacer la remisión (corregida por script con autorización del dueño)'));

  raise notice '% · % × % a $% en % · total documento: % → % · cartera: % → % · costo unitario guardado: %',
    v_doc, v_qty, v_name, to_char(v_price, 'FM999G999G999'), v_wh_name,
    to_char(o.total, 'FM999G999G999'), to_char(o.total + v_qty * v_price, 'FM999G999G999'),
    v_before, v_after, v_fin->>'unit_cost';

  if not v_aplicar then
    raise exception 'SIMULACIÓN OK (no se guardó nada): % · % × % · total % → % · cartera %. Cambia v_aplicar a true para guardarlo.',
      v_doc, v_qty, v_name, to_char(o.total, 'FM999G999G999'), to_char(o.total + v_qty * v_price, 'FM999G999G999'), v_after;
  end if;
end $$;

-- Revisión (después de guardarlo): debe salir la línea nueva, el total $9.598.000 y el saldo subido en $1.200.000.
select m.doc_number, o.receipt_no, o.status, o.total, p.name as producto, oi.quantity, oi.price,
       r.total as cartera_total, r.balance as cartera_saldo
from public.orders o
join public.erp_order_meta m on m.order_id = o.id
join public.order_items oi on oi.order_id = o.id
join public.products p on p.id = oi.product_id
left join public.erp_receivables r on r.order_id = o.id and r.status <> 'void'
where m.doc_number = 'REMB-00011' and o.receipt_no = 364
order by p.name;
