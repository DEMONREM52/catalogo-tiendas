-- =====================================================================
-- REMHUB · Revertir un pedido interno paso a paso
--
-- Pedido del usuario (07/12/2026): «al que sea administrador de todos los puntos o dueño pueda revertir y que
-- todo quede en el chat… no se recibió correctamente la mercancía porque se equivocaron, entonces hay que
-- revertir a enviado antes de recibido… paso a paso hasta el principio».
--
--   erp_sr_revert_step(p_request, p_from, p_reason, p_key) · un paso atrás:
--     Recibido   → En camino  : deshace lo recibido EXACTO (lo que entró al punto sale; lo que faltó o llegó de
--                               más vuelve a como estaba en el origen), anula la deuda de ese traslado (se vuelve
--                               a cobrar al recibir otra vez), ajusta el costo promedio del punto, borra la firma
--                               «Recibió» y las cantidades recibidas. El traslado vuelve a «en tránsito».
--     En camino  → Preparando : anula el traslado (las unidades vuelven al origen), suelta el pedido del traslado,
--                               borra las firmas «Revisó» y «Lo lleva» (hay que firmar otra vez para enviar).
--                               «Preparó», cantidades, chulos y cajas se quedan.
--     Preparando → Enviado    : nadie lo atiende; cantidades, chulos y cajas se quedan.
--   Un pedido que nació de un traslado de Inventario solo vuelve de Recibido a En camino (para quitarlo del todo
--   se anula el traslado en Traslados, como hoy).
--
-- Quién: el dueño o un administrador de la tienda (erp__store_boss, 20261360: los dos ven todos los puntos).
-- Motivo obligatorio. Todo queda en el chat del pedido, en la auditoría y en erp_sr_reverts.
-- Atómico (una sola función) e idempotente: la misma llave no se aplica dos veces; p_from evita revertir dos
-- pasos por un doble clic.
-- El inventario puede quedar en negativo (si ya vendieron lo recibido): se avisa en el chat, como al despachar.
--
-- Cambios a lo existente:
--   · erp_sr_require_signatures: igual que en Supabase (07/12) + no pide firmas cuando el paso lo hace esta función.
--   · Índice erp_internal_docs_transfer: solo cuenta documentos activos (si no, al recibir otra vez el traslado
--     el documento anulado impedía cobrar la deuda nueva).
-- Requiere 20261124 (crédito), 20261349 (origin) y 20261360 (erp__store_boss). Idempotente.
-- =====================================================================

create table if not exists public.erp_sr_reverts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  request_id uuid not null references public.erp_stock_requests(id) on delete cascade,
  from_status text not null,
  to_status text not null,
  reason text not null,
  op_key text not null unique,
  transfer_id uuid,
  detail jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists erp_sr_reverts_request on public.erp_sr_reverts (request_id, created_at);
alter table public.erp_sr_reverts enable row level security;
revoke all on public.erp_sr_reverts from anon, authenticated;

-- La deuda anulada de un traslado no debe impedir cobrarlo otra vez.
drop index if exists public.erp_internal_docs_transfer;
create unique index if not exists erp_internal_docs_transfer on public.erp_internal_docs (transfer_id, point_id, kind)
  where transfer_id is not null and status = 'active';

-- Igual que en Supabase + paso hecho al revertir (ya se había despachado con sus firmas, o nació de Inventario).
create or replace function public.erp_sr_require_signatures()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('remhub.sr_revert', true), '') = 'on' then return new; end if;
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
$$;

/** Mueve existencias para deshacer un paso: puede quedar en negativo (devuelve cómo quedó). */
create or replace function public.erp__sr_revert_move(p_store uuid, p_wh uuid, p_product uuid, p_delta integer, p_type text,
                                                     p_transfer uuid, p_note text, p_reason text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_before integer; v_after integer;
begin
  if coalesce(p_delta, 0) = 0 then return null; end if;
  insert into public.erp_stock_levels (warehouse_id, product_id, store_id, qty)
  values (p_wh, p_product, p_store, 0) on conflict do nothing;
  select qty into v_before from public.erp_stock_levels where warehouse_id = p_wh and product_id = p_product for update;
  v_after := coalesce(v_before, 0) + p_delta;
  update public.erp_stock_levels set qty = v_after, updated_at = now() where warehouse_id = p_wh and product_id = p_product;
  insert into public.inventory_movements
    (store_id, product_id, kind, qty, note, unit_cost, ref_type, ref_id, created_by, warehouse_id, movement_type, qty_before, qty_after, reason)
  values
    (p_store, p_product, case when p_delta > 0 then 'in' else 'out' end, abs(p_delta), p_note, null, 'transfer', p_transfer, auth.uid(),
     p_wh, p_type, v_before, v_after, p_reason);
  return v_after;
end;
$$;
revoke all on function public.erp__sr_revert_move(uuid, uuid, uuid, integer, text, uuid, text, text) from public, anon, authenticated;

create or replace function public.erp__sr_status_label(p_status text)
returns text language sql immutable as $$
  select case p_status when 'pending' then 'Enviado' when 'preparing' then 'Preparando' when 'dispatched' then 'En camino'
                       when 'received' then 'Recibido' when 'rejected' then 'Rechazado' when 'cancelled' then 'Cancelado' else p_status end;
$$;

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
  v_to_name text; v_from_name text;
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
    if coalesce(r.origin, 'request') = 'transfer' then
      raise exception 'Este pedido nació de un traslado hecho en Inventario: para devolverlo, anula el traslado en Traslados.';
    end if;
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
      || '. Se borraron las firmas «Revisó» y «Lo lleva»: hay que firmarlas otra vez para enviar. Cantidades, chulos y cajas siguen igual.';

  elsif r.status = 'preparing' then
    ------------------------------------------------------------ Preparando → Enviado
    v_to := 'pending';
    update public.erp_stock_requests set status = 'pending', handled_by = null, handled_by_name = null, updated_at = now() where id = r.id;
    v_msg := 'Vuelve a «Enviado»: nadie lo está atendiendo. Cantidades, chulos y cajas siguen igual.';

  elsif r.status = 'pending' then
    raise exception 'El pedido ya está al principio («Enviado»).';
  else
    raise exception 'Un pedido % no se revierte.', lower(public.erp__sr_status_label(r.status));
  end if;

  insert into public.erp_sr_reverts (store_id, request_id, from_status, to_status, reason, op_key, transfer_id, detail, created_by, created_by_name)
  values (r.store_id, r.id, r.status, v_to, v_reason, v_key, tr.id,
          jsonb_build_object('units', v_units, 'differences', v_back, 'debt_docs_voided', v_docs, 'negative', v_neg <> ''),
          auth.uid(), v_who);

  perform public.erp__sr_system(r.id, '↩️ ' || v_who || ' revirtió el pedido de «' || public.erp__sr_status_label(r.status) || '» a «'
    || public.erp__sr_status_label(v_to) || '». Motivo: ' || v_reason || chr(10) || v_msg
    || case when v_neg <> '' then chr(10) || '⚠️ Inventario en negativo (ya se había vendido o movido):' || v_neg else '' end);
  perform public.erp_audit(r.store_id, 'stock_request.reverted', 'erp_stock_requests', r.id,
    jsonb_build_object('number', r.number, 'from', r.status, 'to', v_to, 'reason', v_reason, 'transfer', tr.number,
                       'units', v_units, 'debt_docs_voided', v_docs));
  return jsonb_build_object('ok', true, 'status', v_to, 'units', v_units, 'negative', v_neg <> '');
end;
$$;
revoke all on function public.erp_sr_revert_step(uuid, text, text, text) from public, anon;
grant execute on function public.erp_sr_revert_step(uuid, text, text, text) to authenticated;

notify pgrst, 'reload schema';
