-- SOLO LECTURA (una sola consulta, no cambia nada): ¿por qué una persona no ve un pedido interno?
-- Cambia las dos líneas marcadas con ← (el nombre de la persona, o un pedazo, y el número del pedido).
--
-- La lista de pedidos internos NO se arma por «quién lo pidió»: cada persona ve los pedidos según su
-- PUNTO ASIGNADO (Usuarios → su punto) y su PERMISO (igual que erp__sr_access en la base):
--   · con «Pedidos internos» ve los pedidos que van PARA su punto;
--   · con «Traslados» o «Administrar pedidos internos» ve los que SALEN de su punto;
--   · sin punto asignado (todos los puntos), los ve todos; el dueño y los administradores, todos.
with
datos as (select '%BONILLA%'::text as persona,   -- ← nombre o pedazo del nombre (en mayúsculas, con %)
                 82::int as pedido),             -- ← número del pedido interno
t as (select id, owner_id from public.stores where upper(btrim(name)) = 'LA VITRINA'),
r as (
  select r.number, r.status, r.from_point_id, r.to_point_id, wf.name as va_para, wt.name as sale_de,
         to_jsonb(r) ->> 'requested_by_name' as pidio
  from public.erp_stock_requests r join t on t.id = r.store_id
  join public.erp_warehouses wf on wf.id = r.from_point_id
  join public.erp_warehouses wt on wt.id = r.to_point_id
  where r.number = (select pedido from datos)
),
u as (
  select su.user_id, coalesce(nullif(btrim(su.display_name), ''), su.username) as nombre, su.username, su.role, su.active,
         su.permissions, to_jsonb(su) as j,
         -- Igual que erp_my_point: el dueño y los administradores no tienen punto (ven todo).
         case when su.role = 'store_admin' then null else nullif(to_jsonb(su) ->> 'point_id', '')::uuid end as punto
  from public.store_users su join t on t.id = su.store_id
  where upper(coalesce(su.display_name, '') || ' ' || coalesce(su.username, '')) like (select persona from datos)
)
select u.nombre as persona, u.username as usuario,
       case u.role when 'store_admin' then 'Administrador' when 'seller' then 'Vendedor' else u.role end as rol,
       u.active as activa,
       coalesce((select w.name from public.erp_warehouses w where w.id = u.punto), 'Todos los puntos') as su_punto,
       nullif(concat_ws(' · ', nullif(u.j ->> 'point_ids', ''), nullif(u.j ->> 'sell_point_ids', '')), '') as otros_puntos_ids,
       ('stock_requests' = any (u.permissions)) as permiso_pedidos_internos,
       ('stock_requests_manage' = any (u.permissions)) as permiso_administrar_pedidos,
       ('transfers' = any (u.permissions)) as permiso_traslados,
       r.number as pedido, r.status as estado, r.sale_de, r.va_para, r.pidio,
       case
         when u.user_id is null then 'No encontré a nadie del equipo con ese nombre: revisa el nombre en la línea marcada con ←.'
         when r.number is null then 'No encontré el pedido #' || (select pedido from datos) || ' en LA VITRINA.'
         when not u.active then 'NO LO VE: su usuario está inactivo.'
         when u.role = 'store_admin' then 'Lo ve (es administrador). Si no le sale, que recargue la página.'
         when ('stock_requests' = any (u.permissions) or 'stock_requests_manage' = any (u.permissions))
              and (u.punto is null or u.punto = r.from_point_id)
           then 'Lo ve como quien pide. Si no le sale, que recargue la página.'
         when ('transfers' = any (u.permissions) or 'stock_requests_manage' = any (u.permissions))
              and (u.punto is null or u.punto = r.to_point_id)
           then 'Lo ve como quien despacha. Si no le sale, que recargue la página.'
         when 'audit' = any (u.permissions) and u.punto is null then 'Lo ve (auditoría, todos los puntos). Si no le sale, que recargue la página.'
         when not ('stock_requests' = any (u.permissions) or 'stock_requests_manage' = any (u.permissions) or 'transfers' = any (u.permissions))
           then 'NO LO VE: no tiene el permiso de Pedidos internos (Usuarios → permisos).'
         else 'NO LO VE: su punto es ' || coalesce((select w.name from public.erp_warehouses w where w.id = u.punto), '?')
              || ' y el pedido va para ' || r.va_para || ' y sale de ' || r.sale_de
              || '. Solo ve los pedidos de su punto. Cámbiale el punto en Usuarios, o cambia «Va para» en el pedido.'
       end as por_que
from (select 1) uno left join u on true left join r on true
order by u.nombre;
