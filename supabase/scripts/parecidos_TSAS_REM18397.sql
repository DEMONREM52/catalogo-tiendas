-- SOLO LECTURA (una sola consulta, no cambia nada) · REMISIÓN 18397 de «T-SAS» (30/11/2026)
-- Córrela ANTES de ingreso_TSAS_REM18397.sql. Responde tres preguntas en una tabla:
--   · ¿la referencia de alguno de los 11 productos ya está en un producto de RemHub? (en su nombre o en sus códigos)
--   · ¿hay un proveedor parecido a «T-SAS»? (fila 0 · PROVEEDOR)
--   · ¿esta remisión ya se registró? (fila 0 · INGRESO)
--
-- Solo por la REFERENCIA (no por nombres parecidos; decisión del 01/12/2026), sin mayúsculas, tildes, espacios ni
-- guiones (GC128 = GC 128 = GC-128). De la referencia cuentan la entera y sus partes con letras y números
-- (GC567, SERIES11); palabras sueltas como TECLADO o MINI no. Los números solos (2835, 658) solo si la referencia
-- es solo números, y solo como palabra entera:
--   · referencia en el nombre  el nombre trae la referencia (también pegada: «BATERIAGC128»);
--   · código igual ........... es el código, el código de barras, un código anterior o un código de proveedor;
--   · código parecido ........ un código del producto contiene la referencia (GC128 dentro de GC128-AZ).
-- Una fila por producto encontrado. «sin parecidos» = ese producto se crea nuevo.
-- Si uno ES el mismo producto, anota su N.º interno; si NO lo es, anota la referencia: se pasan al script.
with
tienda as (
  select id from public.stores where upper(btrim(name)) = 'LA VITRINA'
),
cot(linea, ref, descripcion, cantidad, costo) as (
  values
    (1,  'GC-128',         'BATERIA PARA CARRO',          7,  95000),
    (2,  'T-11',           'TECLADO',                    20,  23000),   -- en el papel: «T-11 TECLADO»
    (3,  'DM-12',          'CARGADOR DE CARRO',          12, 127000),
    (4,  'AIMB-G5',        'GAFAS CON CAMARA/PARLANTE',   6, 145000),
    (5,  '2835',           'LUCES LED',                  60,   8500),
    (6,  'GC-567/2835',    'LUCES LED',                  60,  13000),
    (7,  'GC-576',         'LUCES LED',                  60,  12000),
    (8,  'SERIES_11 MINI', 'SET RELOJ SMART WATCH',      30,  18000),
    (9,  'BD-X9',          'MASAJEADOR CORPORAL',         6,  55000),
    (10, 'CX-103F',        'ROBOT PERRO',                 6,  48000),
    (11, '658-2',          'BURBUJERO GRANDE CIRCULAR',   6,  38000)
),
c as (
  select cot.*,
    array(select distinct y from (
              select regexp_replace(upper(cot.ref), '[^A-Z0-9]', '', 'g') as y, true as entera
              union all
              select regexp_replace(upper(t), '[^A-Z0-9]', '', 'g'), false from regexp_split_to_table(cot.ref, '[^A-Za-z0-9]+') as t
              union all   -- dos partes seguidas, pegadas: SERIES_11 MINI → SERIES11 y 11MINI
              select upper(a.t || b.t), false
              from regexp_split_to_table(cot.ref, '[^A-Za-z0-9]+') with ordinality as a(t, n)
              join regexp_split_to_table(cot.ref, '[^A-Za-z0-9]+') with ordinality as b(t, n) on b.n = a.n + 1
            ) z
            where length(y) >= 3
              and (entera or (y ~ '[A-Z]' and y ~ '[0-9]') or (y !~ '[A-Z]' and upper(cot.ref) !~ '[A-Z]'))) as partes
  from cot
),
p as (
  select pr.id, pr.product_no, pr.name, pr.sku, pr.barcode, pr.stock, pr.active, pr.last_cost, pr.last_cost_at, pr.price_1,
    regexp_replace(translate(upper(pr.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '[^A-Z0-9]', '', 'g') as nombre_n,
    -- Palabras del nombre, enteras y partidas por guiones: «GC-128» → GC128, GC, 128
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
      -- Referencias con letras y números (GC128): también pegadas a otras letras del nombre.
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
  select 0, 'PROVEEDOR', 'T-SAS', null, null,
         case when s.id is null then 'no hay ninguno parecido → se crea «T-SAS»'
              when upper(btrim(s.name)) = 'T-SAS' then 'YA EXISTE con ese nombre → se usa (no se crea otro)'
              else 'PARECIDO: si es este, pon su id en v_proveedor_id; si no, v_crear_proveedor := true' end,
         null, s.name || coalesce(' · NIT ' || nullif(btrim(s.nit), ''), '') || case when s.active then '' else ' (inactivo)' end || ' · id ' || s.id,
         null, null, null, s.active, null, null, null, 0
  from (select 1) uno
  left join (select su.* from public.erp_suppliers su join tienda t on t.id = su.store_id
             where regexp_replace(upper(su.name), '[^A-Z0-9]', '', 'g') like '%TSAS%') s on true
  union all
  -- ¿Ya se registró? (mismo número, o mismo total cerca de la fecha)
  select 0, 'INGRESO', 'REMISIÓN 18397 · $6.915.000 · 30/11/2026', null, null,
         case when pu.id is null then 'no hay ningún ingreso con ese número ni de $6.915.000 cerca del 30/11/2026'
              else '¿YA ESTÁ REGISTRADO? revisa antes de correr el script' end,
         pu.number::bigint,
         case when pu.id is not null then 'Ingreso #' || pu.number || ' · ' || coalesce(sp.name, '') || ' · documento ' || coalesce(pu.invoice_ref, '—')
              || ' · ' || to_char(pu.invoice_date, 'DD/MM/YYYY') || ' · $' || replace(to_char(pu.total, 'FM999,999,999'), ',', '.') end,
         null, null, null, null, null, null, null, 0
  from (select 1) uno
  left join (public.erp_purchases pu join tienda t on t.id = pu.store_id left join public.erp_suppliers sp on sp.id = pu.supplier_id)
    on pu.status <> 'cancelled'
   and (regexp_replace(upper(coalesce(pu.invoice_ref, '')), '[^A-Z0-9]', '', 'g') in ('REMISION18397', '18397')
        or (pu.total = 6915000 and pu.invoice_date between date '2026-11-27' and date '2026-12-03'))
)
select linea, referencia, en_la_cot, cantidad, costo, por_que, n_interno, en_remhub, codigo, codigo_barras,
       existencias, activo, ultimo_costo, ultima_compra, precio_1
from filas
order by linea, orden, en_remhub;
