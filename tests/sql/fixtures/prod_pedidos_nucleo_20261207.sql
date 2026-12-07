-- Línea base: funciones de pedidos internos y traslados tal como están en Supabase (consulta del 07/12/2026).
-- Solo referencia para pruebas y cambios; NO es una migración para correr.

-- ===== disparador: erp_guard_transfer(erp_transfers)
CREATE TRIGGER erp_guard_transfer BEFORE INSERT OR UPDATE ON public.erp_transfers FOR EACH ROW EXECUTE FUNCTION erp_guard_transfer();

-- ===== disparador: erp_sr_after_transfer_set(erp_stock_requests)
CREATE TRIGGER erp_sr_after_transfer_set AFTER UPDATE OF transfer_id ON public.erp_stock_requests FOR EACH ROW EXECUTE FUNCTION erp_sr_after_transfer_set();

-- ===== disparador: erp_sr_fill_transfer_names(erp_stock_requests)
CREATE TRIGGER erp_sr_fill_transfer_names AFTER UPDATE OF transfer_id ON public.erp_stock_requests FOR EACH ROW EXECUTE FUNCTION erp_sr_fill_transfer_names();

-- ===== disparador: erp_sr_require_received_signature(erp_stock_requests)
CREATE TRIGGER erp_sr_require_received_signature BEFORE UPDATE OF status ON public.erp_stock_requests FOR EACH ROW EXECUTE FUNCTION erp_sr_require_received_signature();

-- ===== disparador: erp_sr_require_signatures(erp_stock_requests)
CREATE TRIGGER erp_sr_require_signatures BEFORE UPDATE OF status ON public.erp_stock_requests FOR EACH ROW EXECUTE FUNCTION erp_sr_require_signatures();

-- ===== disparador: erp_srs_fill_transfer(erp_stock_request_signatures)
CREATE TRIGGER erp_srs_fill_transfer AFTER INSERT ON public.erp_stock_request_signatures FOR EACH ROW EXECUTE FUNCTION erp_srs_fill_transfer();

-- ===== disparador: erp_srs_upper_names(erp_stock_request_signatures)
CREATE TRIGGER erp_srs_upper_names BEFORE INSERT OR UPDATE ON public.erp_stock_request_signatures FOR EACH ROW EXECUTE FUNCTION erp_upper_names();

-- ===== disparador: erp_stock_requests_push(erp_stock_requests)
CREATE TRIGGER erp_stock_requests_push AFTER INSERT OR UPDATE OF status ON public.erp_stock_requests FOR EACH ROW EXECUTE FUNCTION erp_stock_requests__push();

-- ===== disparador: erp_transfer_internal_post(erp_transfers)
CREATE TRIGGER erp_transfer_internal_post AFTER UPDATE OF status ON public.erp_transfers FOR EACH ROW EXECUTE FUNCTION erp__transfer_internal_post();

-- ===== disparador: erp_transfer_item_value(erp_transfer_items)
CREATE TRIGGER erp_transfer_item_value BEFORE INSERT ON public.erp_transfer_items FOR EACH ROW EXECUTE FUNCTION erp__transfer_item_value();

-- ===== disparador: erp_transfer_items_sync_request(erp_transfer_items)
CREATE CONSTRAINT TRIGGER erp_transfer_items_sync_request AFTER INSERT OR DELETE OR UPDATE ON public.erp_transfer_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION erp__sr_sync_from_transfer();

-- ===== disparador: erp_transfers_actor(erp_transfers)
CREATE TRIGGER erp_transfers_actor BEFORE INSERT ON public.erp_transfers FOR EACH ROW EXECUTE FUNCTION erp_set_actor_name();

-- ===== disparador: erp_transfers_as_request(erp_transfers)
CREATE CONSTRAINT TRIGGER erp_transfers_as_request AFTER INSERT ON public.erp_transfers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION erp__sr_from_transfer();

-- ===== disparador: erp_transfers_audit(erp_transfers)
CREATE TRIGGER erp_transfers_audit AFTER INSERT OR DELETE OR UPDATE ON public.erp_transfers FOR EACH ROW EXECUTE FUNCTION erp__audit_row('inventory', 'traslado', 'from_warehouse_id', 'updated_at', 'status', 'id', 'store_id');

-- ===== disparador: erp_transfers_cancel_request(erp_transfers)
CREATE CONSTRAINT TRIGGER erp_transfers_cancel_request AFTER UPDATE OF status ON public.erp_transfers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.status = 'cancelled'::text) AND (old.status IS DISTINCT FROM 'cancelled'::text))) EXECUTE FUNCTION erp__sr_cancel_from_transfer();

-- ===== disparador: erp_transfers_close_request(erp_transfers)
CREATE CONSTRAINT TRIGGER erp_transfers_close_request AFTER UPDATE OF status ON public.erp_transfers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.status = 'received'::text) AND (old.status IS DISTINCT FROM 'received'::text))) EXECUTE FUNCTION erp__sr_close_from_transfer();

-- ===== disparador: erp_transfers_upper_names(erp_transfers)
CREATE TRIGGER erp_transfers_upper_names BEFORE INSERT OR UPDATE OF carrier_name, checked_by_name ON public.erp_transfers FOR EACH ROW EXECUTE FUNCTION erp_upper_names();

-- ===== función: erp__confirm_transfer(p_transfer uuid, p_items jsonb, p_notes text, p_user uuid, p_name text)
CREATE OR REPLACE FUNCTION public.erp__confirm_transfer(p_transfer uuid, p_items jsonb, p_notes text, p_user uuid, p_name text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tr public.erp_transfers; it record; v_recv integer; v_given jsonb; v_diff_total integer := 0; v_have integer;
begin
  select * into tr from public.erp_transfers where id = p_transfer for update;
  if not found then raise exception 'Traslado no encontrado.'; end if;
  if tr.status <> 'in_transit' then raise exception 'El traslado no está en tránsito.'; end if;

  for it in select * from public.erp_transfer_items where transfer_id = p_transfer loop
    v_recv := it.qty;
    v_given := null;
    if p_items is not null and jsonb_typeof(p_items) = 'array' then
      select e into v_given from jsonb_array_elements(p_items) e where (e->>'product_id')::uuid = it.product_id limit 1;
      if v_given is not null then v_recv := (v_given->>'received_qty')::integer; end if;
    end if;
    if v_recv is null or v_recv < 0 or v_recv > it.qty + 100000 then
      raise exception 'La cantidad recibida no es válida (enviadas %).', it.qty;
    end if;

    -- Llegó de más: esas unidades salen del origen.
    if v_recv > it.qty then
      select coalesce(qty, 0) into v_have from public.erp_stock_levels where warehouse_id = tr.from_warehouse_id and product_id = it.product_id;
      if coalesce(v_have, 0) < v_recv - it.qty then
        raise exception 'Llegaron % de más de «%», pero el origen solo tiene % registradas. Haz primero un ajuste en el origen o anota lo enviado.',
          v_recv - it.qty, (select name from public.products where id = it.product_id), coalesce(v_have, 0);
      end if;
      perform public.erp__move(tr.store_id, tr.from_warehouse_id, it.product_id, -(v_recv - it.qty), 'transfer_out', 'transfer', p_transfer, null,
        'Traslado #' || tr.number || ' (llegó de más)', nullif(trim(p_notes), ''), false);
    end if;

    if v_recv > 0 then
      perform public.erp__move(tr.store_id, tr.to_warehouse_id, it.product_id, v_recv, 'transfer_in', 'transfer', p_transfer, null,
        'Traslado #' || tr.number || ' (entrada)', null, false);
    end if;
    if v_recv < it.qty then
      perform public.erp__move(tr.store_id, tr.from_warehouse_id, it.product_id, it.qty - v_recv, 'transfer_return', 'transfer', p_transfer, null,
        'Traslado #' || tr.number || ' (faltante devuelto al origen)', nullif(trim(p_notes), ''), false);
      v_diff_total := v_diff_total + (it.qty - v_recv);
    end if;
    update public.erp_transfer_items set received_qty = v_recv where id = it.id;
  end loop;

  update public.erp_transfers
  set status = 'received', received_at = now(), received_by = p_user,
      received_by_name = p_name, received_notes = nullif(trim(p_notes), '')
  where id = p_transfer;
  return v_diff_total;
end;
$function$

-- ===== función: erp__credit_state(p_customer uuid, p_amount numeric)
CREATE OR REPLACE FUNCTION public.erp__credit_state(p_customer uuid, p_amount numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c public.billing_customers;
  v_used numeric;
  v_overdue numeric;
  v_overdue_n integer;
  v_oldest date;
  v_available numeric;
  v_reason text;
begin
  select * into c from public.billing_customers where id = p_customer;
  if not found then return jsonb_build_object('found', false); end if;
  select coalesce(sum(balance), 0),
         coalesce(sum(balance) filter (where due_date < current_date), 0),
         count(*) filter (where due_date < current_date),
         min(due_date) filter (where due_date < current_date)
  into v_used, v_overdue, v_overdue_n, v_oldest
  from public.erp_receivables where customer_id = c.id and status = 'open';
  v_available := greatest(c.credit_limit - v_used, 0);
  v_reason := case
    when not c.active then 'El tercero está inactivo.'
    when not c.credit_enabled then 'Este tercero no tiene crédito activo.'
    when c.credit_blocked then 'Crédito bloqueado' || coalesce(': ' || c.credit_blocked_reason, '.')
    when v_overdue > 0 then 'Tiene ' || v_overdue_n || ' factura' || case when v_overdue_n = 1 then '' else 's' end || ' vencida' || case when v_overdue_n = 1 then '' else 's' end || '.'
    when coalesce(p_amount, 0) > v_available then 'La venta supera el cupo disponible.'
    else null end;
  return jsonb_build_object(
    'found', true, 'customer_id', c.id, 'name', c.name, 'active', c.active,
    'enabled', c.credit_enabled, 'blocked', c.credit_blocked, 'blocked_reason', c.credit_blocked_reason,
    'limit', c.credit_limit, 'days', c.credit_days, 'used', v_used, 'available', v_available,
    'overdue', v_overdue, 'overdue_count', v_overdue_n, 'oldest_overdue', v_oldest,
    'amount', coalesce(p_amount, 0), 'can_sell', v_reason is null, 'reason', v_reason,
    -- Superar cupo o vender con mora solo con permiso de créditos (nunca si está inactivo o sin crédito).
    'can_override', v_reason is not null and c.active and c.credit_enabled and public.erp_can(c.store_id, 'credit'));
end;
$function$

-- ===== función: erp__sr_access(p_store uuid, p_from uuid, p_to uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_access(p_store uuid, p_from uuid, p_to uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return public.erp__sr_access_of(public.erp__sr_perms(p_store), p_from, p_to);
end;
$function$

-- ===== función: erp__sr_access_of(p jsonb, p_from uuid, p_to uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_access_of(p jsonb, p_from uuid, p_to uuid)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select jsonb_build_object(
    'attend', ((p->>'manage')::boolean or (p->>'transfers')::boolean) and ((p->>'pt') is null or (p->>'pt')::uuid = p_to),
    'request', ((p->>'req')::boolean or (p->>'manage')::boolean) and ((p->>'pt') is null or (p->>'pt')::uuid = p_from),
    'view', (((p->>'manage')::boolean or (p->>'transfers')::boolean) and ((p->>'pt') is null or (p->>'pt')::uuid = p_to))
         or (((p->>'req')::boolean or (p->>'manage')::boolean) and ((p->>'pt') is null or (p->>'pt')::uuid = p_from))
         or ((p->>'manage')::boolean and (p->>'pt') is null)
         or ((p->>'audit')::boolean and (p->>'pt') is null));
$function$

-- ===== función: erp__sr_batch_items(p_items jsonb)
CREATE OR REPLACE FUNCTION public.erp__sr_batch_items(p_items jsonb)
 RETURNS TABLE(product_id uuid, qty integer)
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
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
end $function$

-- ===== función: erp__sr_batch_seen(p_key uuid, p_request uuid, p_kind text)
CREATE OR REPLACE FUNCTION public.erp__sr_batch_seen(p_key uuid, p_request uuid, p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o public.erp_sr_batch_ops;
begin
  if p_key is null then return null; end if;
  select * into o from public.erp_sr_batch_ops where key = p_key;
  if not found then return null; end if;
  if o.request_id <> p_request or o.kind <> p_kind or o.created_by is distinct from auth.uid() then
    raise exception 'Esa tanda ya se usó. Vuelve a abrir el pedido.';
  end if;
  return o.result || jsonb_build_object('repeated', true);
end $function$

-- ===== función: erp__sr_box_editable(r erp_stock_requests)
CREATE OR REPLACE FUNCTION public.erp__sr_box_editable(r erp_stock_requests)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select r.status in ('pending', 'preparing')
      or (r.origin = 'transfer' and r.status = 'dispatched'
          and not exists (select 1 from public.erp_sr_item_checks c where c.request_id = r.id and c.side = 'receive')
          and not exists (select 1 from public.erp_sr_box b where b.request_id = r.id and b.received_at is not null));
$function$

-- ===== función: erp__sr_box_label(b erp_sr_box)
CREATE OR REPLACE FUNCTION public.erp__sr_box_label(b erp_sr_box)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select 'Caja ' || b.number || coalesce(' «' || nullif(btrim(b.name), '') || '»', '');
$function$

-- ===== función: erp__sr_box_lines(p_request uuid, p_items jsonb)
CREATE OR REPLACE FUNCTION public.erp__sr_box_lines(p_request uuid, p_items jsonb)
 RETURNS TABLE(item_id uuid, qty integer, name text, to_send integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare e jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Elige al menos un producto.';
  end if;
  if jsonb_array_length(p_items) > 2000 then raise exception 'Demasiados productos en un solo cambio.'; end if;
  for e in select * from jsonb_array_elements(p_items) loop
    if coalesce(e ->> 'item_id', '') !~ '^[0-9a-fA-F-]{36}$' then raise exception 'Producto no válido.'; end if;
    if coalesce(e ->> 'qty', '') !~ '^\d{1,7}$' or (e ->> 'qty')::int <= 0 or (e ->> 'qty')::int > 1000000 then
      raise exception 'Escribe una cantidad válida (entera, mayor que 0).';
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(p_items) e3
              where not exists (select 1 from public.erp_stock_request_items i where i.id = (e3 ->> 'item_id')::uuid and i.request_id = p_request)) then
    raise exception 'Ese producto no está en el pedido.';
  end if;
  return query
    select i.id, sum((e2 ->> 'qty')::int)::int, coalesce(p.name, 'Producto'), coalesce(i.qty_approved, i.qty_requested)::int
      from jsonb_array_elements(p_items) e2
      join public.erp_stock_request_items i on i.id = (e2 ->> 'item_id')::uuid and i.request_id = p_request
      left join public.products p on p.id = i.product_id
     group by i.id, p.name, i.qty_approved, i.qty_requested;
end $function$

-- ===== función: erp__sr_box_lock(p_request uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_box_lock(p_request uuid)
 RETURNS erp_stock_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests;
begin
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if not coalesce((public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id) ->> 'attend')::boolean, false) then
    raise exception 'Solo quien despacha arma las cajas.';
  end if;
  if r.status not in ('pending', 'preparing') then
    raise exception 'El pedido #% ya salió: las cajas ya no se cambian.', r.number;
  end if;
  return r;
end $function$

-- ===== función: erp__sr_box_seen(p_key uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_box_seen(p_key uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when p_key is null then null else (select result || jsonb_build_object('repeated', true) from public.erp_sr_box_ops where key = p_key) end;
$function$

-- ===== función: erp__sr_box_sync_checks(r erp_stock_requests, p_items uuid[], p_on boolean)
CREATE OR REPLACE FUNCTION public.erp__sr_box_sync_checks(r erp_stock_requests, p_items uuid[], p_on boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x record; v_changed int := 0; v_n int; v_who text; v_total int; v_done int;
begin
  if r.status not in ('pending', 'preparing') or coalesce(current_setting('remhub.sr_box_no_sync', true), '') = 'on'
     or p_items is null or cardinality(p_items) = 0 then
    return 0;
  end if;
  for x in
    select i.id as item_id, coalesce(i.qty_approved, i.qty_requested) as to_send,
           coalesce((select sum(bi.qty) from public.erp_sr_box_items bi where bi.item_id = i.id), 0) as boxed
      from public.erp_stock_request_items i
     where i.request_id = r.id and i.id = any(p_items)
  loop
    if p_on and x.to_send > 0 and x.boxed >= x.to_send then
      v_who := coalesce(v_who, public.erp_actor_name(r.store_id));
      insert into public.erp_sr_item_checks (item_id, request_id, side, checked_by, checked_by_name)
      values (x.item_id, r.id, 'pack', auth.uid(), v_who)
      on conflict (item_id, side) do nothing;
      get diagnostics v_n = row_count;
      v_changed := v_changed + v_n;
    elsif not p_on and x.boxed < x.to_send then
      delete from public.erp_sr_item_checks where item_id = x.item_id and side = 'pack';
      get diagnostics v_n = row_count;
      v_changed := v_changed + v_n;
    end if;
  end loop;

  -- La lista completa queda en el chat (una vez por cada vez que se completa).
  if p_on and v_changed > 0 then
    select count(*) into v_total from public.erp_stock_request_items where request_id = r.id;
    select count(*) into v_done from public.erp_sr_item_checks c join public.erp_stock_request_items i on i.id = c.item_id
     where c.request_id = r.id and c.side = 'pack';
    if v_done = v_total and v_total > 0 then
      perform public.erp__sr_system(r.id, '📦✅ ' || v_who || ' terminó de chulear el empaque: ' || v_total || ' de ' || v_total || ' productos listos.');
    end if;
  end if;
  return v_changed;
end $function$

-- ===== función: erp__sr_box_touch(r erp_stock_requests, p_action text, p_detail jsonb)
CREATE OR REPLACE FUNCTION public.erp__sr_box_touch(r erp_stock_requests, p_action text, p_detail jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.erp_stock_requests set updated_at = now() where id = r.id;
  begin
    perform public.erp_audit(r.store_id, p_action, 'erp_stock_requests', r.id, p_detail || jsonb_build_object('number', r.number));
  exception when undefined_function then null;
  end;
end $function$

-- ===== función: erp__sr_by_link(p_token text)
CREATE OR REPLACE FUNCTION public.erp__sr_by_link(p_token text)
 RETURNS erp_stock_requests
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'El enlace no es válido.'; end if;
  select q.* into r from public.erp_sr_sign_links l join public.erp_stock_requests q on q.id = l.request_id where l.token = p_token;
  if r.id is null then raise exception 'El enlace no es válido.'; end if;
  if (select expires_at from public.erp_sr_sign_links where token = p_token) < now() and r.status in ('pending', 'preparing') then
    raise exception 'El enlace venció. Pide uno nuevo a quien te lo mandó.';
  end if;
  return r;
end $function$

-- ===== función: erp__sr_cancel_from_transfer()
CREATE OR REPLACE FUNCTION public.erp__sr_cancel_from_transfer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests; v_by text;
begin
  if new.status is distinct from 'cancelled' then return null; end if;
  begin
  v_by := coalesce((select coalesce(nullif(btrim(p.full_name), ''), u.email) from auth.users u left join public.profiles p on p.id = u.id where u.id = auth.uid()), 'alguien');
  exception when others then v_by := 'alguien';
  end;
  begin
  for r in select * from public.erp_stock_requests
            where transfer_id = new.id and status in ('pending', 'preparing', 'dispatched') for update loop
    update public.erp_stock_requests set status = 'cancelled', updated_at = now(), last_message_at = now() where id = r.id;
    begin
      update public.erp_stock_requests set closed_at = coalesce(closed_at, now()) where id = r.id;
    exception when undefined_column then null;
    end;
    insert into public.erp_stock_request_messages (request_id, store_id, user_id, user_name, kind, body)
    values (r.id, r.store_id, null, null, 'system',
            '🚫 ' || v_by || ' anuló el traslado #' || new.number || '. La mercancía volvió al inventario de quien la envió y el pedido quedó cancelado.');
    begin
      perform public.erp_audit(r.store_id, 'stock_request.cancelled_by_transfer', 'erp_stock_requests', r.id,
        jsonb_build_object('number', r.number, 'transfer', new.number, 'by', v_by));
    exception when undefined_function then null;
    end;
  end loop;
  exception when others then
    raise warning 'erp__sr_cancel_from_transfer (traslado %): %', new.number, sqlerrm;
  end;
  return null;
end $function$

-- ===== función: erp__sr_close_from_transfer()
CREATE OR REPLACE FUNCTION public.erp__sr_close_from_transfer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests; v_missing integer; v_extra integer; v_by text;
begin
  if new.status is distinct from 'received' then return null; end if;
  -- Nunca frena la recepción del traslado: si algo falla aquí, se deshace solo esta parte y queda un aviso.
  begin
  for r in select * from public.erp_stock_requests where transfer_id = new.id and status = 'dispatched' for update loop
    update public.erp_stock_request_items i
       set qty_received = x.received
      from (select ti.product_id, sum(coalesce(ti.received_qty, ti.qty))::integer as received
              from public.erp_transfer_items ti where ti.transfer_id = new.id group by ti.product_id) x
     where i.request_id = r.id and i.product_id = x.product_id and i.qty_received is null;

    select coalesce(sum(greatest(coalesce(i.qty_approved, 0) - coalesce(i.qty_received, 0), 0)), 0)::integer,
           coalesce(sum(greatest(coalesce(i.qty_received, 0) - coalesce(i.qty_approved, 0), 0)), 0)::integer
      into v_missing, v_extra from public.erp_stock_request_items i where i.request_id = r.id;

    insert into public.erp_stock_request_signatures (request_id, store_id, step, signer_name, signer_doc, signature, notes, via, user_id, signed_at)
    select r.id, r.store_id, 'received', s.signer_name, s.signer_doc, s.signature, s.notes, coalesce(s.via, 'dashboard'), s.user_id, coalesce(s.signed_at, now())
      from public.erp_transfer_signatures s
     where s.transfer_id = new.id and s.step = 'received'
       and not exists (select 1 from public.erp_stock_request_signatures x where x.request_id = r.id and x.step = 'received')
     limit 1;

    v_by := coalesce(nullif(btrim(new.received_by_name), ''),
                     (select s.signer_name from public.erp_transfer_signatures s where s.transfer_id = new.id and s.step = 'received' limit 1), 'alguien');
    update public.erp_stock_requests
       set status = 'received', updated_at = now(), last_message_at = now()
     where id = r.id;
    begin
      update public.erp_stock_requests set closed_at = coalesce(closed_at, now()) where id = r.id;
    exception when undefined_column then null;
    end;
    insert into public.erp_stock_request_messages (request_id, store_id, user_id, user_name, kind, body)
    values (r.id, r.store_id, null, null, 'system',
            '📥 ' || v_by || ' recibió el traslado #' || new.number
            || case when v_missing > 0 then ' · faltaron ' || v_missing || ' und.' else '' end
            || case when v_extra > 0 then ' · llegaron ' || v_extra || ' und. de más' else '' end
            || case when v_missing = 0 and v_extra = 0 then ' · llegó completo' else '' end
            || case when nullif(btrim(coalesce(new.received_notes, '')), '') is not null then ' · ' || btrim(new.received_notes) else '' end || '.');
    begin
      perform public.erp_audit(r.store_id, 'stock_request.received_by_transfer', 'erp_stock_requests', r.id,
        jsonb_build_object('number', r.number, 'transfer', new.number, 'units_missing', v_missing, 'units_extra', v_extra, 'by', v_by));
    exception when undefined_function then null;
    end;
  end loop;
  exception when others then
    raise warning 'erp__sr_close_from_transfer (traslado %): %', new.number, sqlerrm;
  end;
  return null;
end $function$

-- ===== función: erp__sr_from_transfer()
CREATE OR REPLACE FUNCTION public.erp__sr_from_transfer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tr public.erp_transfers; v_id uuid; v_who text; v_from text; v_refs int; v_units int;
begin
  select * into tr from public.erp_transfers where id = new.id;
  if not found or tr.status <> 'in_transit' then return null; end if;
  -- Lo creó un pedido al enviarse (o ya tiene pedido): nada que hacer.
  if exists (select 1 from public.erp_stock_requests where transfer_id = tr.id) then return null; end if;
  select count(distinct product_id), coalesce(sum(qty), 0) into v_refs, v_units from public.erp_transfer_items where transfer_id = tr.id;
  if v_refs = 0 then return null; end if;
  begin
    v_who := coalesce(public.erp_actor_name(tr.store_id), 'Alguien');
    select name into v_from from public.erp_warehouses where id = tr.from_warehouse_id;
    insert into public.erp_stock_requests (store_id, number, from_point_id, to_point_id, status, origin, transfer_id, note,
                                           requested_by_name, handled_by_name, updated_at, last_message_at)
    values (tr.store_id, public.erp__sr_next_number(tr.store_id), tr.to_warehouse_id, tr.from_warehouse_id, 'dispatched', 'transfer', tr.id,
            left('🚚 Traslado #' || tr.number || ' hecho en Inventario' || coalesce(' · ' || nullif(btrim(tr.notes), ''), ''), 500),
            v_who, v_who, now(), now())
    returning id into v_id;
    begin
      execute 'update public.erp_stock_requests set requested_by = $1, handled_by = $1 where id = $2' using auth.uid(), v_id;
    exception when undefined_column then null;
    end;
    insert into public.erp_stock_request_items (request_id, product_id, qty_requested, qty_approved, source_qty_at_request, dest_qty_at_request)
    select v_id, x.product_id, x.q, x.q,
           coalesce((select l.qty from public.erp_stock_levels l where l.warehouse_id = tr.from_warehouse_id and l.product_id = x.product_id), 0) + x.q,
           coalesce((select l.qty from public.erp_stock_levels l where l.warehouse_id = tr.to_warehouse_id and l.product_id = x.product_id), 0)
      from (select product_id, sum(qty)::int q from public.erp_transfer_items where transfer_id = tr.id group by product_id) x;
    perform public.erp__sr_system(v_id, '🚚 ' || v_who || ' hizo el traslado #' || tr.number || ' en Inventario: ' || v_refs || ' ref. · '
      || v_units || ' und. Ya salió del inventario de ' || coalesce(v_from, 'el origen') || ' y entra al confirmar el recibido. Aquí pueden armar las cajas, chulear y recibir.');
    begin
      perform public.erp_audit(tr.store_id, 'stock_request.from_transfer', 'erp_stock_requests', v_id,
        jsonb_build_object('transfer', tr.number, 'transfer_id', tr.id, 'refs', v_refs, 'units', v_units));
    exception when undefined_function then null;
    end;
  exception when others then
    -- Nunca frena el traslado: queda constancia para revisarlo.
    begin
      perform public.erp_audit(tr.store_id, 'stock_request.from_transfer_failed', 'erp_transfers', tr.id,
        jsonb_build_object('transfer', tr.number, 'error', sqlerrm));
    exception when others then null;
    end;
  end;
  return null;
end $function$

-- ===== función: erp__sr_involved(p_request uuid, p_user uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_involved(p_request uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.erp_stock_requests r, lateral (select to_jsonb(r) j) x
                 where r.id = p_request and (x.j ->> 'requested_by' = p_user::text or x.j ->> 'handled_by' = p_user::text))
      or exists (select 1 from public.erp_stock_request_messages m where m.request_id = p_request and m.user_id = p_user and m.kind = 'message');
$function$

-- ===== función: erp__sr_items_lock(r erp_stock_requests)
CREATE OR REPLACE FUNCTION public.erp__sr_items_lock(r erp_stock_requests)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when r.status not in ('pending', 'preparing') then 'El pedido ya salió o está cerrado: ya no se pueden cambiar los productos.'
    when exists (select 1 from public.erp_stock_request_signatures s where s.request_id = r.id and s.step in ('sent', 'delivered', 'received'))
      then 'Ya se firmó «Revisó»: para cambiar productos, primero hay que volver a revisar.'
  end;
$function$

-- ===== función: erp__sr_media_label(p jsonb)
CREATE OR REPLACE FUNCTION public.erp__sr_media_label(p jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  with a as (select x ->> 'type' as t, nullif(x ->> 'duration', '')::numeric as d from jsonb_array_elements(coalesce(p, '[]'::jsonb)) x),
  c as (select count(*) filter (where t = 'image') i, count(*) filter (where t = 'video') v, count(*) filter (where t = 'audio') au,
               max(d) filter (where t = 'audio') ad from a)
  select concat_ws(' · ',
    case when i = 1 then '📷 Foto' when i > 1 then '📷 ' || i || ' fotos' end,
    case when v = 1 then '🎥 Video' when v > 1 then '🎥 ' || v || ' videos' end,
    case when au >= 1 then '🎤 Audio' || case when ad is not null then ' (' || floor(ad / 60)::int || ':' || lpad((floor(ad)::int % 60)::text, 2, '0') || ')' else '' end end)
  from c;
$function$

-- ===== función: erp__sr_media_ok(p_store text, p_request text)
CREATE OR REPLACE FUNCTION public.erp__sr_media_ok(p_store text, p_request text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if coalesce(p_store, '') !~* re or coalesce(p_request, '') !~* re then return false; end if;
  return exists (select 1 from public.erp_stock_requests r where r.id = p_request::uuid and r.store_id = p_store::uuid)
    and public.erp__sr_visible(p_request::uuid);
end $function$

-- ===== función: erp__sr_move_out(p_store uuid, p_wh uuid, p_product uuid, p_qty integer, p_transfer uuid, p_note text)
CREATE OR REPLACE FUNCTION public.erp__sr_move_out(p_store uuid, p_wh uuid, p_product uuid, p_qty integer, p_transfer uuid, p_note text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_before integer; v_after integer;
begin
  if p_qty <= 0 then return null; end if;
  insert into public.erp_stock_levels (warehouse_id, product_id, store_id, qty)
  values (p_wh, p_product, p_store, 0) on conflict do nothing;
  select qty into v_before from public.erp_stock_levels where warehouse_id = p_wh and product_id = p_product for update;
  v_after := v_before - p_qty;
  update public.erp_stock_levels set qty = v_after, updated_at = now() where warehouse_id = p_wh and product_id = p_product;
  insert into public.inventory_movements
    (store_id, product_id, kind, qty, note, unit_cost, ref_type, ref_id, created_by, warehouse_id, movement_type, qty_before, qty_after, reason)
  values
    (p_store, p_product, 'out', p_qty, p_note, null, 'transfer', p_transfer, auth.uid(), p_wh, 'transfer_out', v_before, v_after,
     case when v_after < 0 then 'Pedido interno despachado sin existencias suficientes' end);
  return v_after;
end;
$function$

-- ===== función: erp__sr_next_number(p_store uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_next_number(p_store uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ begin return public.erp_next_number(p_store, 'stock_request'); end $function$

-- ===== función: erp__sr_notify_target(p_request uuid, p_user uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_notify_target(p_request uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests;
begin
  if exists (select 1 from public.erp_sr_notify where request_id = p_request) then
    return exists (select 1 from public.erp_sr_notify where request_id = p_request and user_id = p_user);
  end if;
  if public.erp__sr_involved(p_request, p_user) then return true; end if;
  select * into r from public.erp_stock_requests where id = p_request;
  -- Nadie del punto que atiende lo ha tomado: se le avisa a ese punto.
  -- Solo quienes están asignados a ese punto (no el dueño ni quienes ven todos los puntos).
  return r.id is not null and (to_jsonb(r) ->> 'handled_by') is null and exists (
    select 1 from public.store_users su, lateral (select to_jsonb(su) j) x
    where su.store_id = r.store_id and su.user_id = p_user and coalesce((x.j ->> 'active')::boolean, true)
      and (su.role = 'store_admin' or su.permissions && array['stock_requests', 'stock_requests_manage', 'transfers'])
      and (x.j ->> 'point_id' = r.to_point_id::text or (jsonb_typeof(x.j -> 'point_ids') = 'array' and (x.j -> 'point_ids') ? r.to_point_id::text)));
end $function$

-- ===== función: erp__sr_other_point(p_request uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_other_point(p_request uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.erp__scope_ok(r.store_id, r.from_point_id) and not public.erp__scope_ok(r.store_id, r.to_point_id)
              then r.to_point_id else r.from_point_id end
  from public.erp_stock_requests r where r.id = p_request;
$function$

-- ===== función: erp__sr_people(p_request uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_people(p_request uuid)
 RETURNS TABLE(user_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select m.u from public.erp_stock_requests r,
    lateral (select su.user_id u from public.store_users su where su.store_id = r.store_id
             union select s.owner_id from public.stores s where s.id = r.store_id) m
  where r.id = p_request
    and (public.erp__sr_involved(p_request, m.u) or public.erp__member_covers(r.store_id, m.u, r.from_point_id) or public.erp__member_covers(r.store_id, m.u, r.to_point_id));
$function$

-- ===== función: erp__sr_perms(p_store uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_perms(p_store uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return jsonb_build_object(
    'pt', public.erp_my_point(p_store),
    'manage', public.erp_can(p_store, 'stock_requests_manage'),
    'transfers', public.erp_can(p_store, 'transfers'),
    'req', public.erp_can(p_store, 'stock_requests'),
    'audit', public.erp_can(p_store, 'audit'));
end;
$function$

-- ===== función: erp__sr_points_locked(r erp_stock_requests)
CREATE OR REPLACE FUNCTION public.erp__sr_points_locked(r erp_stock_requests)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when r.status not in ('pending', 'preparing') then
      case when r.status = 'dispatched'
           then 'Ya va en camino: el inventario ya salió con el traslado. Para cambiar de dónde sale o para dónde va, anula el traslado y haz otro pedido.'
           else 'El pedido está cerrado.' end
    when (to_jsonb(r) ->> 'transfer_id') is not null then 'Ya tiene traslado: el inventario ya se movió.'
    when coalesce(to_jsonb(r) ->> 'origin', 'request') = 'transfer' then 'Viene de un traslado de Inventario: los lugares son los del traslado.'
  end;
$function$

-- ===== función: erp__sr_push_signature(p_request uuid, p_step text)
CREATE OR REPLACE FUNCTION public.erp__sr_push_signature(p_request uuid, p_step text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.erp_stock_requests;
  s public.erp_stock_request_signatures;
  v_has_store boolean;
  v_has_via boolean;
begin
  if to_regclass('public.erp_transfer_signatures') is null then return; end if;
  select * into r from public.erp_stock_requests where id = p_request;
  if r.transfer_id is null then return; end if;
  select * into s from public.erp_stock_request_signatures where request_id = p_request and step = p_step;
  if not found then return; end if;
  if exists (select 1 from public.erp_transfer_signatures where transfer_id = r.transfer_id and step = p_step) then return; end if;
  select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'erp_transfer_signatures' and column_name = 'store_id'),
         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'erp_transfer_signatures' and column_name = 'via')
  into v_has_store, v_has_via;
  perform set_config('remhub.sr_sig_sync', '1', true);
  execute format(
    'insert into public.erp_transfer_signatures (transfer_id, step, signer_name, signer_doc, signature, notes%s%s, signed_at)
     values ($1, $2, $3, $4, $5, $6%s%s, $9)',
    case when v_has_store then ', store_id' else '' end, case when v_has_via then ', via' else '' end,
    case when v_has_store then ', $7' else '' end, case when v_has_via then ', $8' else '' end)
  using r.transfer_id, p_step, s.signer_name, s.signer_doc, s.signature, s.notes, r.store_id, 'dashboard', s.signed_at;
  perform set_config('remhub.sr_sig_sync', '0', true);
exception when others then
  perform set_config('remhub.sr_sig_sync', '0', true);
  raise notice 'No se pudo copiar la firma al traslado: %', sqlerrm;
end;
$function$

-- ===== función: erp__sr_source_blockers(p_request uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_source_blockers(p_request uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests; v text[] := '{}'; v_units int; v_boxes int; v_signs text; v_batch int;
begin
  select * into r from public.erp_stock_requests where id = p_request;
  select coalesce(sum(bi.qty), 0), count(distinct bi.box_id) into v_units, v_boxes from public.erp_sr_box_items bi where bi.request_id = p_request;
  if v_units > 0 then
    v := v || (v_units || ' und. ya están en ' || v_boxes || case when v_boxes = 1 then ' caja' else ' cajas' end
               || ': sácalas de las cajas primero (pestaña 📦 Cajas).');
  end if;
  select string_agg(distinct case s.step when 'packed' then '«Preparó»' when 'sent' then '«Revisó»' when 'delivered' then '«En camino»'
                                         when 'received' then '«Recibió»' else '«' || s.step || '»' end, ', ')
    into v_signs from public.erp_stock_request_signatures s where s.request_id = p_request;
  if v_signs is not null then
    v := v || ('Ya firmaron ' || v_signs || ': para que salga de otro lugar, cancela este pedido y haz uno nuevo.');
  end if;
  if (to_jsonb(r) ->> 'batch_id') is not null then
    select b.number into v_batch from public.erp_sr_batches b where b.id = (to_jsonb(r) ->> 'batch_id')::uuid;
    v := v || ('Está en el lote #' || coalesce(v_batch::text, '?') || ' (todos salen del mismo lugar): sácalo del lote primero.');
  end if;
  return v;
end $function$

-- ===== función: erp__sr_step_label(p_step text)
CREATE OR REPLACE FUNCTION public.erp__sr_step_label(p_step text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_step when 'packed' then 'Preparó' when 'sent' then 'Revisó'
                     when 'delivered' then 'En camino (lo lleva)' when 'received' then 'Recibió' else p_step end;
$function$

-- ===== función: erp__sr_sync_from_transfer()
CREATE OR REPLACE FUNCTION public.erp__sr_sync_from_transfer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tr uuid := coalesce(new.transfer_id, old.transfer_id); tr public.erp_transfers; r public.erp_stock_requests; x record;
begin
  select * into tr from public.erp_transfers where id = v_tr;
  if not found or tr.status <> 'in_transit' then return null; end if;
  select * into r from public.erp_stock_requests where transfer_id = v_tr and origin = 'transfer' and status = 'dispatched' for update;
  if not found then return null; end if;
  begin
    for x in select product_id, sum(qty)::int q from public.erp_transfer_items where transfer_id = v_tr group by product_id loop
      if exists (select 1 from public.erp_stock_request_items where request_id = r.id and product_id = x.product_id) then
        update public.erp_stock_request_items set qty_requested = x.q, qty_approved = x.q
         where request_id = r.id and product_id = x.product_id and (qty_approved is distinct from x.q or qty_requested is distinct from x.q);
      else
        insert into public.erp_stock_request_items (request_id, product_id, qty_requested, qty_approved) values (r.id, x.product_id, x.q, x.q);
      end if;
    end loop;
    delete from public.erp_stock_request_items i
     where i.request_id = r.id and not exists (select 1 from public.erp_transfer_items ti where ti.transfer_id = v_tr and ti.product_id = i.product_id);
    update public.erp_stock_requests set updated_at = now() where id = r.id;
  exception when others then
    begin
      perform public.erp_audit(tr.store_id, 'stock_request.sync_failed', 'erp_transfers', tr.id, jsonb_build_object('transfer', tr.number, 'error', sqlerrm));
    exception when others then null;
    end;
  end;
  return null;
end $function$

-- ===== función: erp__sr_system(p_request uuid, p_body text)
CREATE OR REPLACE FUNCTION public.erp__sr_system(p_request uuid, p_body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests;
begin
  select * into r from public.erp_stock_requests where id = p_request;
  insert into public.erp_stock_request_messages (request_id, store_id, user_id, user_name, kind, body)
  values (p_request, r.store_id, auth.uid(), public.erp_actor_name(r.store_id), 'system', left(p_body, 2000));
  update public.erp_stock_requests set last_message_at = now(), updated_at = now() where id = p_request;
end;
$function$

-- ===== función: erp__sr_visible(p_request uuid)
CREATE OR REPLACE FUNCTION public.erp__sr_visible(p_request uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.erp_stock_requests r
    where r.id = p_request and public.erp__is_store_member(r.store_id)
      and (public.erp__scope_ok(r.store_id, r.from_point_id) or public.erp__scope_ok(r.store_id, r.to_point_id))
  );
$function$

-- ===== función: erp__transfer_by_token(p_token text)
CREATE OR REPLACE FUNCTION public.erp__transfer_by_token(p_token text)
 RETURNS erp_transfers
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tr public.erp_transfers;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'El enlace no es válido.'; end if;
  select * into tr from public.erp_transfers where track_token = p_token;
  if not found then raise exception 'El enlace no es válido.'; end if;
  return tr;
end;
$function$

-- ===== función: erp__transfer_internal_post()
CREATE OR REPLACE FUNCTION public.erp__transfer_internal_post()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_to public.erp_internal_points;
  v_from public.erp_internal_points;
  it record;
  v_val numeric := 0;
  v_cost numeric := 0;
  v_missing integer := 0;
  v_unit numeric;
  v_recv integer;
  v_before integer;
  v_avg numeric;
  v_term integer;
  v_note text;
begin
  if new.status <> 'received' or old.status = 'received' then return null; end if;
  v_to := public.erp__internal_point(new.store_id, new.to_warehouse_id);
  v_from := public.erp__internal_point(new.store_id, new.from_warehouse_id);
  if v_to.point_id is null and v_from.point_id is null then return null; end if;

  for it in select * from public.erp_transfer_items where transfer_id = new.id loop
    v_recv := coalesce(it.received_qty, it.qty);
    if v_recv <= 0 then continue; end if;
    v_unit := coalesce(it.internal_price,
      case when v_from.point_id is not null then
        (select c.avg_cost from public.erp_point_costs c where c.point_id = new.from_warehouse_id and c.product_id = it.product_id and c.avg_cost > 0) end,
      public.erp__internal_unit(new.store_id, coalesce(v_to.point_id, v_from.point_id), it.product_id));
    if v_unit is null then v_missing := v_missing + 1; continue; end if;
    v_val := v_val + v_recv * v_unit;
    v_cost := v_cost + v_recv * coalesce(it.unit_cost, 0);

    if v_to.point_id is not null then
      -- Costo propio del punto: promedio entre lo que tenía y lo que llega.
      select coalesce(l.qty, 0) into v_before from public.erp_stock_levels l
      where l.warehouse_id = new.to_warehouse_id and l.product_id = it.product_id;
      v_before := greatest(coalesce(v_before, 0) - v_recv, 0);
      select c.avg_cost into v_avg from public.erp_point_costs c where c.point_id = new.to_warehouse_id and c.product_id = it.product_id;
      insert into public.erp_point_costs as c (point_id, product_id, store_id, avg_cost)
      values (new.to_warehouse_id, it.product_id, new.store_id, v_unit)
      on conflict (point_id, product_id) do update
        set avg_cost = round((v_before * coalesce(v_avg, v_unit) + v_recv * v_unit) / (v_before + v_recv), 4), updated_at = now();
    end if;
  end loop;

  v_val := round(v_val, 2);
  if v_val <= 0 then return null; end if;
  v_note := 'Traslado #' || new.number || case when v_missing > 0 then ' · ' || v_missing || ' producto(s) sin costo no se cobraron' else '' end;

  if v_from.point_id is not null then
    insert into public.erp_internal_docs (store_id, point_id, creditor_id, number, kind, sign, amount, cost_amount, transfer_id, note, created_by, created_by_name)
    values (new.store_id, new.from_warehouse_id, case when v_to.point_id is null then new.to_warehouse_id else public.erp__internal_default_creditor(new.store_id) end, public.erp_next_number(new.store_id, 'internal_doc'),
            case when v_to.point_id is null then 'return' else 'transfer_out' end, -1, v_val, round(v_cost, 2), new.id, v_note, auth.uid(),
            coalesce(new.received_by_name, 'Sistema'))
    on conflict do nothing;
  end if;
  if v_to.point_id is not null then
    v_term := coalesce(v_to.term_days, (public.erp__internal_settings(new.store_id)).default_term_days);
    insert into public.erp_internal_docs (store_id, point_id, creditor_id, number, kind, sign, amount, cost_amount, due_date, transfer_id, note, created_by, created_by_name)
    values (new.store_id, new.to_warehouse_id, case when v_from.point_id is null then new.from_warehouse_id else public.erp__internal_default_creditor(new.store_id) end, public.erp_next_number(new.store_id, 'internal_doc'), 'transfer', 1, v_val, round(v_cost, 2),
            public.erp__internal_today() + v_term, new.id, v_note, auth.uid(), coalesce(new.received_by_name, 'Sistema'))
    on conflict do nothing;
  end if;
  return null;
end $function$

-- ===== función: erp__transfer_item_value()
CREATE OR REPLACE FUNCTION public.erp__transfer_item_value()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  tr public.erp_transfers;
  v_to public.erp_internal_points;
  v_from public.erp_internal_points;
  v_bal numeric;
  v_transit numeric;
begin
  select * into tr from public.erp_transfers where id = new.transfer_id;
  if not found then return new; end if;
  new.unit_cost := coalesce(new.unit_cost, (select cost_price from public.products where id = new.product_id));
  v_from := public.erp__internal_point(tr.store_id, tr.from_warehouse_id);
  v_to := public.erp__internal_point(tr.store_id, tr.to_warehouse_id);

  if v_from.point_id is not null then
    -- Sale de un punto con crédito: vale lo que a ese punto le costó.
    new.internal_price := coalesce(new.internal_price,
      (select c.avg_cost from public.erp_point_costs c where c.point_id = tr.from_warehouse_id and c.product_id = new.product_id and c.avg_cost > 0),
      public.erp__internal_unit(tr.store_id, tr.from_warehouse_id, new.product_id));
  elsif v_to.point_id is not null then
    new.internal_pct := public.erp__internal_pct(tr.store_id, tr.to_warehouse_id, new.product_id);
    new.internal_price := coalesce(new.internal_price, public.erp__internal_unit(tr.store_id, tr.to_warehouse_id, new.product_id));
  end if;

  if v_to.point_id is not null and v_to.credit_limit is not null and auth.uid() is not null
     and not public.erp_can(tr.store_id, 'internal_credit_manage') then
    v_bal := public.erp__internal_balance(tr.store_id, tr.to_warehouse_id);
    select coalesce(sum(i.qty * coalesce(i.internal_price, 0)), 0) into v_transit
    from public.erp_transfer_items i join public.erp_transfers t on t.id = i.transfer_id
    where t.store_id = tr.store_id and t.to_warehouse_id = tr.to_warehouse_id and t.status = 'in_transit';
    if v_bal + v_transit + new.qty * coalesce(new.internal_price, 0) > v_to.credit_limit then
      raise exception 'Con este traslado, % superaría su cupo con la bodega (%). Debe hoy %; pide autorización a la tienda madre.',
        (select name from public.erp_warehouses where id = tr.to_warehouse_id),
        public.erp__fmt_money(v_to.credit_limit), public.erp__fmt_money(v_bal + v_transit);
    end if;
  end if;
  return new;
end $function$

-- ===== función: erp__transfer_step_rank(p_step text)
CREATE OR REPLACE FUNCTION public.erp__transfer_step_rank(p_step text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_step when 'packed' then 1 when 'sent' then 2 when 'delivered' then 3 when 'received' then 4 end;
$function$

-- ===== función: erp_cancel_transfer(p_transfer uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.erp_cancel_transfer(p_transfer uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tr public.erp_transfers; it record;
begin
  select * into tr from public.erp_transfers where id = p_transfer for update;
  if not found then raise exception 'Traslado no encontrado.'; end if;
  if not public.erp_can(tr.store_id, 'transfers') then raise exception 'No tienes permiso para anular traslados.'; end if;
  if tr.status <> 'in_transit' then raise exception 'Solo se pueden anular traslados en tránsito.'; end if;
  for it in select * from public.erp_transfer_items where transfer_id = p_transfer loop
    perform public.erp__move(tr.store_id, tr.from_warehouse_id, it.product_id, it.qty, 'transfer_void', 'transfer', p_transfer, null,
      'Anulación traslado #' || tr.number, p_reason, false);
  end loop;
  update public.erp_transfers set status = 'cancelled', cancelled_at = now() where id = p_transfer;
  perform public.erp_audit(tr.store_id, 'transfer.cancelled', 'erp_transfers', p_transfer,
    jsonb_build_object('number', tr.number, 'reason', p_reason));
end;
$function$

-- ===== función: erp_confirm_transfer(p_transfer uuid, p_items jsonb, p_notes text)
CREATE OR REPLACE FUNCTION public.erp_confirm_transfer(p_transfer uuid, p_items jsonb, p_notes text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tr public.erp_transfers; v_name text; v_diff integer;
begin
  select * into tr from public.erp_transfers where id = p_transfer;
  if not found then raise exception 'Traslado no encontrado.'; end if;
  if not public.erp_can(tr.store_id, 'transfers') then raise exception 'No tienes permiso para recibir traslados.'; end if;

  v_name := public.erp_actor_name(tr.store_id);
  v_diff := public.erp__confirm_transfer(p_transfer, p_items, p_notes, auth.uid(), v_name);

  insert into public.erp_transfer_signatures (transfer_id, store_id, step, signer_name, notes, via, user_id)
  values (p_transfer, tr.store_id, 'received', left(v_name, 80), left(nullif(trim(p_notes), ''), 500), 'dashboard', auth.uid())
  on conflict (transfer_id, step) do nothing;

  perform public.erp_audit(tr.store_id, 'transfer.received', 'erp_transfers', p_transfer,
    jsonb_build_object('number', tr.number, 'units_missing', v_diff, 'notes', nullif(trim(p_notes), '')));
end;
$function$

-- ===== función: erp_create_transfer(p_store uuid, p_from uuid, p_to uuid, p_notes text, p_items jsonb)
CREATE OR REPLACE FUNCTION public.erp_create_transfer(p_store uuid, p_from uuid, p_to uuid, p_notes text, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_num bigint; it jsonb; v_prod uuid; v_qty integer;
begin
  if not public.erp_can(p_store, 'transfers') then raise exception 'No tienes permiso para crear traslados.'; end if;
  if p_from = p_to then raise exception 'La bodega de origen y destino deben ser distintas.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'El traslado no tiene productos.'; end if;
  if not exists (select 1 from public.erp_warehouses where id = p_to and store_id = p_store and active) then
    raise exception 'Bodega destino no válida.';
  end if;
  v_num := public.erp_next_number(p_store, 'transfer');
  insert into public.erp_transfers (store_id, number, from_warehouse_id, to_warehouse_id, notes, created_by)
  values (p_store, v_num, p_from, p_to, nullif(trim(p_notes), ''), auth.uid()) returning id into v_id;

  for it in select * from jsonb_array_elements(p_items) loop
    v_prod := (it->>'product_id')::uuid;
    v_qty := (it->>'qty')::integer;
    if v_qty is null or v_qty <= 0 then raise exception 'Cantidad inválida.'; end if;
    insert into public.erp_transfer_items (transfer_id, product_id, qty) values (v_id, v_prod, v_qty);
    perform public.erp__move(p_store, p_from, v_prod, -v_qty, 'transfer_out', 'transfer', v_id, null,
      'Traslado #' || v_num || ' (salida)', null, false);
  end loop;
  perform public.erp_audit(p_store, 'transfer.shipped', 'erp_transfers', v_id,
    jsonb_build_object('number', v_num, 'from', p_from, 'to', p_to, 'items', jsonb_array_length(p_items)));
  return v_id;
end;
$function$

-- ===== función: erp_dispatch_transfers(p_store uuid, p_from uuid, p_notes text, p_carrier text, p_checked_by text, p_plan jsonb)
CREATE OR REPLACE FUNCTION public.erp_dispatch_transfers(p_store uuid, p_from uuid, p_notes text, p_carrier text, p_checked_by text, p_plan jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ids uuid[] := '{}'; leg jsonb; it jsonb; v_to uuid; v_id uuid; v_num bigint; v_prod uuid; v_qty integer;
begin
  if not public.erp_can(p_store, 'transfers') then raise exception 'No tienes permiso para crear traslados.'; end if;
  if jsonb_typeof(p_plan) <> 'array' or jsonb_array_length(p_plan) = 0 then raise exception 'Agrega al menos un destino.'; end if;
  if not exists (select 1 from public.erp_warehouses where id = p_from and store_id = p_store and active) then
    raise exception 'Bodega origen no válida.';
  end if;

  for leg in select * from jsonb_array_elements(p_plan) loop
    v_to := (leg->>'to')::uuid;
    if v_to = p_from then raise exception 'El destino no puede ser igual al origen.'; end if;
    if not exists (select 1 from public.erp_warehouses where id = v_to and store_id = p_store and active) then
      raise exception 'Un destino no es válido.';
    end if;
    if jsonb_typeof(leg->'items') <> 'array' or jsonb_array_length(leg->'items') = 0 then
      raise exception 'Cada destino necesita al menos un producto.';
    end if;

    v_num := public.erp_next_number(p_store, 'transfer');
    insert into public.erp_transfers
      (store_id, number, from_warehouse_id, to_warehouse_id, notes, created_by, carrier_name, checked_by_name)
    values
      (p_store, v_num, p_from, v_to, nullif(trim(p_notes), ''), auth.uid(),
       nullif(trim(p_carrier), ''), nullif(trim(p_checked_by), ''))
    returning id into v_id;

    for it in select * from jsonb_array_elements(leg->'items') loop
      v_prod := (it->>'product_id')::uuid;
      v_qty := (it->>'qty')::integer;
      if v_qty is null or v_qty <= 0 then raise exception 'Cantidad inválida.'; end if;
      insert into public.erp_transfer_items (transfer_id, product_id, qty) values (v_id, v_prod, v_qty);
      perform public.erp__move(p_store, p_from, v_prod, -v_qty, 'transfer_out', 'transfer', v_id, null,
        'Traslado #' || v_num || ' (salida)', null, false);
    end loop;

    perform public.erp_audit(p_store, 'transfer.shipped', 'erp_transfers', v_id,
      jsonb_build_object('number', v_num, 'from', p_from, 'to', v_to, 'items', jsonb_array_length(leg->'items'),
        'carrier', nullif(trim(p_carrier), ''), 'checked_by', nullif(trim(p_checked_by), '')));
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end;
$function$

-- ===== función: erp_kardex(p_store uuid, p_product uuid, p_warehouse uuid, p_from timestamp with time zone, p_to timestamp with time zone)
CREATE OR REPLACE FUNCTION public.erp_kardex(p_store uuid, p_product uuid, p_warehouse uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS TABLE(id uuid, created_at timestamp with time zone, product_id uuid, product_name text, warehouse_name text, movement_type text, kind text, qty integer, qty_before integer, qty_after integer, unit_cost numeric, note text, reason text, created_by uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.erp_can(p_store, 'inventory') then raise exception 'No tienes permiso para ver el kardex.'; end if;
  return query
  select m.id, m.created_at, m.product_id, p.name, w.name, m.movement_type, m.kind, m.qty, m.qty_before, m.qty_after,
         case when public.erp_can(p_store, 'costs_view') then m.unit_cost end, m.note, m.reason, m.created_by
  from public.inventory_movements m
  join public.products p on p.id = m.product_id
  left join public.erp_warehouses w on w.id = m.warehouse_id
  where m.store_id = p_store
    and (p_product is null or m.product_id = p_product)
    and (p_warehouse is null or m.warehouse_id = p_warehouse)
    and (public.erp_my_points(p_store) is null or m.warehouse_id = any (public.erp_my_points(p_store)))
    and (p_from is null or m.created_at >= p_from)
    and (p_to is null or m.created_at <= p_to)
  order by m.created_at desc
  limit 500;
end;
$function$

-- ===== función: erp_receive_transfer(p_transfer uuid)
CREATE OR REPLACE FUNCTION public.erp_receive_transfer(p_transfer uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tr public.erp_transfers; it record;
begin
  select * into tr from public.erp_transfers where id = p_transfer for update;
  if not found then raise exception 'Traslado no encontrado.'; end if;
  if not public.erp_can(tr.store_id, 'transfers') then raise exception 'No tienes permiso para recibir traslados.'; end if;
  if tr.status <> 'in_transit' then raise exception 'El traslado no está en tránsito.'; end if;
  for it in select * from public.erp_transfer_items where transfer_id = p_transfer loop
    perform public.erp__move(tr.store_id, tr.to_warehouse_id, it.product_id, it.qty, 'transfer_in', 'transfer', p_transfer, null,
      'Traslado #' || tr.number || ' (entrada)', null, false);
  end loop;
  update public.erp_transfers set status = 'received', received_at = now(), received_by = auth.uid() where id = p_transfer;
  perform public.erp_audit(tr.store_id, 'transfer.received', 'erp_transfers', p_transfer, jsonb_build_object('number', tr.number));
end;
$function$

-- ===== función: erp_sr_receive_extra(p_request uuid, p_product uuid, p_qty integer, p_note text)
CREATE OR REPLACE FUNCTION public.erp_sr_receive_extra(p_request uuid, p_product uuid, p_qty integer, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.erp_stock_requests; tr public.erp_transfers; v_acc jsonb; v_name text; v_from text; v_have integer;
  v_who text; v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 200); v_item uuid;
begin
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  v_acc := public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id);
  if not (coalesce((v_acc ->> 'request')::boolean, false) or coalesce((v_acc ->> 'attend')::boolean, false)) then
    raise exception 'Solo quien recibe o quien atiende el pedido puede anotar lo que llegó.';
  end if;
  if r.status <> 'dispatched' or r.transfer_id is null then
    raise exception 'Solo se anota mientras el pedido va en camino (antes de confirmar el recibido).';
  end if;
  select * into tr from public.erp_transfers where id = r.transfer_id for update;
  if not found or tr.status <> 'in_transit' then
    raise exception 'El traslado de este pedido ya no está en camino.';
  end if;
  if p_qty is null or p_qty < 1 or p_qty > 100000 then raise exception 'Escribe una cantidad válida.'; end if;
  select name into v_name from public.products where id = p_product and store_id = r.store_id;
  if v_name is null then raise exception 'Ese producto no es de la tienda.'; end if;
  if exists (select 1 from public.erp_transfer_items where transfer_id = tr.id and product_id = p_product) then
    raise exception '«%» ya viene en el envío: escribe en «Llegó» cuántas llegaron (pueden ser más de las enviadas).', v_name;
  end if;

  select name into v_from from public.erp_warehouses where id = tr.from_warehouse_id;
  select coalesce(qty, 0) into v_have from public.erp_stock_levels where warehouse_id = tr.from_warehouse_id and product_id = p_product;
  if coalesce(v_have, 0) < p_qty then
    raise exception '% no tiene registradas % und. de «%» (tiene %). Pídeles que hagan primero un ajuste allá, o escríbelo en el chat.',
      coalesce(v_from, 'El origen'), p_qty, v_name, coalesce(v_have, 0);
  end if;
  v_who := public.erp_actor_name(r.store_id);

  -- Al traslado, como si hubiera salido con lo demás (el crédito interno congela su precio al insertarlo).
  insert into public.erp_transfer_items (transfer_id, product_id, qty) values (tr.id, p_product, p_qty);
  perform public.erp__move(tr.store_id, tr.from_warehouse_id, p_product, -p_qty, 'transfer_out', 'transfer', tr.id, null,
    'Traslado #' || tr.number || ' (llegó sin estar en el envío)', v_note, false);

  -- Al pedido, marcado para revisar.
  insert into public.erp_stock_request_items (request_id, product_id, qty_requested, qty_approved, source_qty_at_request, dest_qty_at_request, note)
  values (r.id, p_product, p_qty, p_qty, coalesce(v_have, 0),
          coalesce((select qty from public.erp_stock_levels where warehouse_id = r.from_point_id and product_id = p_product), 0),
          left(concat_ws(' · ', '📦 Llegó sin estar en el envío · lo anotó ' || v_who, v_note), 300))
  returning id into v_item;

  update public.erp_stock_requests set updated_at = now() where id = r.id;
  perform public.erp__sr_system(r.id, '📦 ' || v_who || ' anotó que llegó ' || p_qty || ' × ' || v_name
    || ' que NO venía en el envío. Se descuenta de ' || coalesce(v_from, 'el origen') || ' y entra al confirmar el recibido'
    || case when v_note is not null then ': ' || v_note else '' end || '. ⚠️ Revisen.');
  begin
    perform public.erp_audit(r.store_id, 'stock_request.extra_received', 'erp_stock_requests', r.id,
      jsonb_build_object('number', r.number, 'transfer', tr.number, 'product', v_name, 'product_id', p_product, 'qty', p_qty, 'note', v_note));
  exception when undefined_function then null;
  end;
  return jsonb_build_object('ok', true, 'item_id', v_item);
end $function$

-- ===== función: erp_sr_receive_extra_many(p_request uuid, p_items jsonb, p_note text, p_key uuid)
CREATE OR REPLACE FUNCTION public.erp_sr_receive_extra_many(p_request uuid, p_items jsonb, p_note text DEFAULT NULL::text, p_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$

-- ===== función: erp_sr_sign_link(p_request uuid)
CREATE OR REPLACE FUNCTION public.erp_sr_sign_link(p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests; v_acc jsonb; l public.erp_sr_sign_links; v_new boolean := false;
begin
  select * into r from public.erp_stock_requests where id = p_request;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  v_acc := public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id);
  if not (coalesce((v_acc ->> 'attend')::boolean, false) or coalesce((v_acc ->> 'request')::boolean, false)) then
    raise exception 'No puedes compartir las firmas de este pedido.';
  end if;
  if r.status in ('rejected', 'cancelled') then raise exception 'El pedido está cerrado.'; end if;
  select * into l from public.erp_sr_sign_links where request_id = r.id and expires_at > now() order by created_at desc limit 1;
  if l.token is null then
    insert into public.erp_sr_sign_links (request_id, store_id, created_by, created_by_name)
    values (r.id, r.store_id, auth.uid(), public.erp_actor_name(r.store_id)) returning * into l;
    v_new := true;
  else
    update public.erp_sr_sign_links set expires_at = now() + interval '15 days' where token = l.token returning * into l;
  end if;
  if v_new then
    perform public.erp__sr_system(r.id, '🔗 ' || public.erp_actor_name(r.store_id) || ' creó el enlace de firmas del pedido (vale 15 días).');
  end if;
  return jsonb_build_object('token', l.token, 'expires_at', l.expires_at,
    'transfer_token', (select to_jsonb(t) ->> 'track_token' from public.erp_transfers t where t.id = r.transfer_id));
end $function$

-- ===== función: erp_sr_sign_link_get(p_token text)
CREATE OR REPLACE FUNCTION public.erp_sr_sign_link_get(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests;
begin
  r := public.erp__sr_by_link(p_token);
  return jsonb_build_object(
    'number', r.number, 'status', r.status, 'priority', r.priority, 'note', r.note, 'needed_by', r.needed_by,
    'requested_by_name', r.requested_by_name, 'handled_by_name', r.handled_by_name, 'created_at', r.created_at,
    'expires_at', (select expires_at from public.erp_sr_sign_links where token = p_token),
    'store', (select jsonb_build_object('name', s.name, 'logo_url', s.logo_url) from public.stores s where s.id = r.store_id),
    'from', (select jsonb_build_object('name', w.name, 'kind', w.kind) from public.erp_warehouses w where w.id = r.from_point_id),
    'to', (select jsonb_build_object('name', w.name, 'kind', w.kind) from public.erp_warehouses w where w.id = r.to_point_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'image_url', p.image_url, 'sku', p.sku,
                         'requested', i.qty_requested, 'approved', i.qty_approved, 'received', i.qty_received, 'note', i.note) order by p.name)
                       from public.erp_stock_request_items i join public.products p on p.id = i.product_id where i.request_id = r.id), '[]'::jsonb),
    'signatures', coalesce((select jsonb_agg(jsonb_build_object('step', s.step, 'signer_name', s.signer_name, 'signer_doc', s.signer_doc,
                              'signature', s.signature, 'notes', s.notes, 'via', s.via, 'signed_at', s.signed_at) order by s.signed_at)
                            from public.erp_stock_request_signatures s where s.request_id = r.id), '[]'::jsonb),
    'transfer', (select jsonb_build_object('number', t.number, 'status', t.status, 'track_token', to_jsonb(t) ->> 'track_token')
                 from public.erp_transfers t where t.id = r.transfer_id)
  );
end $function$

-- ===== función: erp_sr_sign_link_sign(p_token text, p_step text, p_name text, p_doc text, p_signature text, p_notes text)
CREATE OR REPLACE FUNCTION public.erp_sr_sign_link_sign(p_token text, p_step text, p_name text, p_doc text, p_signature text, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests; v_name text := upper(left(btrim(coalesce(p_name, '')), 80)); v_label text;
begin
  r := public.erp__sr_by_link(p_token);
  select * into r from public.erp_stock_requests where id = r.id for update;
  if p_step not in ('packed', 'sent') then
    raise exception 'Desde aquí se firma «Preparó» y «Revisó». «En camino» y «Recibió» se firman en el seguimiento del envío.';
  end if;
  if r.status not in ('pending', 'preparing') then raise exception 'El pedido ya salió o está cerrado.'; end if;
  if exists (select 1 from public.erp_stock_request_signatures where request_id = r.id and step = p_step) then
    raise exception 'Ese paso ya está firmado.';
  end if;
  if p_step = 'sent' and not exists (select 1 from public.erp_stock_request_signatures where request_id = r.id and step = 'packed') then
    raise exception 'Primero se firma «Preparó».';
  end if;
  if char_length(v_name) < 3 then raise exception 'Escribe tu nombre completo.'; end if;
  if p_signature is null or p_signature !~ '^data:image/(png|jpeg|webp);base64,' or char_length(p_signature) > 400000 then
    raise exception 'Dibuja tu firma.';
  end if;

  insert into public.erp_stock_request_signatures (request_id, store_id, step, signer_name, signer_doc, signature, notes, via, user_id)
  values (r.id, r.store_id, p_step, v_name, left(nullif(btrim(coalesce(p_doc, '')), ''), 30), p_signature,
          left(nullif(btrim(coalesce(p_notes, '')), ''), 500), 'link', null);
  v_label := public.erp__sr_step_label(p_step);

  -- Firmar «Preparó» es empezar a preparar.
  if r.status = 'pending' then
    update public.erp_stock_requests set status = 'preparing', handled_by_name = coalesce(handled_by_name, v_name), updated_at = now() where id = r.id;
  end if;
  insert into public.erp_stock_request_messages (request_id, store_id, user_id, user_name, kind, body)
  values (r.id, r.store_id, null, null, 'system',
          '✍️ ' || v_name || ' firmó «' || v_label || '» desde el enlace' || case when nullif(btrim(coalesce(p_notes, '')), '') is not null then ': ' || btrim(p_notes) else '' end || '.');
  update public.erp_stock_requests set last_message_at = now(), updated_at = now() where id = r.id;
  perform public.erp__sr_push_signature(r.id, p_step);
  begin
    perform public.erp_audit(r.store_id, 'stock_request.signed_by_link', 'erp_stock_requests', r.id,
      jsonb_build_object('number', r.number, 'step', p_step, 'signer', v_name, 'doc', nullif(btrim(coalesce(p_doc, '')), '')));
  exception when undefined_function then null;
  end;
  return public.erp_sr_sign_link_get(p_token);
end $function$

-- ===== función: erp_stock_request_close(p_request uuid, p_action text, p_reason text)
CREATE OR REPLACE FUNCTION public.erp_stock_request_close(p_request uuid, p_action text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests; v_acc jsonb;
begin
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  v_acc := public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id);
  if r.status not in ('pending', 'preparing') then raise exception 'Solo se puede cerrar antes del despacho.'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'Escribe el motivo.'; end if;
  if p_action = 'reject' and not (v_acc->>'attend')::boolean then raise exception 'Solo quien atiende puede rechazar.'; end if;
  if p_action = 'cancel' and not (v_acc->>'request')::boolean then raise exception 'Solo quien pidió puede cancelar.'; end if;
  if p_action not in ('reject', 'cancel') then raise exception 'Acción no válida.'; end if;
  update public.erp_stock_requests set status = case when p_action = 'reject' then 'rejected' else 'cancelled' end,
         close_reason = btrim(p_reason), closed_at = now(), updated_at = now() where id = r.id;
  perform public.erp__sr_system(r.id, case when p_action = 'reject' then '⛔ Pedido rechazado por ' else '🚫 Pedido cancelado por ' end
    || public.erp_actor_name(r.store_id) || ': ' || btrim(p_reason) || '. Conversación cerrada.');
  perform public.erp_audit(r.store_id, 'stock_request.' || p_action, 'erp_stock_requests', r.id, jsonb_build_object('number', r.number, 'reason', p_reason));
end;
$function$

-- ===== función: erp_stock_request_create(p_store uuid, p_from uuid, p_to uuid, p_items jsonb, p_note text, p_priority text, p_needed_by date)
CREATE OR REPLACE FUNCTION public.erp_stock_request_create(p_store uuid, p_from uuid, p_to uuid, p_items jsonb, p_note text DEFAULT NULL::text, p_priority text DEFAULT 'normal'::text, p_needed_by date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
  v_num bigint;
  it jsonb;
  v_from public.erp_warehouses;
  v_to public.erp_warehouses;
  v_n integer := 0;
  v_units integer := 0;
begin
  if not ((public.erp__sr_access(p_store, p_from, p_to)->>'request')::boolean) then
    raise exception 'No tienes permiso para hacer pedidos desde este punto.';
  end if;
  select * into v_from from public.erp_warehouses where id = p_from and store_id = p_store and active;
  if not found then raise exception 'El punto que pide no es válido.'; end if;
  select * into v_to from public.erp_warehouses where id = p_to and store_id = p_store and active;
  if not found then raise exception 'Elige a qué punto o bodega le pides.'; end if;
  if p_from = p_to then raise exception 'No puedes pedirle a tu mismo punto.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Agrega al menos un producto.'; end if;

  v_num := public.erp_next_number(p_store, 'stock_request');
  insert into public.erp_stock_requests (store_id, number, from_point_id, to_point_id, priority, note, needed_by, requested_by, requested_by_name, last_message_at)
  values (p_store, v_num, p_from, p_to, case when p_priority = 'urgent' then 'urgent' else 'normal' end,
          nullif(btrim(coalesce(p_note, '')), ''), p_needed_by, auth.uid(), public.erp_actor_name(p_store), now())
  returning id into v_id;

  for it in select * from jsonb_array_elements(p_items) loop
    if coalesce((it->>'qty')::integer, 0) <= 0 then raise exception 'Cantidad inválida.'; end if;
    if not exists (select 1 from public.products where id = (it->>'product_id')::uuid and store_id = p_store) then
      raise exception 'Un producto no pertenece a esta tienda.';
    end if;
    insert into public.erp_stock_request_items (request_id, product_id, qty_requested, source_qty_at_request, dest_qty_at_request, note)
    values (v_id, (it->>'product_id')::uuid, (it->>'qty')::integer,
            (select coalesce(qty, 0) from public.erp_stock_levels where warehouse_id = p_to and product_id = (it->>'product_id')::uuid),
            (select coalesce(qty, 0) from public.erp_stock_levels where warehouse_id = p_from and product_id = (it->>'product_id')::uuid),
            nullif(btrim(coalesce(it->>'note', '')), ''))
    on conflict (request_id, product_id) do update set qty_requested = public.erp_stock_request_items.qty_requested + excluded.qty_requested;
    v_n := v_n + 1;
    v_units := v_units + (it->>'qty')::integer;
  end loop;

  perform public.erp__sr_system(v_id, '📦 Pedido enviado por ' || public.erp_actor_name(p_store) || ' desde ' || v_from.name || ' a ' || v_to.name
    || ': ' || v_n || ' producto' || case when v_n = 1 then '' else 's' end || ', ' || v_units || ' unidades.'
    || case when p_priority = 'urgent' then ' ⚡ URGENTE.' else '' end);
  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    insert into public.erp_stock_request_messages (request_id, store_id, user_id, user_name, point_name, body)
    values (v_id, p_store, auth.uid(), public.erp_actor_name(p_store), v_from.name, btrim(p_note));
  end if;
  insert into public.erp_stock_request_reads (request_id, user_id) values (v_id, auth.uid()) on conflict do nothing;
  perform public.erp_audit(p_store, 'stock_request.created', 'erp_stock_requests', v_id,
    jsonb_build_object('number', v_num, 'from', v_from.name, 'to', v_to.name, 'items', v_n, 'units', v_units));
  return v_id;
end;
$function$

-- ===== función: erp_stock_request_detail(p_request uuid)
CREATE OR REPLACE FUNCTION public.erp_stock_request_detail(p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests; v_acc jsonb; v jsonb;
begin
  select * into r from public.erp_stock_requests where id = p_request;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  v_acc := public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id);
  if not (v_acc->>'view')::boolean then raise exception 'No tienes acceso a este pedido.'; end if;
  select jsonb_build_object(
    'request', to_jsonb(r) || jsonb_build_object(
      'from_name', (select name from public.erp_warehouses where id = r.from_point_id),
      'to_name', (select name from public.erp_warehouses where id = r.to_point_id)),
    'access', v_acc || jsonb_build_object('chat', r.status in ('pending', 'preparing', 'dispatched') and ((v_acc->>'attend')::boolean or (v_acc->>'request')::boolean)),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'product_id', i.product_id, 'name', p.name, 'sku', p.sku, 'image_url', p.image_url,
        'qty_requested', i.qty_requested, 'qty_approved', i.qty_approved, 'qty_received', i.qty_received, 'note', i.note,
        'source_now', coalesce((select qty from public.erp_stock_levels where warehouse_id = r.to_point_id and product_id = i.product_id), 0),
        'dest_now', coalesce((select qty from public.erp_stock_levels where warehouse_id = r.from_point_id and product_id = i.product_id), 0),
        'source_at_request', i.source_qty_at_request)
      order by p.name) from public.erp_stock_request_items i join public.products p on p.id = i.product_id where i.request_id = r.id), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'user_id', m.user_id, 'user_name', m.user_name, 'point_name', m.point_name, 'kind', m.kind, 'body', m.body, 'created_at', m.created_at,
        'mine', m.user_id = auth.uid()) order by m.created_at)
      from public.erp_stock_request_messages m where m.request_id = r.id), '[]'::jsonb),
    'signatures', coalesce((select jsonb_agg(jsonb_build_object(
        'step', s.step, 'signer_name', s.signer_name, 'signer_doc', s.signer_doc, 'signature', s.signature, 'notes', s.notes,
        'via', s.via, 'signed_at', s.signed_at)) from public.erp_stock_request_signatures s where s.request_id = r.id), '[]'::jsonb),
    'me', public.erp_actor_name(r.store_id),
    'transfer', (select jsonb_build_object('id', t.id, 'number', t.number, 'status', t.status, 'track_token', to_jsonb(t)->>'track_token',
                   'carrier_name', t.carrier_name, 'checked_by_name', t.checked_by_name)
                 from public.erp_transfers t where t.id = r.transfer_id)
  ) into v;
  return v;
end;
$function$

-- ===== función: erp_stock_request_dispatch(p_request uuid, p_carrier text, p_checked_by text, p_note text)
CREATE OR REPLACE FUNCTION public.erp_stock_request_dispatch(p_request uuid, p_carrier text DEFAULT NULL::text, p_checked_by text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.erp_stock_requests; it record; v_tr uuid; v_num bigint; v_qty integer; v_units integer := 0; v_lines integer := 0;
  v_after integer; v_track text; v_negatives text := '';
begin
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if not ((public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id)->>'attend')::boolean) then
    raise exception 'Solo quien atiende el punto de origen puede despachar.';
  end if;
  if r.status not in ('pending', 'preparing') then raise exception 'Este pedido ya fue despachado o cerrado.'; end if;
  if not exists (select 1 from public.erp_warehouses where id = r.to_point_id and active) or not exists (select 1 from public.erp_warehouses where id = r.from_point_id and active) then
    raise exception 'Uno de los puntos está inactivo.';
  end if;

  v_num := public.erp_next_number(r.store_id, 'transfer');
  insert into public.erp_transfers (store_id, number, from_warehouse_id, to_warehouse_id, notes, created_by, carrier_name, checked_by_name)
  values (r.store_id, v_num, r.to_point_id, r.from_point_id,
          'Pedido interno #' || r.number || coalesce(' · ' || nullif(btrim(coalesce(p_note, '')), ''), ''), auth.uid(),
          nullif(btrim(coalesce(p_carrier, '')), ''), nullif(btrim(coalesce(p_checked_by, '')), ''))
  returning id into v_tr;

  for it in select i.*, p.name from public.erp_stock_request_items i join public.products p on p.id = i.product_id where i.request_id = r.id loop
    v_qty := coalesce(it.qty_approved, it.qty_requested);
    if v_qty <= 0 then continue; end if;
    insert into public.erp_transfer_items (transfer_id, product_id, qty) values (v_tr, it.product_id, v_qty);
    v_after := public.erp__sr_move_out(r.store_id, r.to_point_id, it.product_id, v_qty, v_tr,
      'Traslado #' || v_num || ' (pedido interno #' || r.number || ')');
    if v_after < 0 then
      v_negatives := v_negatives || chr(10) || '• ' || it.name || ': quedó en ' || v_after;
    end if;
    update public.erp_stock_request_items set qty_approved = v_qty where id = it.id;
    v_units := v_units + v_qty;
    v_lines := v_lines + 1;
  end loop;
  if v_lines = 0 then raise exception 'No hay nada para enviar: todas las cantidades están en cero. Rechaza el pedido si no se va a enviar.'; end if;
  update public.erp_stock_request_items set qty_approved = 0 where request_id = r.id and qty_approved is null;

  update public.erp_stock_requests set status = 'dispatched', transfer_id = v_tr, handled_by = coalesce(handled_by, auth.uid()),
         handled_by_name = coalesce(handled_by_name, public.erp_actor_name(r.store_id)), updated_at = now()
  where id = r.id;
  select to_jsonb(t)->>'track_token' into v_track from public.erp_transfers t where t.id = v_tr;
  perform public.erp__sr_system(r.id, '🚚 Despachado: traslado #' || v_num || ' con ' || v_lines || ' producto' || case when v_lines = 1 then '' else 's' end
    || ' y ' || v_units || ' unidades' || coalesce(' · Lleva: ' || nullif(upper(btrim(coalesce(p_carrier, ''))), ''), '')
    || coalesce(' · Revisó: ' || nullif(upper(btrim(coalesce(p_checked_by, ''))), ''), '') || '. Al llegar, confirma lo recibido.'
    || case when v_negatives <> '' then chr(10) || '⚠️ Inventario de origen en negativo:' || v_negatives else '' end);
  perform public.erp_audit(r.store_id, 'stock_request.dispatched', 'erp_stock_requests', r.id,
    jsonb_build_object('number', r.number, 'transfer', v_num, 'units', v_units, 'negative', v_negatives <> ''));
  return jsonb_build_object('transfer_id', v_tr, 'transfer_number', v_num, 'track_token', v_track);
end;
$function$

-- ===== función: erp_stock_request_prepare(p_request uuid, p_items jsonb)
CREATE OR REPLACE FUNCTION public.erp_stock_request_prepare(p_request uuid, p_items jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests; it jsonb; v_changes text := '';
begin
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if not ((public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id)->>'attend')::boolean) then
    raise exception 'Solo quien atiende el punto de origen puede preparar el pedido.';
  end if;
  if r.status not in ('pending', 'preparing') then raise exception 'El pedido ya no se puede preparar.'; end if;
  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for it in select * from jsonb_array_elements(p_items) loop
      if (it->>'qty_approved') is null or (it->>'qty_approved')::integer < 0 then raise exception 'Cantidad inválida.'; end if;
      update public.erp_stock_request_items i set qty_approved = (it->>'qty_approved')::integer
      where i.id = (it->>'item_id')::uuid and i.request_id = r.id and i.qty_approved is distinct from (it->>'qty_approved')::integer;
      if found then
        v_changes := v_changes || chr(10) || '• ' || (select p.name from public.erp_stock_request_items i join public.products p on p.id = i.product_id where i.id = (it->>'item_id')::uuid)
          || ': ' || (it->>'qty_approved') || ' und.';
      end if;
    end loop;
  end if;
  update public.erp_stock_requests set status = 'preparing', handled_by = coalesce(handled_by, auth.uid()),
         handled_by_name = coalesce(handled_by_name, public.erp_actor_name(r.store_id)), updated_at = now()
  where id = r.id;
  if r.status = 'pending' then
    perform public.erp__sr_system(r.id, '🧑‍🔧 ' || public.erp_actor_name(r.store_id) || ' tomó el pedido y lo está preparando.');
  end if;
  if v_changes <> '' then
    perform public.erp__sr_system(r.id, '✏️ Cantidades confirmadas según existencias:' || v_changes);
  end if;
end;
$function$

-- ===== función: erp_stock_request_receive(p_request uuid, p_items jsonb, p_notes text)
CREATE OR REPLACE FUNCTION public.erp_stock_request_receive(p_request uuid, p_items jsonb DEFAULT NULL::jsonb, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.erp_stock_requests; tr public.erp_transfers; it record; v_given jsonb; v_recv integer;
  v_missing integer := 0; v_extra integer := 0; v_units integer := 0; v_detail text := ''; v_after integer;
begin
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if not ((public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id)->>'request')::boolean) then
    raise exception 'Solo el punto que hizo el pedido confirma lo recibido.';
  end if;
  if r.status <> 'dispatched' or r.transfer_id is null then raise exception 'El pedido no está en camino.'; end if;
  select * into tr from public.erp_transfers where id = r.transfer_id for update;
  if tr.status <> 'in_transit' then
    update public.erp_stock_requests set status = case when tr.status = 'received' then 'received' else 'cancelled' end,
           closed_at = now(), updated_at = now(),
           close_reason = case when tr.status = 'received' then 'Recibido desde Traslados' else 'Traslado anulado' end
    where id = r.id;
    perform public.erp__sr_system(r.id, '✅ Traslado #' || tr.number || ' ya estaba ' || case when tr.status = 'received' then 'recibido' else 'anulado' end || '. Pedido cerrado.');
    return jsonb_build_object('closed', true);
  end if;

  for it in select ti.*, p.name from public.erp_transfer_items ti join public.products p on p.id = ti.product_id where ti.transfer_id = tr.id loop
    v_recv := it.qty;
    if p_items is not null and jsonb_typeof(p_items) = 'array' then
      select e into v_given from jsonb_array_elements(p_items) e where (e->>'product_id')::uuid = it.product_id limit 1;
      if v_given is not null then v_recv := (v_given->>'received_qty')::integer; end if;
    end if;
    if v_recv is null or v_recv < 0 or v_recv > 1000000 then
      raise exception 'La cantidad recibida de "%" no es válida.', it.name;
    end if;
    -- Entra al destino lo que realmente llegó.
    if v_recv > 0 then
      perform public.erp__move(tr.store_id, tr.to_warehouse_id, it.product_id, v_recv, 'transfer_in', 'transfer', tr.id, null,
        'Traslado #' || tr.number || ' (entrada · pedido interno #' || r.number || ')', null, false);
    end if;
    if v_recv < it.qty then
      -- Faltó: vuelve al origen.
      perform public.erp__move(tr.store_id, tr.from_warehouse_id, it.product_id, it.qty - v_recv, 'transfer_return', 'transfer', tr.id, null,
        'Traslado #' || tr.number || ' (faltante devuelto al origen)', nullif(btrim(coalesce(p_notes, '')), ''), false);
      v_missing := v_missing + (it.qty - v_recv);
      v_detail := v_detail || chr(10) || '• ' || it.name || ': llegaron ' || v_recv || ' de ' || it.qty || ' (faltan ' || (it.qty - v_recv) || ')';
    elsif v_recv > it.qty then
      -- Llegó de más: el origen descuenta la diferencia (puede quedar en 0 o negativo).
      v_after := public.erp__sr_move_out(tr.store_id, tr.from_warehouse_id, it.product_id, v_recv - it.qty, tr.id,
        'Traslado #' || tr.number || ' (enviaron ' || (v_recv - it.qty) || ' de más · pedido interno #' || r.number || ')');
      v_extra := v_extra + (v_recv - it.qty);
      v_detail := v_detail || chr(10) || '• ' || it.name || ': llegaron ' || v_recv || ' (se enviaron ' || it.qty || ', ' || (v_recv - it.qty) || ' de más)'
        || case when v_after < 0 then ' · origen quedó en ' || v_after else '' end;
    end if;
    update public.erp_transfer_items set received_qty = v_recv where id = it.id;
    update public.erp_stock_request_items set qty_received = v_recv where request_id = r.id and product_id = it.product_id;
    v_units := v_units + v_recv;
  end loop;

  -- Primero se cierra el pedido (así el aviso automático del traslado no se duplica).
  update public.erp_stock_requests set status = 'received', closed_at = now(), updated_at = now(),
         close_reason = case when v_missing > 0 or v_extra > 0 then 'Recibido con diferencias' else 'Recibido completo' end
  where id = r.id;
  update public.erp_transfers
  set status = 'received', received_at = now(), received_by = auth.uid(),
      received_by_name = public.erp_actor_name(tr.store_id), received_notes = nullif(btrim(coalesce(p_notes, '')), '')
  where id = tr.id;
  perform public.erp__sr_system(r.id,
    case when v_missing = 0 and v_extra = 0
         then '✅ Recibido completo por ' || public.erp_actor_name(r.store_id) || ' (' || v_units || ' unidades). ¡Gracias! Conversación cerrada.'
         else '⚠️ Recibido con diferencias por ' || public.erp_actor_name(r.store_id) || ' (' || v_units || ' unidades):' || v_detail
              || case when v_missing > 0 then chr(10) || 'Lo que faltó volvió al origen.' else '' end
              || case when v_extra > 0 then chr(10) || 'Lo que llegó de más se descontó del origen.' else '' end
              || chr(10) || 'Conversación cerrada.' end
    || coalesce(chr(10) || 'Nota: ' || nullif(btrim(coalesce(p_notes, '')), ''), ''));
  perform public.erp_audit(r.store_id, 'stock_request.received', 'erp_stock_requests', r.id,
    jsonb_build_object('number', r.number, 'units', v_units, 'missing', v_missing, 'extra', v_extra));
  return jsonb_build_object('received_units', v_units, 'missing', v_missing, 'extra', v_extra);
end;
$function$

-- ===== función: erp_stock_request_sign(p_request uuid, p_step text, p_name text, p_doc text, p_signature text, p_notes text)
CREATE OR REPLACE FUNCTION public.erp_stock_request_sign(p_request uuid, p_step text, p_name text, p_doc text DEFAULT NULL::text, p_signature text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.erp_stock_requests; v_acc jsonb; v_name text := upper(btrim(coalesce(p_name, '')));
begin
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  v_acc := public.erp__sr_access(r.store_id, r.from_point_id, r.to_point_id);
  if p_step not in ('packed', 'sent', 'delivered', 'received') then raise exception 'Paso no válido.'; end if;
  if p_step in ('packed', 'sent') and not (v_acc->>'attend')::boolean then raise exception 'Este paso lo firma quien atiende el punto de origen.'; end if;
  if p_step = 'received' and not (v_acc->>'request')::boolean then raise exception 'Este paso lo firma el punto que recibe.'; end if;
  if p_step = 'delivered' and not ((v_acc->>'attend')::boolean or (v_acc->>'request')::boolean) then raise exception 'No puedes firmar este pedido.'; end if;
  if r.status in ('rejected', 'cancelled') then raise exception 'El pedido está cerrado.'; end if;
  if p_step in ('packed') and r.status not in ('pending', 'preparing', 'dispatched') then raise exception 'Ya no se puede firmar este paso.'; end if;
  if p_step = 'sent' and r.status not in ('preparing', 'dispatched') then raise exception 'Primero toma y prepara el pedido.'; end if;
  if p_step = 'delivered' and r.status not in ('dispatched', 'received') then raise exception 'Se firma cuando el pedido va en camino.'; end if;
  if p_step = 'received' and r.status not in ('dispatched', 'received') then raise exception 'Se firma al recibir la mercancía.'; end if;
  if char_length(v_name) < 3 then raise exception 'Escribe el nombre completo.'; end if;
  if p_signature is null or p_signature !~ '^data:image/(png|jpeg);base64,' or char_length(p_signature) > 400000 then
    raise exception 'Dibuja la firma.';
  end if;
  if exists (select 1 from public.erp_stock_request_signatures where request_id = r.id and step = p_step) then
    raise exception 'Este paso ya está firmado.';
  end if;
  insert into public.erp_stock_request_signatures (request_id, store_id, step, signer_name, signer_doc, signature, notes, via, user_id)
  values (r.id, r.store_id, p_step, v_name, nullif(btrim(coalesce(p_doc, '')), ''), p_signature, nullif(btrim(coalesce(p_notes, '')), ''), 'dashboard', auth.uid());
  perform public.erp__sr_system(r.id, '✍️ ' || public.erp__sr_step_label(p_step) || ': ' || v_name
    || coalesce(' · CC ' || nullif(btrim(coalesce(p_doc, '')), ''), '')
    || coalesce(chr(10) || '📝 ' || nullif(btrim(coalesce(p_notes, '')), ''), ''));
  perform public.erp__sr_push_signature(r.id, p_step);
  perform public.erp_audit(r.store_id, 'stock_request.signed', 'erp_stock_requests', r.id, jsonb_build_object('number', r.number, 'step', p_step, 'name', v_name));
end;
$function$

-- ===== función de disparador: erp__audit_row()
CREATE OR REPLACE FUNCTION public.erp__audit_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_cat text := coalesce(nullif(tg_argv[0], ''), 'config');
  v_entity text := coalesce(nullif(tg_argv[1], ''), tg_table_name);
  v_point_key text := nullif(tg_argv[2], '');
  v_skip text[] := string_to_array(coalesce(tg_argv[3], ''), ',');
  v_sensitive text[] := string_to_array(coalesce(tg_argv[4], ''), ',');
  v_id_key text := coalesce(nullif(tg_argv[5], ''), 'id');
  v_store_key text := coalesce(nullif(tg_argv[6], ''), 'store_id');
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_before jsonb;
  v_after jsonb;
  v_key text;
  v_sev text := 'info';
  v_store uuid;
  v_point uuid;
  v_id uuid;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  -- Nunca se guardan secretos: claves, tokens, contraseñas, firmas, certificados.
  for v_key in select k from jsonb_object_keys(coalesce(v_new, v_old)) k
               where k ~* '(password|secret|token|api_key|apikey|private|credential|signature|certificate|pin_hash)' loop
    v_skip := v_skip || v_key;
  end loop;
  -- Cuentas bancarias: solo los últimos 4 dígitos.
  if v_new ? 'bank_account_number' then v_new := jsonb_set(v_new, '{bank_account_number}', to_jsonb('••••' || right(coalesce(v_new ->> 'bank_account_number', ''), 4))); end if;
  if v_old ? 'bank_account_number' then v_old := jsonb_set(v_old, '{bank_account_number}', to_jsonb('••••' || right(coalesce(v_old ->> 'bank_account_number', ''), 4))); end if;
  v_row := coalesce(v_new, v_old);

  if tg_op = 'UPDATE' then
    v_before := '{}'::jsonb;
    v_after := '{}'::jsonb;
    for v_key in select jsonb_object_keys(v_new) loop
      continue when v_key = any (v_skip);
      if (v_old -> v_key) is distinct from (v_new -> v_key) then
        v_before := v_before || jsonb_build_object(v_key, v_old -> v_key);
        v_after := v_after || jsonb_build_object(v_key, v_new -> v_key);
        if v_key = any (v_sensitive) then v_sev := 'warning'; end if;
      end if;
    end loop;
    if v_after = '{}'::jsonb then return new; end if;
  elsif tg_op = 'INSERT' then
    v_after := v_new - v_skip;
  else
    v_before := v_old - v_skip;
    v_sev := 'warning';
  end if;

  begin v_store := (v_row ->> v_store_key)::uuid; exception when others then v_store := null; end;
  -- Borrado en cascada de una tienda completa: el resumen ya quedó en la cadena de plataforma
  -- (erp__audit_store_deleted); registrar cada fila apuntaría a una tienda que ya no existe.
  if tg_op = 'DELETE' and v_store is not null and not exists (select 1 from public.stores s where s.id = v_store) then
    return old;
  end if;
  begin v_id := (v_row ->> v_id_key)::uuid; exception when others then v_id := null; end;
  if v_point_key is not null then
    begin v_point := (v_row ->> v_point_key)::uuid; exception when others then v_point := null; end;
  end if;

  perform public.erp__audit_insert(v_store, v_point, v_cat, v_sev, v_entity || '.' || lower(tg_op), v_entity, v_id,
    v_before, v_after, null, '{}'::jsonb);
  return coalesce(new, old);
end;
$function$

-- ===== función de disparador: erp_guard_transfer()
CREATE OR REPLACE FUNCTION public.erp_guard_transfer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_pt uuid := public.erp_my_point(new.store_id);
begin
  if v_pt is null then return new; end if;
  if tg_op = 'INSERT' then
    perform public.erp_point_guard(new.store_id, new.from_warehouse_id);
  elsif new.status is distinct from old.status
        and v_pt not in (new.from_warehouse_id, new.to_warehouse_id) then
    raise exception 'Este traslado no pertenece a tu punto.';
  end if;
  return new;
end $function$

-- ===== función de disparador: erp_set_actor_name()
CREATE OR REPLACE FUNCTION public.erp_set_actor_name()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.created_by_name := coalesce(new.created_by_name, public.erp_actor_name(new.store_id));
  return new;
end;
$function$

-- ===== función de disparador: erp_sr_after_transfer_set()
CREATE OR REPLACE FUNCTION public.erp_sr_after_transfer_set()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s record;
begin
  if new.transfer_id is not null and new.transfer_id is distinct from old.transfer_id then
    for s in select step from public.erp_stock_request_signatures where request_id = new.id loop
      perform public.erp__sr_push_signature(new.id, s.step);
    end loop;
  end if;
  return new;
end;
$function$

-- ===== función de disparador: erp_sr_fill_transfer_names()
CREATE OR REPLACE FUNCTION public.erp_sr_fill_transfer_names()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.transfer_id is not null and new.transfer_id is distinct from old.transfer_id then
    update public.erp_transfers t
    set checked_by_name = coalesce(t.checked_by_name, (select signer_name from public.erp_stock_request_signatures where request_id = new.id and step = 'sent')),
        carrier_name = coalesce(t.carrier_name, (select signer_name from public.erp_stock_request_signatures where request_id = new.id and step = 'delivered'))
    where t.id = new.transfer_id;
  end if;
  return new;
end;
$function$

-- ===== función de disparador: erp_sr_require_received_signature()
CREATE OR REPLACE FUNCTION public.erp_sr_require_received_signature()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- Solo la confirmación hecha desde el pedido (no el cierre automático desde Traslados).
  if new.status = 'received' and old.status is distinct from 'received'
     and coalesce(new.close_reason, '') in ('Recibido completo', 'Recibido con diferencias')
     and not exists (select 1 from public.erp_stock_request_signatures where request_id = new.id and step = 'received') then
    raise exception 'Antes de confirmar lo recibido, firma "Recibió".';
  end if;
  return new;
end;
$function$

-- ===== función de disparador: erp_sr_require_signatures()
CREATE OR REPLACE FUNCTION public.erp_sr_require_signatures()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'dispatched' and old.status is distinct from 'dispatched' then
    if not exists (select 1 from public.erp_stock_request_signatures where request_id = new.id and step = 'packed') then
      raise exception 'Antes de enviar, firma "Preparó".';
    end if;
    if not exists (select 1 from public.erp_stock_request_signatures where request_id = new.id and step = 'sent') then
      raise exception 'Antes de enviar, firma "Revisó".';
    end if;
  end if;
  return new;
end;
$function$

-- ===== función de disparador: erp_srs_fill_transfer()
CREATE OR REPLACE FUNCTION public.erp_srs_fill_transfer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tr uuid;
begin
  select transfer_id into v_tr from public.erp_stock_requests where id = new.request_id;
  if v_tr is null then return new; end if;
  if new.step = 'sent' then
    update public.erp_transfers set checked_by_name = new.signer_name where id = v_tr and checked_by_name is null;
  elsif new.step = 'delivered' then
    update public.erp_transfers set carrier_name = new.signer_name where id = v_tr and carrier_name is null;
  end if;
  return new;
end;
$function$

-- ===== función de disparador: erp_stock_requests__push()
CREATE OR REPLACE FUNCTION public.erp_stock_requests__push()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'INSERT' then
    perform public.erp__push_dispatch(jsonb_build_object('type', 'request', 'id', new.id));
  elsif new.status is distinct from old.status then
    perform public.erp__push_dispatch(jsonb_build_object('type', 'status', 'id', new.id, 'status', new.status));
  end if;
  return null;
end;
$function$

-- ===== función de disparador: erp_upper_names()
CREATE OR REPLACE FUNCTION public.erp_upper_names()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
begin
  if tg_table_name = 'erp_transfers' then
    new.carrier_name := nullif(upper(btrim(coalesce(new.carrier_name, ''))), '');
    new.checked_by_name := nullif(upper(btrim(coalesce(new.checked_by_name, ''))), '');
  else
    new.signer_name := upper(btrim(coalesce(new.signer_name, '')));
  end if;
  return new;
end;
$function$

