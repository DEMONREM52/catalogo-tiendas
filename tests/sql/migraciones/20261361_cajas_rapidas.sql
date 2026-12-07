-- =====================================================================
-- REMHUB · Pedidos internos: cajas más rápidas (sobre 20261277, 20261348 y 20261349)
--
-- Pedido del usuario (05/12/2026): «no quiero tener que chulear dos veces algo»,
-- poder borrar la caja por completo y agregarle productos sin enredos.
--
--   · Guardar en una caja ES chulear: el producto que queda completo en cajas
--     (todo lo que se envía) se chulea solo en la lista de empaque.
--   · Sacarlo de la caja, vaciarla o borrarla le quita el chulo si ya no queda
--     completo. Lo que se chuleó a mano y nunca pasó por una caja no se toca.
--   · Mover entre cajas no cambia ningún chulo (lo que hay en cajas sigue igual).
--   · Borrar una caja con sus productos de una vez:
--       erp_sr_box_delete(p_box, p_empty => true). Sus productos vuelven a «sin
--       caja» y queda en el chat. Sin p_empty sigue como antes (solo vacía).
--   · Solo mientras el pedido no ha salido (pendiente o preparando), igual que
--     el chuleo del empaque. Las cajas no mueven inventario.
--
-- Funciones: erp__sr_box_sync_checks (nueva) · erp_sr_box_put · erp_sr_box_take ·
--            erp_sr_box_move · erp_sr_box_delete (cambia de firma: (uuid) → (uuid, boolean))
-- No borra datos. Es idempotente (se puede correr dos veces).
-- =====================================================================

do $$
begin
  if to_regclass('public.erp_sr_item_checks') is null then raise exception 'Primero corre 20261277_pedido_checklist.sql'; end if;
  if to_regclass('public.erp_sr_box') is null then raise exception 'Primero corre 20261348_cajas_pedidos.sql'; end if;
end $$;

-- ---------------------------------------------------------------- ayuda interna

/**
 * Pone al día el chulo de empaque de unos productos según sus cajas.
 *   p_on = true  (se guardó en caja): chulea los que quedaron completos en cajas. Nunca quita chulos.
 *   p_on = false (se sacó de caja):   quita el chulo a los que ya no quedan completos. Nunca chulea.
 * Solo antes de salir (pendiente o preparando). Dentro de «mover entre cajas» no hace nada.
 * Si con esto la lista queda completa, lo dice en el chat (como al chulear a mano). Devuelve cuántos cambió.
 */
create or replace function public.erp__sr_box_sync_checks(r public.erp_stock_requests, p_items uuid[], p_on boolean)
returns integer language plpgsql security definer set search_path = public as $$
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
end $$;
revoke all on function public.erp__sr_box_sync_checks(public.erp_stock_requests, uuid[], boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------- guardar en caja (y chulear)

create or replace function public.erp_sr_box_put(p_request uuid, p_box uuid, p_items jsonb, p_new jsonb default null, p_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.erp_stock_requests; b public.erp_sr_box; l record; v_in int; v_seen jsonb; v_res jsonb;
  v_refs int := 0; v_units int := 0; v_color text; v_ids uuid[] := '{}'; v_checked int;
begin
  r := public.erp__sr_box_lock(p_request);
  v_seen := public.erp__sr_box_seen(p_key);
  if v_seen is not null then return v_seen; end if;

  if p_box is null then
    if (select count(*) from public.erp_sr_box where request_id = r.id) >= 300 then raise exception 'Máximo 300 cajas por pedido.'; end if;
    v_color := nullif(btrim(coalesce(p_new ->> 'color', '')), '');
    if v_color is not null and v_color !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Color no válido.'; end if;
    insert into public.erp_sr_box (request_id, store_id, number, name, color, notes, fragile, created_by, created_by_name)
    values (r.id, r.store_id, coalesce((select max(number) from public.erp_sr_box where request_id = r.id), 0) + 1,
            nullif(btrim(left(coalesce(p_new ->> 'name', ''), 60)), ''), v_color,
            nullif(btrim(left(coalesce(p_new ->> 'notes', ''), 500)), ''), coalesce((p_new ->> 'fragile')::boolean, false),
            auth.uid(), public.erp_actor_name(r.store_id))
    returning * into b;
  else
    select * into b from public.erp_sr_box where id = p_box and request_id = r.id for update;
    if not found then raise exception 'Esa caja no es de este pedido.'; end if;
    if b.status = 'closed' then raise exception '% está cerrada: ábrela para agregar.', public.erp__sr_box_label(b); end if;
  end if;

  for l in select * from public.erp__sr_box_lines(r.id, p_items) loop
    select coalesce(sum(qty), 0) into v_in from public.erp_sr_box_items where item_id = l.item_id;
    if v_in + l.qty > l.to_send then
      raise exception 'De % solo quedan % sin caja (se envían %).', l.name, greatest(l.to_send - v_in, 0), l.to_send;
    end if;
    insert into public.erp_sr_box_items (box_id, item_id, request_id, qty) values (b.id, l.item_id, r.id, l.qty)
    on conflict (box_id, item_id) do update set qty = public.erp_sr_box_items.qty + excluded.qty, updated_at = clock_timestamp();
    v_refs := v_refs + 1; v_units := v_units + l.qty; v_ids := v_ids || l.item_id;
  end loop;
  update public.erp_sr_box set updated_at = clock_timestamp() where id = b.id;

  if p_box is null then
    perform public.erp__sr_system(r.id, '📦 ' || coalesce(b.created_by_name, 'Alguien') || ' armó la ' || public.erp__sr_box_label(b)
      || ': ' || v_refs || ' ref. · ' || v_units || ' und.');
  end if;
  -- Lo que quedó completo en cajas queda chuleado (no se chulea dos veces).
  v_checked := public.erp__sr_box_sync_checks(r, v_ids, true);
  perform public.erp__sr_box_touch(r, case when p_box is null then 'stock_request.box_create' else 'stock_request.box_put' end,
    jsonb_build_object('box', b.number, 'items', p_items));
  v_res := jsonb_build_object('ok', true, 'box_id', b.id, 'number', b.number, 'refs', v_refs, 'units', v_units, 'checked', v_checked);
  if p_key is not null then insert into public.erp_sr_box_ops (key, request_id, result) values (p_key, r.id, v_res); end if;
  return v_res;
end $$;
revoke all on function public.erp_sr_box_put(uuid, uuid, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.erp_sr_box_put(uuid, uuid, jsonb, jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------- sacar de la caja (y quitar el chulo)

/** Sacar unidades de una caja (vuelven a «sin caja»). p_items null = vaciar la caja. */
create or replace function public.erp_sr_box_take(p_box uuid, p_items jsonb default null, p_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.erp_stock_requests; b public.erp_sr_box; l record; v_have int; v_seen jsonb; v_res jsonb; v_units int := 0; v_req uuid;
  v_ids uuid[] := '{}'; v_unchecked int;
begin
  select request_id into v_req from public.erp_sr_box where id = p_box;
  if v_req is null then raise exception 'Caja no encontrada.'; end if;
  r := public.erp__sr_box_lock(v_req);
  v_seen := public.erp__sr_box_seen(p_key);
  if v_seen is not null then return v_seen; end if;
  select * into b from public.erp_sr_box where id = p_box for update;
  if b.status = 'closed' then raise exception '% está cerrada: ábrela para sacar productos.', public.erp__sr_box_label(b); end if;

  if p_items is null then
    select coalesce(sum(qty), 0), coalesce(array_agg(item_id), '{}') into v_units, v_ids from public.erp_sr_box_items where box_id = b.id;
    delete from public.erp_sr_box_items where box_id = b.id;
  else
    for l in select * from public.erp__sr_box_lines(r.id, p_items) loop
      select qty into v_have from public.erp_sr_box_items where box_id = b.id and item_id = l.item_id for update;
      if coalesce(v_have, 0) < l.qty then
        raise exception 'En la % hay % de % (quieres sacar %).', public.erp__sr_box_label(b), coalesce(v_have, 0), l.name, l.qty;
      end if;
      if v_have = l.qty then delete from public.erp_sr_box_items where box_id = b.id and item_id = l.item_id;
      else update public.erp_sr_box_items set qty = qty - l.qty, updated_at = clock_timestamp() where box_id = b.id and item_id = l.item_id; end if;
      v_units := v_units + l.qty; v_ids := v_ids || l.item_id;
    end loop;
  end if;
  update public.erp_sr_box set updated_at = clock_timestamp() where id = b.id;
  -- Lo que ya no queda completo en cajas pierde el chulo: vuelve a la lista de lo que falta.
  v_unchecked := public.erp__sr_box_sync_checks(r, v_ids, false);
  perform public.erp__sr_box_touch(r, case when p_items is null then 'stock_request.box_empty' else 'stock_request.box_take' end,
    jsonb_build_object('box', b.number, 'items', p_items, 'units', v_units));
  v_res := jsonb_build_object('ok', true, 'box_id', b.id, 'number', b.number, 'units', v_units, 'unchecked', v_unchecked);
  if p_key is not null then insert into public.erp_sr_box_ops (key, request_id, result) values (p_key, r.id, v_res); end if;
  return v_res;
end $$;
revoke all on function public.erp_sr_box_take(uuid, jsonb, uuid) from public, anon;
grant execute on function public.erp_sr_box_take(uuid, jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------- mover entre cajas (los chulos no cambian)

/** Pasar unidades de una caja a otra (o a una nueva si p_to es null), todo o nada. */
create or replace function public.erp_sr_box_move(p_from uuid, p_to uuid, p_items jsonb, p_key uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_req uuid; r public.erp_stock_requests; a public.erp_sr_box; t jsonb; p jsonb; v_seen jsonb; v_res jsonb;
begin
  select request_id into v_req from public.erp_sr_box where id = p_from;
  if v_req is null then raise exception 'Caja no encontrada.'; end if;
  if p_to is not null and not exists (select 1 from public.erp_sr_box where id = p_to and request_id = v_req) then
    raise exception 'Las dos cajas deben ser del mismo pedido.';
  end if;
  if p_to = p_from then raise exception 'Elige otra caja.'; end if;
  r := public.erp__sr_box_lock(v_req);
  v_seen := public.erp__sr_box_seen(p_key);
  if v_seen is not null then return v_seen; end if;
  select * into a from public.erp_sr_box where id = p_from;
  -- Lo que hay en cajas no cambia: sin esto, sacar y volver a meter quitaría y pondría el chulo (y repetiría el aviso).
  perform set_config('remhub.sr_box_no_sync', 'on', true);
  t := public.erp_sr_box_take(p_from, p_items, null);
  p := public.erp_sr_box_put(v_req, p_to, p_items, null, null);
  perform set_config('remhub.sr_box_no_sync', '', true);
  v_res := jsonb_build_object('ok', true, 'from', a.number, 'to', p -> 'number', 'to_id', p -> 'box_id', 'units', t -> 'units');
  if p_key is not null then insert into public.erp_sr_box_ops (key, request_id, result) values (p_key, r.id, v_res); end if;
  return v_res;
end $$;
revoke all on function public.erp_sr_box_move(uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function public.erp_sr_box_move(uuid, uuid, jsonb, uuid) to authenticated;

-- ---------------------------------------------------------------- borrar la caja (con todo)

-- Antes era erp_sr_box_delete(uuid). Con un parámetro opcional nuevo, las dos firmas chocarían: se deja una sola.
drop function if exists public.erp_sr_box_delete(uuid);

/**
 * Borrar una caja. Vacía: como siempre. Con productos: solo si p_empty (lo pide quien toca «Borrar caja» y confirma);
 * sus productos vuelven a «sin caja», pierden el chulo si ya no quedan completos y queda en el chat.
 * Las demás cajas conservan su número. Si ya no existe, responde «ok» (doble toque).
 */
create or replace function public.erp_sr_box_delete(p_box uuid, p_empty boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_req uuid; r public.erp_stock_requests; b public.erp_sr_box; v_ids uuid[]; v_refs int; v_units int; v_unchecked int := 0;
begin
  select request_id into v_req from public.erp_sr_box where id = p_box;
  if v_req is null then return jsonb_build_object('ok', true, 'repeated', true); end if;
  r := public.erp__sr_box_lock(v_req);
  select * into b from public.erp_sr_box where id = p_box for update;
  if not found then return jsonb_build_object('ok', true, 'repeated', true); end if;
  select count(*), coalesce(sum(qty), 0), coalesce(array_agg(item_id), '{}') into v_refs, v_units, v_ids
    from public.erp_sr_box_items where box_id = b.id;
  if v_refs > 0 and not coalesce(p_empty, false) then
    raise exception '% tiene productos: vacíala primero (vuelven a «sin caja»).', public.erp__sr_box_label(b);
  end if;
  delete from public.erp_sr_box_items where box_id = b.id;
  delete from public.erp_sr_box where id = b.id;
  if v_refs > 0 then
    v_unchecked := public.erp__sr_box_sync_checks(r, v_ids, false);
    perform public.erp__sr_system(r.id, '🗑️ ' || public.erp_actor_name(r.store_id) || ' borró la ' || public.erp__sr_box_label(b)
      || ': ' || v_refs || ' ref. · ' || v_units || ' und. volvieron a «sin caja».');
  end if;
  perform public.erp__sr_box_touch(r, 'stock_request.box_delete', jsonb_build_object('box', b.number, 'refs', v_refs, 'units', v_units));
  return jsonb_build_object('ok', true, 'number', b.number, 'refs', v_refs, 'units', v_units, 'unchecked', v_unchecked);
end $$;
revoke all on function public.erp_sr_box_delete(uuid, boolean) from public, anon;
grant execute on function public.erp_sr_box_delete(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
