-- SOLO LECTURA (una sola consulta, no cambia nada) · COT 1725 de «BODEGA» (29/11/2026)
-- Córrela ANTES de ingreso_BODEGA_COT1725.sql. Responde tres preguntas en una tabla:
--   · ¿la referencia de alguno de los 7 productos ya está en un producto de RemHub? (en su nombre o en sus códigos)
--   · ¿hay un proveedor parecido a «BODEGA»? (fila 0 · PROVEEDOR)
--   · ¿esta cotización ya se registró? (fila 0 · INGRESO)
--
-- Solo por la REFERENCIA (no por nombres parecidos; decisión del 01/12/2026), sin mayúsculas, tildes, espacios ni
-- guiones, y por partes (A11/A12 → A11 y A12; JD155-18A → JD155 y 18A; 3048-10 → 3048):
--   · referencia en el nombre  el nombre trae la referencia (JD155-18A = JD 155 18A = JD15518A);
--   · código igual ........... es el código, el código de barras, un código anterior o un código de proveedor;
--   · código parecido ........ un código del producto contiene la referencia (BT269ES dentro de BT269ES-AZ).
-- Una fila por producto encontrado. «sin parecidos» = ese producto se crea nuevo.
-- Si uno ES el mismo producto, anota su N.º interno; si NO lo es, anota la referencia: se pasan al script.
with
tienda as (
  select id from public.stores where upper(btrim(name)) = 'LA VITRINA'
),
cot(linea, ref, descripcion, cantidad, costo) as (
  values
    (1, 'A11/A12',   'TELEFONO DIDACTICO',     40, 48000),
    (2, 'BT269ES',   'COMPUTADOR DIDACTICO',   20, 85000),
    (3, 'JD155-18A', 'CARRO CONTROL REMOTO',   15, 52000),
    (4, '8801',      'TANQUE CONTROL REMOTO',  15, 46000),
    (5, '3048-10',   'CARRO LOCO CON LUCES',   48, 17000),
    (6, '22011',     'ROBOT A CONTROL REMOTO', 10, 58000),
    (7, 'C002',      'TABLET DIDACTICA',       28, 26500)
),
c as (
  select cot.*,
    -- Partes de la referencia (3+ letras o números): A11/A12 → A11A12, A11, A12 · JD155-18A → JD15518A, JD155, 18A
    array(select distinct x from (
            select regexp_replace(upper(cot.ref), '[^A-Z0-9]', '', 'g') as x
            union all
            select regexp_replace(upper(t), '[^A-Z0-9]', '', 'g') from regexp_split_to_table(cot.ref, '[^A-Za-z0-9]+') as t
          ) z where length(x) >= 3) as partes
  from cot
),
p as (
  select pr.id, pr.product_no, pr.name, pr.sku, pr.barcode, pr.stock, pr.active, pr.last_cost, pr.last_cost_at, pr.price_1,
    regexp_replace(translate(upper(pr.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '[^A-Z0-9]', '', 'g') as nombre_n,
    -- Palabras del nombre, enteras y partidas por guiones: «3048-10» → 304810, 3048, 10
    array(select regexp_replace(w, '[^A-Z0-9]', '', 'g') from regexp_split_to_table(translate(upper(pr.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '\s+') as w
          union
          select w from regexp_split_to_table(translate(upper(pr.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '[^A-Z0-9]+') as w) as palabras,
    array_remove(
      array[regexp_replace(upper(coalesce(pr.sku, '')), '[^A-Z0-9]', '', 'g'), regexp_replace(upper(coalesce(pr.barcode, '')), '[^A-Z0-9]', '', 'g')]
      || array(select regexp_replace(upper(x), '[^A-Z0-9]', '', 'g') from unnest(coalesce(pr.legacy_codes, '{}'::text[])) as x)
      || array(select regexp_replace(upper(sm.supplier_code), '[^A-Z0-9]', '', 'g') from public.erp_supplier_item_map sm where sm.product_id = pr.id),
      '') as codigos
  from public.products pr join tienda t on t.id = pr.store_id
),
m as (
  select c.linea, p.*,
    array_remove(array[
      -- Referencias con letras y números (BT269ES, JD155): también pegadas a otras letras del nombre.
      -- Solo números (8801, 22011): como palabra entera, para no confundirlas con medidas o voltajes.
      case when c.partes && p.palabras
             or exists (select 1 from unnest(c.partes) x where x ~ '[A-Z]' and x ~ '[0-9]' and length(x) >= 4 and p.nombre_n like '%' || x || '%')
           then 'referencia en el nombre' end,
      case when c.partes && p.codigos then 'código igual' end,
      case when not (c.partes && p.codigos)
             and exists (select 1 from unnest(c.partes) x, unnest(p.codigos) k
                         where x ~ '[A-Z]' and x ~ '[0-9]' and length(x) >= 4 and k like '%' || x || '%')
           then 'código parecido' end
    ], null) as razones
  from c cross join p
),
filas as (
  -- Productos
  select c.linea, c.ref as referencia, c.descripcion as en_la_cot, c.cantidad, c.costo::numeric as costo,
         coalesce(array_to_string(m.razones, ' + '), 'sin parecidos → se crea nuevo') as por_que,
         m.product_no::bigint as n_interno, m.name as en_remhub, m.sku as codigo, m.barcode as codigo_barras,
         m.stock::numeric as existencias, m.active as activo, m.last_cost::numeric as ultimo_costo,
         to_char(m.last_cost_at, 'DD/MM/YYYY') as ultima_compra, m.price_1::numeric as precio_1,
         case when m.id is null then 9 when 'referencia en el nombre' = any (m.razones) then 1 when 'código igual' = any (m.razones) then 2 else 3 end as orden
  from c left join m on m.linea = c.linea and cardinality(m.razones) > 0
  union all
  -- Proveedor
  select 0, 'PROVEEDOR', 'BODEGA', null, null,
         case when s.id is null then 'no hay ninguno parecido → se crea «BODEGA»'
              when regexp_replace(upper(s.name), '[^A-Z0-9]', '', 'g') = 'BODEGA' then 'YA EXISTE con ese nombre → se usa (no se crea otro)'
              else 'proveedor parecido: ¿es el mismo?' end,
         null, s.name || coalesce(' · NIT ' || nullif(btrim(s.nit), ''), '') || case when s.active then '' else ' (inactivo)' end,
         null, null, null, s.active, null, null, null, 0
  from (select 1) uno
  left join (select su.* from public.erp_suppliers su join tienda t on t.id = su.store_id
             where regexp_replace(upper(su.name), '[^A-Z0-9]', '', 'g') like '%BODEGA%') s on true
  union all
  -- ¿Ya se registró? (mismo número, o mismo total cerca de la fecha)
  select 0, 'INGRESO', 'COT 1725 · $7.228.000 · 29/11/2026', null, null,
         case when pu.id is null then 'no hay ningún ingreso con ese número ni de $7.228.000 cerca del 29/11/2026'
              else '¿YA ESTÁ REGISTRADO? revisa antes de correr el script' end,
         pu.number::bigint,
         case when pu.id is not null then 'Ingreso #' || pu.number || ' · ' || coalesce(sp.name, '') || ' · documento ' || coalesce(pu.invoice_ref, '—')
              || ' · ' || to_char(pu.invoice_date, 'DD/MM/YYYY') || ' · $' || replace(to_char(pu.total, 'FM999,999,999'), ',', '.') end,
         null, null, null, null, null, null, null, 0
  from (select 1) uno
  left join (public.erp_purchases pu join tienda t on t.id = pu.store_id left join public.erp_suppliers sp on sp.id = pu.supplier_id)
    on pu.status <> 'cancelled'
   and (regexp_replace(upper(coalesce(pu.invoice_ref, '')), '[^A-Z0-9]', '', 'g') in ('COT1725', '1725')
        or (pu.total = 7228000 and pu.invoice_date between date '2026-11-26' and date '2026-12-02'))
)
select linea, referencia, en_la_cot, cantidad, costo, por_que, n_interno, en_remhub, codigo, codigo_barras,
       existencias, activo, ultimo_costo, ultima_compra, precio_1
from filas
order by linea, orden, en_remhub;
