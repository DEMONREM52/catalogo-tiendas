-- =====================================================================
-- 20261360 · Pedido interno: el dueño y los administradores cambian los datos del envío
--            (de dónde sale, para dónde va, quién lo pidió, prioridad, para cuándo y nota)
--
-- Pedido del usuario (01/12/2026): «que tanto el dueño como los administradores puedan cambiar los datos de
-- envío, sale de y para, que yo pueda cambiar quién lo pide… de forma ordenada sin dañar nada».
--
-- Reglas (para no dañar nada):
--   · Solo el dueño o un administrador activo de la tienda (erp__store_boss). No crea permisos nuevos.
--   · Pedido cerrado (recibido, rechazado o cancelado): no se cambia nada.
--   · De dónde sale y para dónde va: solo mientras no ha salido («Enviado» o «Preparando»), sin traslado y
--     si no es el pedido de un traslado de Inventario. Desde «En camino» el inventario ya se movió con el
--     traslado: para cambiar de lugar se anula el traslado y se hace otro pedido.
--   · Cambiar de dónde sale (se empaca en otro lugar):
--       - no se puede si ya hay unidades en cajas, si ya firmaron o si está en un lote: dice qué es y cómo
--         deshacerlo;
--       - si ya chulearon el empaque, primero pide confirmación (p_reset_pack) y luego lo borra;
--       - borra las cajas vacías (eran del otro lugar);
--       - vuelve a «Enviado» sin quien lo atienda, para que lo tome el lugar nuevo (las cantidades a enviar
--         y los productos quedan como estaban);
--       - las existencias «al pedir» se toman del lugar nuevo.
--   · Cambiar para dónde va: las existencias «al pedir» del destino se toman del nuevo.
--   · Quién lo pidió: el dueño o una persona activa de la tienda, mientras el pedido esté abierto. Si el
--     pedido tiene lista propia de avisos, la persona nueva entra a ella.
--   · Prioridad, para cuándo y nota: mientras el pedido esté abierto.
--   · Todo de una vez (todo o nada), con el pedido bloqueado mientras se guarda (for update). Si no cambia
--     nada, no hace nada (repetirlo no hace daño). Queda en el chat del pedido («✏️ Javier cambió…»), que
--     avisa como siempre, y en la auditoría con lo de antes y lo de después.
--
-- No mueve inventario, no toca traslados ni permisos. Idempotente.
-- Requiere: 20261272 (avisos), 20261277 (chuleo), 20261346 (lotes) y 20261348 (cajas).
-- =====================================================================

do $$
begin
  if to_regclass('public.erp_sr_item_checks') is null then raise exception 'Primero corre 20261277_pedido_checklist.sql'; end if;
  if to_regclass('public.erp_sr_box_items') is null then raise exception 'Primero corre 20261348_cajas_pedidos.sql'; end if;
  if to_regclass('public.erp_sr_batches') is null then raise exception 'Primero corre 20261346_lotes_pedidos.sql'; end if;
  if to_regclass('public.erp_sr_notify') is null then raise exception 'Primero corre 20261272_avisos_involucrados.sql'; end if;
end $$;

-- Dueño o administrador activo (la misma de 20261325/20261328, por si esta base no la tiene).
create or replace function public.erp__store_boss(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    exists (select 1 from public.stores s where s.id = p_store and s.owner_id = auth.uid())
    or exists (select 1 from public.store_users su
               where su.store_id = p_store and su.user_id = auth.uid() and su.active and su.role = 'store_admin'))
$$;
revoke all on function public.erp__store_boss(uuid) from public, anon, authenticated;

-- ¿Puedo cambiar los datos de los pedidos de esta tienda? (para mostrar el botón)
create or replace function public.erp_sr_can_edit(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.erp__store_boss(p_store);
$$;
revoke all on function public.erp_sr_can_edit(uuid) from public, anon;
grant execute on function public.erp_sr_can_edit(uuid) to authenticated;

-- Lo que impide cambiar de dónde sale (lista de frases; vacía = se puede).
create or replace function public.erp__sr_source_blockers(p_request uuid)
returns text[] language plpgsql stable security definer set search_path = public as $$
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
end $$;
revoke all on function public.erp__sr_source_blockers(uuid) from public, anon, authenticated;

-- Por qué no se pueden cambiar los lugares (null = sí se puede).
create or replace function public.erp__sr_points_locked(r public.erp_stock_requests)
returns text language sql stable security definer set search_path = public as $$
  select case
    when r.status not in ('pending', 'preparing') then
      case when r.status = 'dispatched'
           then 'Ya va en camino: el inventario ya salió con el traslado. Para cambiar de dónde sale o para dónde va, anula el traslado y haz otro pedido.'
           else 'El pedido está cerrado.' end
    when (to_jsonb(r) ->> 'transfer_id') is not null then 'Ya tiene traslado: el inventario ya se movió.'
    when coalesce(to_jsonb(r) ->> 'origin', 'request') = 'transfer' then 'Viene de un traslado de Inventario: los lugares son los del traslado.'
  end;
$$;
revoke all on function public.erp__sr_points_locked(public.erp_stock_requests) from public, anon, authenticated;

/**
 * Lo que necesita la ventana «Cambiar datos»: valores de ahora, qué se puede cambiar y por qué no,
 * lugares y personas. A quien no es dueño ni administrador solo le dice can = false.
 */
create or replace function public.erp_sr_edit_options(p_request uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.erp_stock_requests; j jsonb;
begin
  select * into r from public.erp_stock_requests where id = p_request;
  if r.id is null or not public.erp__store_boss(r.store_id) then
    return jsonb_build_object('ok', true, 'can', false);
  end if;
  j := to_jsonb(r);
  return jsonb_build_object(
    'ok', true,
    'can', r.status in ('pending', 'preparing', 'dispatched'),
    'closed', r.status not in ('pending', 'preparing', 'dispatched'),
    'status', r.status,
    'current', jsonb_build_object(
      'source_id', r.to_point_id, 'dest_id', r.from_point_id,
      'requested_by', j ->> 'requested_by', 'requested_by_name', j ->> 'requested_by_name',
      'handled_by_name', j ->> 'handled_by_name',
      'priority', coalesce(j ->> 'priority', 'normal'), 'needed_by', j ->> 'needed_by', 'note', j ->> 'note'),
    'points_locked', public.erp__sr_points_locked(r),
    'source_blockers', to_jsonb(public.erp__sr_source_blockers(p_request)),
    'pack_checks', (select count(*) from public.erp_sr_item_checks c where c.request_id = p_request and c.side = 'pack'),
    'empty_boxes', (select count(*) from public.erp_sr_box b where b.request_id = p_request
                      and not exists (select 1 from public.erp_sr_box_items bi where bi.box_id = b.id)),
    'points', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'kind', w.kind, 'active', w.active) order by w.name)
      from public.erp_warehouses w
      where w.store_id = r.store_id and (w.active or w.id in (r.from_point_id, r.to_point_id))), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.u, 'name', public.erp__member_name(r.store_id, m.u),
               'point', (select w.name from public.store_users su join public.erp_warehouses w on w.id::text = to_jsonb(su) ->> 'point_id'
                         where su.store_id = r.store_id and su.user_id = m.u),
               'role', case when m.owner then 'owner' else (select su.role from public.store_users su where su.store_id = r.store_id and su.user_id = m.u) end)
             order by m.owner desc, public.erp__member_name(r.store_id, m.u))
      from (select s.owner_id as u, true as owner from public.stores s where s.id = r.store_id
            union
            select su.user_id, false from public.store_users su
            where su.store_id = r.store_id and coalesce((to_jsonb(su) ->> 'active')::boolean, true)
              and su.user_id <> (select s.owner_id from public.stores s where s.id = r.store_id)) m), '[]'::jsonb));
end $$;
revoke all on function public.erp_sr_edit_options(uuid) from public, anon;
grant execute on function public.erp_sr_edit_options(uuid) to authenticated;

/**
 * Cambia los datos del pedido. Se manda cómo debe quedar todo:
 *   p_source = de dónde sale (to_point_id) · p_dest = para dónde va (from_point_id, el punto que pidió)
 *   p_requested_by = quién lo pidió (null = no cambia) · p_priority 'normal' | 'urgent'
 *   p_needed_by (null = sin fecha) · p_note (vacía = sin nota)
 *   p_reset_pack = true: ya aceptó que se borre el chuleo de empaque al cambiar de dónde sale.
 * Devuelve { ok, changed, message } o, si falta confirmar, { ok: false, code: 'CONFIRM_PACK', checks, message }.
 */
create or replace function public.erp_sr_edit(p_request uuid, p_source uuid, p_dest uuid, p_requested_by uuid,
                                              p_priority text, p_needed_by date, p_note text, p_reset_pack boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.erp_stock_requests; j jsonb; v_actor text; v_changes text[] := '{}'; v_after text[] := '{}'; v_block text[]; v_locked text;
  v_src_changed boolean; v_dst_changed boolean; v_req_changed boolean := false;
  v_old_src text; v_new_src text; v_old_dst text; v_new_dst text; v_req_name text; v_old_req text;
  v_priority text := lower(btrim(coalesce(p_priority, 'normal'))); v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_checks int := 0; v_boxes int := 0; v_back boolean := false; v_body text; v_new_status text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  select * into r from public.erp_stock_requests where id = p_request for update;
  if r.id is null or not public.erp__store_boss(r.store_id) then
    raise exception 'Solo el dueño o un administrador pueden cambiar los datos del pedido.';
  end if;
  if r.status not in ('pending', 'preparing', 'dispatched') then
    raise exception 'El pedido #% está cerrado: no se puede cambiar.', r.number;
  end if;
  j := to_jsonb(r);

  -- Lo que llega
  if p_source is null or p_dest is null then raise exception 'Elige de dónde sale y para dónde va.'; end if;
  if p_source = p_dest then raise exception 'Sale y llega al mismo lugar: elige lugares distintos.'; end if;
  if v_priority not in ('normal', 'urgent') then raise exception 'Prioridad no válida.'; end if;
  if char_length(coalesce(v_note, '')) > 500 then raise exception 'La nota es muy larga (máximo 500 letras).'; end if;
  v_src_changed := p_source <> r.to_point_id;
  v_dst_changed := p_dest <> r.from_point_id;

  -- Lugares: de la tienda y activos (si cambian); y solo mientras no ha salido.
  if v_src_changed or v_dst_changed then
    v_locked := public.erp__sr_points_locked(r);
    if v_locked is not null then raise exception '%', v_locked; end if;
    if v_src_changed and not exists (select 1 from public.erp_warehouses w where w.id = p_source and w.store_id = r.store_id and w.active) then
      raise exception 'El lugar de donde sale no es un punto o bodega activo de esta tienda.';
    end if;
    if v_dst_changed and not exists (select 1 from public.erp_warehouses w where w.id = p_dest and w.store_id = r.store_id and w.active) then
      raise exception 'El lugar para donde va no es un punto o bodega activo de esta tienda.';
    end if;
  end if;
  if v_src_changed then
    v_block := public.erp__sr_source_blockers(p_request);
    if cardinality(v_block) > 0 then
      raise exception 'No se puede cambiar de dónde sale: %', array_to_string(v_block, ' ');
    end if;
    select count(*) into v_checks from public.erp_sr_item_checks where request_id = p_request and side = 'pack';
    if v_checks > 0 and not coalesce(p_reset_pack, false) then
      return jsonb_build_object('ok', false, 'code', 'CONFIRM_PACK', 'checks', v_checks,
        'message', 'Ya chulearon ' || v_checks || case when v_checks = 1 then ' producto' else ' productos' end
                   || ' del empaque en el lugar de antes. Al cambiar de dónde sale ese chuleo se borra.');
    end if;
  end if;
  if v_dst_changed and exists (select 1 from public.erp_sr_item_checks where request_id = p_request and side = 'receive') then
    raise exception 'Ya empezaron a chulear el recibido: no se puede cambiar para dónde va.';
  end if;

  -- Quién lo pidió: el dueño o alguien activo de la tienda.
  if p_requested_by is not null and p_requested_by::text is distinct from j ->> 'requested_by' then
    if not (exists (select 1 from public.stores s where s.id = r.store_id and s.owner_id = p_requested_by)
            or exists (select 1 from public.store_users su where su.store_id = r.store_id and su.user_id = p_requested_by
                       and coalesce((to_jsonb(su) ->> 'active')::boolean, true))) then
      raise exception 'Esa persona no es del equipo de la tienda (o está inactiva).';
    end if;
    v_req_name := public.erp__member_name(r.store_id, p_requested_by);
    -- Sin columna de quién (por id): si el nombre es el mismo, no cambia nada.
    v_req_changed := (j ? 'requested_by') or v_req_name is distinct from j ->> 'requested_by_name';
  end if;

  -- Qué cambia (para el chat y la auditoría)
  select name into v_old_src from public.erp_warehouses where id = r.to_point_id;
  select name into v_new_src from public.erp_warehouses where id = p_source;
  select name into v_old_dst from public.erp_warehouses where id = r.from_point_id;
  select name into v_new_dst from public.erp_warehouses where id = p_dest;
  v_old_req := coalesce(j ->> 'requested_by_name', '—');
  if v_src_changed then v_changes := v_changes || ('📤 sale de ' || coalesce(v_old_src, '—') || ' → ' || coalesce(v_new_src, '—')); end if;
  if v_dst_changed then v_changes := v_changes || ('📥 va para ' || coalesce(v_old_dst, '—') || ' → ' || coalesce(v_new_dst, '—')); end if;
  if v_req_changed then v_changes := v_changes || ('🙋 pidió ' || v_old_req || ' → ' || v_req_name); end if;
  if v_priority is distinct from coalesce(j ->> 'priority', 'normal') then
    v_changes := v_changes || ('⚡ prioridad ' || case when v_priority = 'urgent' then 'normal → urgente' else 'urgente → normal' end);
  end if;
  if p_needed_by is distinct from (j ->> 'needed_by')::date then
    v_changes := v_changes || ('📅 para cuándo ' || coalesce(to_char((j ->> 'needed_by')::date, 'DD/MM/YYYY'), 'sin fecha') || ' → '
                               || coalesce(to_char(p_needed_by, 'DD/MM/YYYY'), 'sin fecha'));
  end if;
  if v_note is distinct from nullif(btrim(coalesce(j ->> 'note', '')), '') then
    v_changes := v_changes || (case when v_note is null then '📝 quitó la nota' else '📝 nota: «' || left(v_note, 120) || case when char_length(v_note) > 120 then '…' else '' end || '»' end);
  end if;
  if cardinality(v_changes) = 0 then
    return jsonb_build_object('ok', true, 'changed', 0, 'message', 'No había nada que cambiar.');
  end if;

  -- Cambiar de dónde sale: lo empacado allá no sirve aquí.
  if v_src_changed then
    delete from public.erp_sr_item_checks where request_id = p_request and side = 'pack';
    get diagnostics v_checks = row_count;
    delete from public.erp_sr_box b where b.request_id = p_request
      and not exists (select 1 from public.erp_sr_box_items bi where bi.box_id = b.id);
    get diagnostics v_boxes = row_count;
    update public.erp_stock_request_items i
       set source_qty_at_request = coalesce((select l.qty from public.erp_stock_levels l where l.warehouse_id = p_source and l.product_id = i.product_id), 0)
     where i.request_id = p_request;
    v_back := r.status = 'preparing' or (j ->> 'handled_by_name') is not null or (j ->> 'handled_by') is not null;
    if v_back then v_after := v_after || ('vuelve a «Enviado» para que lo tome ' || coalesce(v_new_src, 'el lugar nuevo')); end if;
    if v_checks > 0 then v_after := v_after || ('se borró el chuleo de empaque de ' || v_checks || case when v_checks = 1 then ' producto' else ' productos' end); end if;
    if v_boxes > 0 then v_after := v_after || ('se quitaron ' || v_boxes || case when v_boxes = 1 then ' caja vacía' else ' cajas vacías' end); end if;
  end if;
  if v_dst_changed then
    update public.erp_stock_request_items i
       set dest_qty_at_request = coalesce((select l.qty from public.erp_stock_levels l where l.warehouse_id = p_dest and l.product_id = i.product_id), 0)
     where i.request_id = p_request;
  end if;

  v_new_status := case when v_src_changed and r.status = 'preparing' then 'pending' else r.status::text end;
  update public.erp_stock_requests
     set to_point_id = p_source, from_point_id = p_dest,
         requested_by_name = case when v_req_changed then v_req_name else requested_by_name end,
         handled_by_name = case when v_src_changed then null else handled_by_name end,
         needed_by = p_needed_by, note = v_note, updated_at = now()
   where id = p_request;
  -- Estado y prioridad con el valor escrito tal cual (sirve aunque en esta base sean de un tipo propio).
  if v_src_changed and r.status = 'preparing' then
    update public.erp_stock_requests set status = 'pending' where id = p_request;
  end if;
  if v_priority = 'urgent' then
    update public.erp_stock_requests set priority = 'urgent' where id = p_request;
  else
    update public.erp_stock_requests set priority = 'normal' where id = p_request;
  end if;
  -- Columnas que no todas las bases tienen (quién, por id).
  if v_req_changed then
    begin
      execute 'update public.erp_stock_requests set requested_by = $1 where id = $2' using p_requested_by, p_request;
    exception when undefined_column then null;
    end;
    if exists (select 1 from public.erp_sr_notify where request_id = p_request) then
      insert into public.erp_sr_notify (request_id, user_id, added_by) values (p_request, p_requested_by, auth.uid())
      on conflict (request_id, user_id) do nothing;
    end if;
  end if;
  if v_src_changed then
    begin
      execute 'update public.erp_stock_requests set handled_by = null where id = $1' using p_request;
    exception when undefined_column then null;
    end;
  end if;

  v_actor := coalesce(public.erp_actor_name(r.store_id), 'Alguien');
  v_body := '✏️ ' || v_actor || ' cambió los datos del pedido: ' || array_to_string(v_changes, ' · ')
            || case when cardinality(v_after) > 0 then '. ' || upper(left(array_to_string(v_after, ' · '), 1)) || substr(array_to_string(v_after, ' · '), 2) || '.' else '.' end;
  perform public.erp__sr_system(p_request, v_body);
  perform public.erp_audit(r.store_id, 'stock_request.edited', 'erp_stock_requests', p_request, jsonb_build_object(
    'number', r.number,
    'before', jsonb_build_object('source', r.to_point_id, 'source_name', v_old_src, 'dest', r.from_point_id, 'dest_name', v_old_dst,
                                 'requested_by', j ->> 'requested_by', 'requested_by_name', j ->> 'requested_by_name', 'status', r.status,
                                 'handled_by_name', j ->> 'handled_by_name', 'priority', j ->> 'priority', 'needed_by', j ->> 'needed_by', 'note', j ->> 'note'),
    'after', jsonb_build_object('source', p_source, 'source_name', v_new_src, 'dest', p_dest, 'dest_name', v_new_dst,
                                'requested_by', coalesce(p_requested_by::text, j ->> 'requested_by'),
                                'requested_by_name', case when v_req_changed then v_req_name else j ->> 'requested_by_name' end,
                                'status', v_new_status, 'priority', v_priority, 'needed_by', p_needed_by, 'note', v_note),
    'pack_checks_cleared', v_checks, 'empty_boxes_removed', v_boxes));
  return jsonb_build_object('ok', true, 'changed', cardinality(v_changes), 'message', v_body);
end $$;
revoke all on function public.erp_sr_edit(uuid, uuid, uuid, uuid, text, date, text, boolean) from public, anon;
grant execute on function public.erp_sr_edit(uuid, uuid, uuid, uuid, text, date, text, boolean) to authenticated;

notify pgrst, 'reload schema';
