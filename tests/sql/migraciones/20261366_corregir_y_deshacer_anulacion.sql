-- =====================================================================
-- REMHUB · Pedido interno o traslado: se corrige desde cualquiera de los dos lados, y el dueño o un
-- administrador puede deshacer una anulación
--
-- Pedido del usuario (18/12/2026): «hice un traslado desde traslados y intenté modificar en pedidos internos y
-- no me dejó… necesito que no importa si fue traslado o pedido interno que en cualquiera de los dos lados se
-- pueda modificar» y «siendo admin o dueño pueda revertir cualquier anulación».
--
--   1. «↩️ Revertir a Preparando» (erp_sr_revert_step) sirve también para los pedidos que nacieron de un traslado
--      hecho en Inventario: se anula el traslado, las unidades vuelven al origen y el pedido queda en Preparando
--      para cambiarlo y enviarlo otra vez (sale con un traslado nuevo). Sin traslado, «Cambiar datos» ya no
--      bloquea los lugares por haber nacido en Inventario (erp__sr_points_locked).
--   2. «✏️ Corregir productos» (erp_transfer_update_items), en Traslados o en el pedido en camino:
--      · como antes, quien tiene permiso de traslados mientras nadie haya firmado «Revisó» (se quita «Preparó»);
--      · el dueño o un administrador también después de «Revisó», mientras va en camino: las firmas se quedan;
--      · el pedido sigue al traslado: cantidades, productos nuevos y quitados (en un pedido normal «Pidió» se
--        conserva y lo quitado queda en 0), se quitan los chulos de las líneas cambiadas y sale de las cajas lo
--        que ya no cabe. Todo queda en el chat del pedido y en la auditoría.
--   3. Deshacer una anulación (solo dueño o administrador, con motivo y llave para no repetir):
--      · erp_transfer_unvoid(traslado): el traslado anulado vuelve a «en tránsito», las unidades salen otra vez
--        del origen (puede quedar en negativo: se avisa) y su pedido vuelve a «En camino»;
--      · erp_sr_unvoid(pedido): si se canceló porque anularon su traslado, hace lo de arriba; si se canceló o se
--        rechazó antes de salir, vuelve a «Enviado» o a «Preparando» (si alguien ya lo había tomado).
--      No se deshace la anulación de un traslado que se anuló al devolver su pedido a Preparando (ese pedido
--      siguió). Todo queda en el chat, en la auditoría y en erp_unvoids.
--   4. Al anular un traslado, el chat de su pedido dice quién lo anuló y el motivo (antes decía «alguien»).
--
-- Requiere 20261349 (origin), 20261360 (erp__store_boss) y 20261363 (revertir). Idempotente. No borra datos.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Historial de anulaciones deshechas (también es la llave para no repetir).
-- ---------------------------------------------------------------------
create table if not exists public.erp_unvoids (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  request_id uuid references public.erp_stock_requests(id) on delete set null,
  transfer_id uuid references public.erp_transfers(id) on delete set null,
  from_status text not null,
  to_status text not null,
  reason text not null,
  op_key text not null unique,
  detail jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists erp_unvoids_store on public.erp_unvoids (store_id, created_at desc);
alter table public.erp_unvoids enable row level security;
revoke all on public.erp_unvoids from anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Anular un traslado cancela su pedido: ahora con el nombre de quien lo anuló y el motivo.
--    (El motivo es el que quedó en el kardex de la anulación.)
-- ---------------------------------------------------------------------
create or replace function public.erp__sr_cancel_from_transfer()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.erp_stock_requests; v_by text; v_reason text;
begin
  if new.status is distinct from 'cancelled' then return null; end if;
  begin
    v_by := nullif(btrim(public.erp_actor_name(new.store_id)), '');
  exception when others then v_by := null;
  end;
  begin
    select nullif(btrim(m.reason), '') into v_reason
      from public.inventory_movements m
     where m.ref_type = 'transfer' and m.ref_id = new.id and m.movement_type = 'transfer_void'
     order by m.created_at desc limit 1;
  exception when others then v_reason := null;
  end;
  begin
  for r in select * from public.erp_stock_requests
            where transfer_id = new.id and status in ('pending', 'preparing', 'dispatched') for update loop
    update public.erp_stock_requests
       set status = 'cancelled', updated_at = now(), last_message_at = now(), closed_at = coalesce(closed_at, now()),
           close_reason = left('Traslado anulado' || coalesce(': ' || v_reason, ''), 300)
     where id = r.id;
    insert into public.erp_stock_request_messages (request_id, store_id, user_id, user_name, kind, body)
    values (r.id, r.store_id, null, null, 'system',
            left('🚫 ' || coalesce(v_by, 'Alguien') || ' anuló el traslado #' || new.number
            || coalesce('. Motivo: ' || v_reason, '')
            || '. La mercancía volvió al inventario de quien la envió y el pedido quedó cancelado.'
            || ' El dueño o un administrador puede deshacerlo con «↩️ Deshacer anulación».', 2000));
    begin
      perform public.erp_audit(r.store_id, 'stock_request.cancelled_by_transfer', 'erp_stock_requests', r.id,
        jsonb_build_object('number', r.number, 'transfer', new.number, 'by', v_by, 'reason', v_reason));
    exception when undefined_function then null;
    end;
  end loop;
  exception when others then
    raise warning 'erp__sr_cancel_from_transfer (traslado %): %', new.number, sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.erp__sr_cancel_from_transfer() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. «Cambiar datos»: sin traslado, un pedido que nació en Inventario ya no tiene los lugares bloqueados.
-- ---------------------------------------------------------------------
create or replace function public.erp__sr_points_locked(r public.erp_stock_requests)
returns text language sql stable security definer set search_path = public as $$
  select case
    when r.status not in ('pending', 'preparing') then
      case when r.status = 'dispatched'
           then 'Ya va en camino: el inventario ya salió con el traslado. Para cambiar de dónde sale o para dónde va, primero «↩️ Revertir a Preparando».'
           else 'El pedido está cerrado.' end
    when (to_jsonb(r) ->> 'transfer_id') is not null then 'Ya tiene traslado: el inventario ya se movió.'
  end;
$$;
revoke all on function public.erp__sr_points_locked(public.erp_stock_requests) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. Revertir un paso (igual que 20261363) + En camino → Preparando también si nació en Inventario.
-- ---------------------------------------------------------------------
create or replace function public.erp_sr_revert_step(p_request uuid, p_from text, p_reason text, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.erp_stock_requests; tr public.erp_transfers; it record; v_done public.erp_sr_reverts;
  v_topt public.erp_internal_points;
  v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 300);
  v_key text := nullif(btrim(coalesce(p_key, '')), '');
  v_who text; v_to text; v_msg text; v_neg text := ''; v_after integer;
  v_q integer; v_r integer; v_units integer := 0; v_back integer := 0; v_docs integer := 0;
  v_cur integer; v_avg numeric; v_new numeric;
  v_to_name text; v_from_name text; v_was_transfer boolean := false;
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  if v_key is null or length(v_key) > 100 then raise exception 'Falta la llave de la operación.'; end if;

  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if not public.erp__store_boss(r.store_id) then
    raise exception 'Solo el dueño o un administrador de la tienda puede revertir un pedido.';
  end if;
  -- Misma llave: ya se hizo (doble clic o se perdió la respuesta).
  select * into v_done from public.erp_sr_reverts where op_key = v_key;
  if found then
    if v_done.request_id <> r.id then raise exception 'Llave de operación repetida.'; end if;
    return jsonb_build_object('ok', true, 'repeated', true, 'status', v_done.to_status);
  end if;
  if v_reason is null then raise exception 'Escribe por qué se revierte.'; end if;
  if p_from is distinct from r.status then
    raise exception 'El pedido cambió mientras tanto: ahora está «%». Vuelve a abrirlo.', public.erp__sr_status_label(r.status);
  end if;
  v_who := public.erp_actor_name(r.store_id);
  select name into v_to_name from public.erp_warehouses where id = r.from_point_id;   -- recibe
  select name into v_from_name from public.erp_warehouses where id = r.to_point_id;   -- despacha

  if r.status = 'received' then
    ------------------------------------------------------------ Recibido → En camino
    if r.transfer_id is null then raise exception 'Este pedido no tiene traslado: no hay recibido que deshacer.'; end if;
    select * into tr from public.erp_transfers where id = r.transfer_id for update;
    if not found or tr.status <> 'received' then
      raise exception 'El traslado de este pedido no está recibido (está «%»): no se puede revertir.', coalesce(tr.status, '—');
    end if;
    v_topt := public.erp__internal_point(tr.store_id, tr.to_warehouse_id);
    v_to := 'dispatched';

    for it in select ti.*, p.name from public.erp_transfer_items ti join public.products p on p.id = ti.product_id
               where ti.transfer_id = tr.id order by p.name loop
      v_q := it.qty;
      v_r := coalesce(it.received_qty, it.qty);
      -- Costo promedio del punto: quita lo que había sumado esta entrada (si aún se puede calcular).
      if v_topt.point_id is not null and v_r > 0 and it.internal_price is not null then
        select coalesce(qty, 0) into v_cur from public.erp_stock_levels where warehouse_id = tr.to_warehouse_id and product_id = it.product_id;
        select avg_cost into v_avg from public.erp_point_costs where point_id = tr.to_warehouse_id and product_id = it.product_id;
        if v_avg is not null and coalesce(v_cur, 0) - v_r > 0 then
          v_new := round((v_cur * v_avg - v_r * it.internal_price) / (v_cur - v_r), 4);
          if v_new > 0 then
            update public.erp_point_costs set avg_cost = v_new, updated_at = now()
             where point_id = tr.to_warehouse_id and product_id = it.product_id;
          end if;
        end if;
      end if;
      -- Lo que entró al punto, sale.
      if v_r > 0 then
        v_after := public.erp__sr_revert_move(tr.store_id, tr.to_warehouse_id, it.product_id, -v_r, 'transfer_revert', tr.id,
          'Pedido interno #' || r.number || ' revertido a En camino (traslado #' || tr.number || ')', v_reason);
        if v_after < 0 then v_neg := v_neg || chr(10) || '• ' || it.name || ' en ' || coalesce(v_to_name, 'el punto') || ': quedó en ' || v_after; end if;
        v_units := v_units + v_r;
      end if;
      -- El origen vuelve a como estaba con el traslado en camino.
      if v_r <> v_q then
        v_after := public.erp__sr_revert_move(tr.store_id, tr.from_warehouse_id, it.product_id, v_r - v_q, 'transfer_revert', tr.id,
          'Pedido interno #' || r.number || ' revertido: ' || case when v_r < v_q then 'el faltante devuelto vuelve a ir en camino' else 'lo que llegó de más vuelve al origen' end,
          v_reason);
        if v_after < 0 then v_neg := v_neg || chr(10) || '• ' || it.name || ' en ' || coalesce(v_from_name, 'el origen') || ': quedó en ' || v_after; end if;
        v_back := v_back + abs(v_r - v_q);
      end if;
    end loop;

    update public.erp_transfer_items set received_qty = null where transfer_id = tr.id and received_qty is not null;
    update public.erp_stock_request_items set qty_received = null where request_id = r.id and qty_received is not null;

    update public.erp_internal_docs
       set status = 'void', voided_at = now(), voided_by = auth.uid(),
           void_reason = left('Pedido interno #' || r.number || ' revertido a En camino: ' || v_reason, 300)
     where transfer_id = tr.id and status = 'active' and kind in ('transfer', 'transfer_out', 'return');
    get diagnostics v_docs = row_count;

    update public.erp_transfers
       set status = 'in_transit', received_at = null, received_by = null, received_by_name = null, received_notes = null
     where id = tr.id;

    delete from public.erp_stock_request_signatures where request_id = r.id and step = 'received';
    if to_regclass('public.erp_transfer_signatures') is not null then
      execute 'delete from public.erp_transfer_signatures where transfer_id = $1 and step = ''received''' using tr.id;
    end if;

    perform set_config('remhub.sr_revert', 'on', true);
    update public.erp_stock_requests set status = 'dispatched', closed_at = null, close_reason = null, updated_at = now() where id = r.id;
    perform set_config('remhub.sr_revert', 'off', true);

    v_msg := 'Se deshizo lo recibido: salieron ' || v_units || ' und. de ' || coalesce(v_to_name, 'quien recibió')
      || case when v_back > 0 then '; ' || v_back || ' und. de diferencias (faltantes o de más) volvieron a como estaban en ' || coalesce(v_from_name, 'el origen') else '' end
      || '. El traslado #' || tr.number || ' vuelve a ir en camino'
      || case when v_docs > 0 then ' y su deuda se anuló (se cobra otra vez al recibir)' else '' end
      || '. Hay que volver a firmar «Recibió» y confirmar lo que llegó.';

  elsif r.status = 'dispatched' then
    ------------------------------------------------------------ En camino → Preparando
    -- Desde el 18/12/2026 también si nació de un traslado de Inventario: queda como pedido para corregirlo.
    v_was_transfer := coalesce(r.origin, 'request') = 'transfer';
    if r.transfer_id is null then raise exception 'Este pedido no tiene traslado.'; end if;
    select * into tr from public.erp_transfers where id = r.transfer_id for update;
    if not found or tr.status <> 'in_transit' then
      raise exception 'El traslado de este pedido ya no está en camino (está «%»).', coalesce(tr.status, '—');
    end if;
    if exists (select 1 from public.erp_warehouses where id = tr.from_warehouse_id and not active) then
      raise exception 'El punto que despachó está inactivo: actívalo primero.';
    end if;
    v_to := 'preparing';

    for it in select ti.* from public.erp_transfer_items ti where ti.transfer_id = tr.id loop
      perform public.erp__sr_revert_move(tr.store_id, tr.from_warehouse_id, it.product_id, it.qty, 'transfer_void', tr.id,
        'Pedido interno #' || r.number || ' revertido a Preparando (traslado #' || tr.number || ' anulado)', v_reason);
      v_units := v_units + it.qty;
    end loop;

    -- Primero se suelta el pedido: así el aviso de «traslado anulado» no lo cancela.
    update public.erp_stock_requests set transfer_id = null where id = r.id;
    update public.erp_transfers set status = 'cancelled', cancelled_at = now() where id = tr.id;
    delete from public.erp_stock_request_signatures where request_id = r.id and step in ('sent', 'delivered');
    update public.erp_stock_requests set status = 'preparing', updated_at = now() where id = r.id;

    v_msg := 'El traslado #' || tr.number || ' quedó anulado y sus ' || v_units || ' und. volvieron a ' || coalesce(v_from_name, 'quien despacha')
      || case when v_was_transfer
              then '. Era un traslado hecho en Inventario: ahora se corrige aquí como pedido (cantidades, agregar o quitar productos) y, al firmar «Preparó» y «Revisó» y enviarlo, sale con un traslado nuevo.'
              else '. Se borraron las firmas «Revisó» y «Lo lleva»: hay que firmarlas otra vez para enviar. Cantidades, chulos y cajas siguen igual.' end;

  elsif r.status = 'preparing' then
    ------------------------------------------------------------ Preparando → Enviado
    v_to := 'pending';
    update public.erp_stock_requests set status = 'pending', handled_by = null, handled_by_name = null, updated_at = now() where id = r.id;
    v_msg := 'Vuelve a «Enviado»: nadie lo está atendiendo. Cantidades, chulos y cajas siguen igual.';

  elsif r.status = 'pending' then
    raise exception 'El pedido ya está al principio («Enviado»).';
  elsif r.status in ('cancelled', 'rejected') then
    raise exception 'Un pedido % no se revierte: usa «↩️ Deshacer anulación».', lower(public.erp__sr_status_label(r.status));
  else
    raise exception 'Un pedido % no se revierte.', lower(public.erp__sr_status_label(r.status));
  end if;

  insert into public.erp_sr_reverts (store_id, request_id, from_status, to_status, reason, op_key, transfer_id, detail, created_by, created_by_name)
  values (r.store_id, r.id, r.status, v_to, v_reason, v_key, tr.id,
          jsonb_build_object('units', v_units, 'differences', v_back, 'debt_docs_voided', v_docs, 'negative', v_neg <> '',
                             'from_inventory', v_was_transfer),
          auth.uid(), v_who);

  perform public.erp__sr_system(r.id, '↩️ ' || v_who || ' revirtió el pedido de «' || public.erp__sr_status_label(r.status) || '» a «'
    || public.erp__sr_status_label(v_to) || '». Motivo: ' || v_reason || chr(10) || v_msg
    || case when v_neg <> '' then chr(10) || '⚠️ Inventario en negativo (ya se había vendido o movido):' || v_neg else '' end);
  perform public.erp_audit(r.store_id, 'stock_request.reverted', 'erp_stock_requests', r.id,
    jsonb_build_object('number', r.number, 'from', r.status, 'to', v_to, 'reason', v_reason, 'transfer', tr.number,
                       'units', v_units, 'debt_docs_voided', v_docs, 'from_inventory', v_was_transfer));
  return jsonb_build_object('ok', true, 'status', v_to, 'units', v_units, 'negative', v_neg <> '');
end;
$$;
revoke all on function public.erp_sr_revert_step(uuid, text, text, text) from public, anon;
grant execute on function public.erp_sr_revert_step(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Corregir productos de un traslado en camino (Traslados o el pedido).
-- ---------------------------------------------------------------------
create or replace function public.erp_transfer_editable(p_transfer uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with t as (
    select t.*, public.erp__store_boss(t.store_id) as boss,
           exists (select 1 from public.erp_transfer_signatures s where s.transfer_id = t.id and s.step in ('sent', 'delivered', 'received'))
           or exists (select 1 from public.erp_stock_requests q join public.erp_stock_request_signatures s on s.request_id = q.id
                       where q.transfer_id = t.id and s.step in ('sent', 'delivered', 'received')) as reviewed
      from public.erp_transfers t
     where t.id = p_transfer and (public.erp_can(t.store_id, 'transfers') or public.erp__store_boss(t.store_id))
  )
  select jsonb_build_object(
    'editable', t.status = 'in_transit' and (not t.reviewed or t.boss),
    'reviewed', t.reviewed,
    'boss', t.boss,
    'reason', case when t.status <> 'in_transit' then 'Ya no está en tránsito.'
                   when t.reviewed and not t.boss then 'Ya fue revisado: solo el dueño o un administrador puede cambiarlo.' end,
    'packed_signed', exists (select 1 from public.erp_transfer_signatures s where s.transfer_id = t.id and s.step = 'packed'))
  from t;
$$;
revoke all on function public.erp_transfer_editable(uuid) from public, anon;
grant execute on function public.erp_transfer_editable(uuid) to authenticated;

create or replace function public.erp_transfer_update_items(p_transfer uuid, p_items jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  tr public.erp_transfers;
  rq public.erp_stock_requests;
  v_has_req boolean := false;
  v_req uuid;
  it jsonb;
  v_prod uuid;
  v_qty integer;
  v_old integer;
  v_before jsonb;
  v_after jsonb;
  v_new jsonb := '{}'::jsonb;
  v_changes integer := 0;
  v_packed boolean := false;
  v_gone_n integer;
  v_boss boolean;
  v_reviewed boolean;
  v_reason text := left(btrim(coalesce(p_reason, '')), 300);
  v_who text;
  v_name text;
  v_lines text := '';
  v_boxed text := '';
  v_in_boxes integer;
  v_take integer;
  v_item public.erp_stock_request_items;
  r record;
  b record;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'Inicia sesión.'); end if;
  -- Primero el pedido y luego el traslado: el mismo orden que enviar, recibir y revertir.
  select q.id into v_req from public.erp_stock_requests q where q.transfer_id = p_transfer limit 1;
  if v_req is not null then
    select * into rq from public.erp_stock_requests where id = v_req for update;
  end if;
  select * into tr from public.erp_transfers where id = p_transfer for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'Traslado no encontrado.'); end if;
  v_has_req := rq.id is not null and rq.transfer_id = tr.id and rq.status = 'dispatched';

  v_boss := public.erp__store_boss(tr.store_id);
  if not (v_boss or public.erp_can(tr.store_id, 'transfers')) then
    return jsonb_build_object('ok', false, 'error', 'No tienes permiso para cambiar traslados.');
  end if;
  if not v_boss and to_regprocedure('public.erp_point_allowed(uuid, uuid)') is not null and not public.erp_point_allowed(tr.store_id, tr.from_warehouse_id) then
    return jsonb_build_object('ok', false, 'error', 'Solo quien envía desde ese punto puede cambiar el traslado.');
  end if;
  if tr.status <> 'in_transit' then
    return jsonb_build_object('ok', false, 'error', case when tr.status = 'received'
      then 'Ya se recibió. Para corregirlo, el dueño o un administrador primero revierte el pedido a «En camino».'
      else 'Solo se puede cambiar un traslado en tránsito.' end);
  end if;
  v_reviewed := exists (select 1 from public.erp_transfer_signatures s where s.transfer_id = p_transfer and s.step in ('sent', 'delivered', 'received'))
             or (v_has_req and exists (select 1 from public.erp_stock_request_signatures s where s.request_id = rq.id and s.step in ('sent', 'delivered', 'received')));
  if v_reviewed and not v_boss then
    return jsonb_build_object('ok', false, 'error', 'Este traslado ya fue revisado: solo el dueño o un administrador puede cambiarlo.');
  end if;
  if char_length(v_reason) < 3 then return jsonb_build_object('ok', false, 'error', 'Escribe el motivo del cambio.'); end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'El traslado debe tener al menos un producto. Para quitarlo todo, anúlalo.');
  end if;

  -- Lista nueva (sumando repetidos) y validación.
  for it in select * from jsonb_array_elements(p_items) loop
    v_prod := (it->>'product_id')::uuid;
    v_qty := (it->>'qty')::integer;
    if v_prod is null or v_qty is null or v_qty < 0 or v_qty > 1000000 then return jsonb_build_object('ok', false, 'error', 'Hay una cantidad no válida.'); end if;
    if not exists (select 1 from public.products where id = v_prod and store_id = tr.store_id) then
      return jsonb_build_object('ok', false, 'error', 'Un producto no es de esta tienda.');
    end if;
    v_new := jsonb_set(v_new, array[v_prod::text], to_jsonb(coalesce((v_new->>v_prod::text)::int, 0) + v_qty));
  end loop;
  if not exists (select 1 from jsonb_each_text(v_new) where value::int > 0) then
    return jsonb_build_object('ok', false, 'error', 'El traslado debe tener al menos un producto. Para quitarlo todo, anúlalo.');
  end if;

  select coalesce(jsonb_object_agg(product_id::text, qty), '{}'::jsonb) into v_before from public.erp_transfer_items where transfer_id = p_transfer;

  -- Productos que bajan o se quitan: vuelven a la bodega de origen.
  for r in select i.id, i.product_id, i.qty, p.name from public.erp_transfer_items i join public.products p on p.id = i.product_id
            where i.transfer_id = p_transfer order by p.name loop
    v_qty := coalesce((v_new->>r.product_id::text)::int, 0);
    if v_qty < r.qty then
      perform public.erp__move(tr.store_id, tr.from_warehouse_id, r.product_id, r.qty - v_qty, 'transfer_void', 'transfer', p_transfer, null,
        'Corrección traslado #' || tr.number || ' (vuelve)', v_reason, false);
      if v_qty = 0 then delete from public.erp_transfer_items where id = r.id;
      else update public.erp_transfer_items set qty = v_qty where id = r.id; end if;
      v_changes := v_changes + 1;
      v_lines := v_lines || chr(10) || '• ' || r.name || case when v_qty = 0 then ': se quitó (iban ' || r.qty || ')' else ': ' || r.qty || ' → ' || v_qty end;
    end if;
  end loop;
  -- Productos que suben o son nuevos: salen de la bodega de origen (falla si no hay unidades).
  for r in select x.key::uuid as product_id, x.value::int as qty, p.name
             from jsonb_each_text(v_new) x join public.products p on p.id = x.key::uuid
            where x.value::int > 0 order by p.name loop
    select qty into v_old from public.erp_transfer_items where transfer_id = p_transfer and product_id = r.product_id;
    if v_old is null then
      insert into public.erp_transfer_items (transfer_id, product_id, qty) values (p_transfer, r.product_id, r.qty);
      perform public.erp__move(tr.store_id, tr.from_warehouse_id, r.product_id, -r.qty, 'transfer_out', 'transfer', p_transfer, null,
        'Corrección traslado #' || tr.number || ' (sale)', v_reason, false);
      v_changes := v_changes + 1;
      v_lines := v_lines || chr(10) || '• ' || r.name || ': nuevo, ' || r.qty;
    elsif r.qty > v_old then
      update public.erp_transfer_items set qty = r.qty where transfer_id = p_transfer and product_id = r.product_id;
      perform public.erp__move(tr.store_id, tr.from_warehouse_id, r.product_id, -(r.qty - v_old), 'transfer_out', 'transfer', p_transfer, null,
        'Corrección traslado #' || tr.number || ' (sale)', v_reason, false);
      v_changes := v_changes + 1;
      v_lines := v_lines || chr(10) || '• ' || r.name || ': ' || v_old || ' → ' || r.qty;
    end if;
  end loop;

  if v_changes = 0 then return jsonb_build_object('ok', true, 'changes', 0); end if;

  -- Antes de «Revisó»: la mercancía cambió y la firma de «Preparó» ya no vale (en el traslado y en el pedido).
  -- Después de «Revisó» (solo dueño o administrador): las firmas se quedan y el cambio queda en el chat.
  if not v_reviewed then
    delete from public.erp_transfer_signatures where transfer_id = p_transfer and step = 'packed';
    get diagnostics v_gone_n = row_count;
    v_packed := v_gone_n > 0;
    if v_has_req then
      delete from public.erp_stock_request_signatures where request_id = rq.id and step = 'packed';
      get diagnostics v_gone_n = row_count;
      v_packed := v_packed or v_gone_n > 0;
    end if;
  end if;
  select coalesce(jsonb_object_agg(product_id::text, qty), '{}'::jsonb) into v_after from public.erp_transfer_items where transfer_id = p_transfer;

  -- El pedido sigue al traslado.
  if v_has_req then
    v_who := public.erp_actor_name(tr.store_id);
    for r in select k.product_id, coalesce((v_before->>k.product_id::text)::int, 0) as was, coalesce((v_after->>k.product_id::text)::int, 0) as now_qty, p.name
               from (select key::uuid as product_id from jsonb_object_keys(v_before) key
                     union select key::uuid from jsonb_object_keys(v_after) key) k
               join public.products p on p.id = k.product_id
              where coalesce((v_before->>k.product_id::text)::int, 0) <> coalesce((v_after->>k.product_id::text)::int, 0) loop
      select * into v_item from public.erp_stock_request_items where request_id = rq.id and product_id = r.product_id limit 1;
      if v_item.id is null then
        if r.now_qty > 0 then
          insert into public.erp_stock_request_items (request_id, product_id, qty_requested, qty_approved, source_qty_at_request, dest_qty_at_request, note)
          values (rq.id, r.product_id, r.now_qty, r.now_qty,
                  coalesce((select qty from public.erp_stock_levels where warehouse_id = tr.from_warehouse_id and product_id = r.product_id), 0),
                  coalesce((select qty from public.erp_stock_levels where warehouse_id = tr.to_warehouse_id and product_id = r.product_id), 0),
                  left('✏️ Agregado al corregir el traslado #' || tr.number || ' · ' || coalesce(v_who, ''), 300));
        end if;
        continue;
      end if;
      -- La línea cambió: sus chulos ya no valen.
      if to_regclass('public.erp_sr_item_checks') is not null then
        delete from public.erp_sr_item_checks where item_id = v_item.id;
      end if;
      -- Lo que ya no cabe sale de las cajas (de la última caja hacia atrás).
      if to_regclass('public.erp_sr_box_items') is not null then
        select coalesce(sum(qty), 0) into v_in_boxes from public.erp_sr_box_items where item_id = v_item.id;
        if v_in_boxes > r.now_qty then
          for b in select bi.box_id, bi.qty, x.number from public.erp_sr_box_items bi join public.erp_sr_box x on x.id = bi.box_id
                    where bi.item_id = v_item.id order by x.number desc loop
            exit when v_in_boxes <= r.now_qty;
            v_take := least(b.qty, v_in_boxes - r.now_qty);
            if v_take >= b.qty then
              delete from public.erp_sr_box_items where box_id = b.box_id and item_id = v_item.id;
            else
              update public.erp_sr_box_items set qty = qty - v_take, updated_at = clock_timestamp() where box_id = b.box_id and item_id = v_item.id;
            end if;
            v_in_boxes := v_in_boxes - v_take;
            v_boxed := v_boxed || chr(10) || '• ' || r.name || ': salieron ' || v_take || ' de la caja ' || b.number;
          end loop;
        end if;
      end if;
      if coalesce(rq.origin, 'request') = 'transfer' then
        -- Nació en Inventario: el pedido es el traslado (lo mismo hace el disparador al guardar).
        if r.now_qty = 0 then delete from public.erp_stock_request_items where id = v_item.id;
        else update public.erp_stock_request_items set qty_requested = r.now_qty, qty_approved = r.now_qty where id = v_item.id; end if;
      else
        -- Pedido normal: «Pidió» se conserva; lo quitado queda en 0.
        update public.erp_stock_request_items set qty_approved = r.now_qty where id = v_item.id;
      end if;
    end loop;

    perform public.erp__sr_system(rq.id, '✏️ ' || coalesce(v_who, 'Alguien') || ' corrigió los productos del traslado #' || tr.number
      || case when v_reviewed then ' (ya estaba revisado: lo cambió como dueño o administrador; las firmas se quedan)' else '' end
      || ':' || v_lines || chr(10) || 'Motivo: ' || v_reason
      || '. La diferencia ya se ajustó en ' || coalesce((select name from public.erp_warehouses where id = tr.from_warehouse_id), 'el origen') || '.'
      || case when v_packed then chr(10) || 'Se quitó la firma «Preparó»: hay que volver a firmarla.' else '' end
      || case when v_boxed <> '' then chr(10) || '📦 Ya no cabían en sus cajas:' || v_boxed else '' end);
  end if;

  if to_regprocedure('public.erp_audit(uuid, text, text, uuid, jsonb)') is not null then
    perform public.erp_audit(tr.store_id, 'transfer.edited', 'erp_transfers', p_transfer,
      jsonb_build_object('number', tr.number, 'before', v_before, 'after', v_after, 'reason', v_reason,
                         'packed_signature_removed', v_packed, 'after_review', v_reviewed,
                         'request', case when v_has_req then rq.number end));
  end if;
  return jsonb_build_object('ok', true, 'changes', v_changes, 'packed_signature_removed', v_packed, 'after_review', v_reviewed,
                            'request_number', case when v_has_req then rq.number end);
end $$;
revoke all on function public.erp_transfer_update_items(uuid, jsonb, text) from public, anon;
grant execute on function public.erp_transfer_update_items(uuid, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Deshacer la anulación de un traslado (y su pedido vuelve a «En camino»).
-- ---------------------------------------------------------------------
create or replace function public.erp_transfer_unvoid(p_transfer uuid, p_reason text, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  tr public.erp_transfers; q record; it record; v_done public.erp_unvoids;
  v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 300);
  v_key text := nullif(btrim(coalesce(p_key, '')), '');
  v_who text; v_from_name text; v_to_name text; v_after integer; v_neg text := ''; v_units integer := 0; v_refs integer := 0;
  v_reqs uuid[] := '{}'; v_nums text := ''; v_rev_num bigint; v_rev_status text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  if v_key is null or length(v_key) > 100 then raise exception 'Falta la llave de la operación.'; end if;
  -- Primero los pedidos y luego el traslado (mismo orden que enviar, recibir y revertir).
  perform 1 from public.erp_stock_requests where transfer_id = p_transfer order by id for update;
  select * into tr from public.erp_transfers where id = p_transfer for update;
  if not found then raise exception 'Traslado no encontrado.'; end if;
  if not public.erp__store_boss(tr.store_id) then
    raise exception 'Solo el dueño o un administrador de la tienda puede deshacer una anulación.';
  end if;
  -- Misma llave: ya se hizo (doble clic o se perdió la respuesta).
  select * into v_done from public.erp_unvoids where op_key = v_key;
  if found then
    if v_done.transfer_id is distinct from tr.id then raise exception 'Llave de operación repetida.'; end if;
    return jsonb_build_object('ok', true, 'repeated', true, 'status', 'in_transit');
  end if;
  if v_reason is null then raise exception 'Escribe por qué se deshace la anulación.'; end if;
  if tr.status <> 'cancelled' then
    raise exception 'El traslado #% no está anulado (está «%»).', tr.number,
      case tr.status when 'in_transit' then 'en tránsito' when 'received' then 'recibido' else tr.status end;
  end if;

  -- Sus pedidos: solo se reabren los que quedaron cancelados por la anulación.
  for q in select id, number, status from public.erp_stock_requests where transfer_id = tr.id order by number loop
    if q.status not in ('cancelled', 'dispatched') then
      raise exception 'El pedido #% de este traslado está «%»: no se puede deshacer la anulación.', q.number, public.erp__sr_status_label(q.status);
    end if;
    v_reqs := v_reqs || q.id;
  end loop;
  if cardinality(v_reqs) = 0 then
    -- Se anuló al devolver su pedido a «Preparando» (20261363): ese pedido siguió su camino sin este traslado.
    select s.number, s.status into v_rev_num, v_rev_status
      from public.erp_sr_reverts v join public.erp_stock_requests s on s.id = v.request_id
     where v.transfer_id = tr.id and v.to_status = 'preparing' order by v.created_at desc limit 1;
    if found then
      raise exception 'El traslado #% se anuló al devolver el pedido #% a «Preparando», y ese pedido siguió (ahora está «%»). Para enviarlo otra vez, hazlo desde el pedido.',
        tr.number, v_rev_num, public.erp__sr_status_label(v_rev_status);
    end if;
  end if;
  select name into v_from_name from public.erp_warehouses where id = tr.from_warehouse_id;
  select name into v_to_name from public.erp_warehouses where id = tr.to_warehouse_id;
  if exists (select 1 from public.erp_warehouses where id in (tr.from_warehouse_id, tr.to_warehouse_id) and not active) then
    raise exception 'Uno de los puntos del traslado (% o %) está inactivo: actívalo primero.', coalesce(v_from_name, '—'), coalesce(v_to_name, '—');
  end if;
  v_who := public.erp_actor_name(tr.store_id);

  -- Las unidades salen otra vez del origen (como al enviarlo). Puede quedar en negativo: se avisa.
  for it in select ti.product_id, ti.qty, p.name from public.erp_transfer_items ti join public.products p on p.id = ti.product_id
             where ti.transfer_id = tr.id order by p.name loop
    if it.qty <= 0 then continue; end if;
    v_after := public.erp__sr_revert_move(tr.store_id, tr.from_warehouse_id, it.product_id, -it.qty, 'transfer_unvoid', tr.id,
      'Traslado #' || tr.number || ': se deshizo la anulación (sale otra vez)', v_reason);
    if v_after < 0 then v_neg := v_neg || chr(10) || '• ' || it.name || ' en ' || coalesce(v_from_name, 'el origen') || ': quedó en ' || v_after; end if;
    v_units := v_units + it.qty;
    v_refs := v_refs + 1;
  end loop;
  if v_refs = 0 then raise exception 'El traslado #% no tiene productos.', tr.number; end if;

  update public.erp_transfers set status = 'in_transit', cancelled_at = null where id = tr.id;

  perform set_config('remhub.sr_revert', 'on', true);
  update public.erp_stock_requests
     set status = 'dispatched', closed_at = null, close_reason = null, updated_at = now(), last_message_at = now()
   where id = any (v_reqs) and status = 'cancelled';
  perform set_config('remhub.sr_revert', 'off', true);

  for q in select id, number from public.erp_stock_requests where id = any (v_reqs) order by number loop
    v_nums := v_nums || case when v_nums = '' then '' else ', ' end || '#' || q.number;
    perform public.erp__sr_system(q.id, '↩️ ' || v_who || ' deshizo la anulación del traslado #' || tr.number || '. Motivo: ' || v_reason
      || chr(10) || 'Las ' || v_units || ' und. salieron otra vez de ' || coalesce(v_from_name, 'el origen')
      || ' y el pedido vuelve a «En camino». Al llegar, se confirma lo recibido como siempre.'
      || case when v_neg <> '' then chr(10) || '⚠️ Inventario en negativo (ya se había vendido o movido):' || v_neg else '' end);
  end loop;

  insert into public.erp_unvoids (store_id, request_id, transfer_id, from_status, to_status, reason, op_key, detail, created_by, created_by_name)
  values (tr.store_id, v_reqs[1], tr.id, 'cancelled', 'in_transit', v_reason, v_key,
          jsonb_build_object('transfer', tr.number, 'units', v_units, 'products', v_refs, 'requests', to_jsonb(v_reqs), 'negative', v_neg <> ''),
          auth.uid(), v_who);
  perform public.erp_audit(tr.store_id, 'transfer.unvoided', 'erp_transfers', tr.id,
    jsonb_build_object('number', tr.number, 'reason', v_reason, 'units', v_units, 'products', v_refs, 'requests', v_nums, 'negative', v_neg <> ''));
  return jsonb_build_object('ok', true, 'status', 'in_transit', 'units', v_units, 'products', v_refs, 'negative', v_neg <> '',
                            'requests', v_nums, 'request_status', case when cardinality(v_reqs) > 0 then 'dispatched' end);
end;
$$;
revoke all on function public.erp_transfer_unvoid(uuid, text, text) from public, anon;
grant execute on function public.erp_transfer_unvoid(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Deshacer la cancelación o el rechazo de un pedido interno.
-- ---------------------------------------------------------------------
create or replace function public.erp_sr_unvoid(p_request uuid, p_reason text, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.erp_stock_requests; v_done public.erp_unvoids; v_tstatus text; v_tnum bigint;
  v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 300);
  v_key text := nullif(btrim(coalesce(p_key, '')), '');
  v_who text; v_to text; v_what text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  if v_key is null or length(v_key) > 100 then raise exception 'Falta la llave de la operación.'; end if;
  select * into r from public.erp_stock_requests where id = p_request for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if not public.erp__store_boss(r.store_id) then
    raise exception 'Solo el dueño o un administrador de la tienda puede deshacer una anulación.';
  end if;
  select * into v_done from public.erp_unvoids where op_key = v_key;
  if found then
    if v_done.request_id is distinct from r.id then raise exception 'Llave de operación repetida.'; end if;
    return jsonb_build_object('ok', true, 'repeated', true, 'status', (select status from public.erp_stock_requests where id = r.id));
  end if;
  if v_reason is null then raise exception 'Escribe por qué se deshace la anulación.'; end if;
  if r.status not in ('cancelled', 'rejected') then
    raise exception 'El pedido #% no está cancelado ni rechazado (está «%»).', r.number, public.erp__sr_status_label(r.status);
  end if;

  -- Se canceló porque anularon su traslado: se deshace la anulación del traslado y vuelve a «En camino».
  if r.transfer_id is not null then
    select status, number into v_tstatus, v_tnum from public.erp_transfers where id = r.transfer_id;
    if v_tstatus = 'cancelled' then
      return public.erp_transfer_unvoid(r.transfer_id, v_reason, v_key);
    end if;
    raise exception 'Su traslado #% está «%»: no hay anulación que deshacer.', v_tnum,
      case v_tstatus when 'in_transit' then 'en tránsito' when 'received' then 'recibido' else coalesce(v_tstatus, '—') end;
  end if;

  -- Se cerró antes de salir: vuelve a «Preparando» si alguien ya lo había tomado; si no, a «Enviado».
  if exists (select 1 from public.erp_warehouses where id in (r.from_point_id, r.to_point_id) and not active) then
    raise exception 'Uno de los puntos del pedido está inactivo: actívalo primero.';
  end if;
  v_to := case when r.handled_by is not null or nullif(btrim(coalesce(r.handled_by_name, '')), '') is not null
                    or exists (select 1 from public.erp_stock_request_signatures s where s.request_id = r.id)
               then 'preparing' else 'pending' end;
  v_what := case when r.status = 'rejected' then 'el rechazo' else 'la cancelación' end;
  v_who := public.erp_actor_name(r.store_id);
  perform set_config('remhub.sr_revert', 'on', true);
  update public.erp_stock_requests
     set status = v_to, closed_at = null, close_reason = null, updated_at = now(), last_message_at = now()
   where id = r.id;
  perform set_config('remhub.sr_revert', 'off', true);

  insert into public.erp_unvoids (store_id, request_id, transfer_id, from_status, to_status, reason, op_key, detail, created_by, created_by_name)
  values (r.store_id, r.id, null, r.status, v_to, v_reason, v_key,
          jsonb_build_object('number', r.number, 'close_reason', r.close_reason), auth.uid(), v_who);
  perform public.erp__sr_system(r.id, '↩️ ' || v_who || ' deshizo ' || v_what || ' del pedido. Motivo: ' || v_reason
    || chr(10) || 'Vuelve a «' || public.erp__sr_status_label(v_to) || '»'
    || case when r.close_reason is not null then ' (se había cerrado por: ' || r.close_reason || ')' else '' end
    || '. Cantidades, chulos y cajas siguen igual; la conversación se abrió otra vez.');
  perform public.erp_audit(r.store_id, 'stock_request.unvoided', 'erp_stock_requests', r.id,
    jsonb_build_object('number', r.number, 'from', r.status, 'to', v_to, 'reason', v_reason, 'close_reason', r.close_reason));
  return jsonb_build_object('ok', true, 'status', v_to);
end;
$$;
revoke all on function public.erp_sr_unvoid(uuid, text, text) from public, anon;
grant execute on function public.erp_sr_unvoid(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
