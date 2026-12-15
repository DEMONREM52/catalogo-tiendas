-- SOLO LECTURA (una sola consulta, no cambia nada) · COTIZACIÓN C-1-13614 de «LA TODERA» (10/12/2026)
-- Córrela ANTES de ingreso_LATODERA_COT13614.sql. Responde tres preguntas en una tabla:
--   · ¿el código de alguno de los 55 productos ya está en un producto de RemHub? (en su nombre o en sus códigos)
--   · ¿ya existe el proveedor? (fila 0 · PROVEEDOR: por el NIT 1000751948 o por un nombre parecido a LA TODERA / SARY MELIZA)
--   · ¿esta cotización ya se registró? (fila 0 · INGRESO)
--
-- Solo por la REFERENCIA (no por nombres parecidos; decisión del 01/12/2026), sin mayúsculas, tildes, espacios ni
-- guiones (16916A-LOC = 16916A LOC = 16916ALOC). De la referencia cuentan la entera y sus partes con letras y números
-- (K1704A, CH27009, 16916A); palabras sueltas como LOC o JUG no. Los números solos (73500) solo si la referencia
-- es solo números, y solo como palabra entera:
--   · referencia en el nombre  el nombre trae la referencia (también pegada: «COCINA16916A», pero no pegada a otro
--                              número: «916A» no se toma por «16916A»);
--   · código igual ........... es el código, el código de barras, un código anterior o un código de proveedor;
--   · código parecido ........ un código del producto contiene la referencia (CH27009 dentro de CH27009-AZ).
-- Una fila por producto encontrado. «sin parecidos» = ese producto se crea nuevo.
-- La columna «linea» es la línea del papel (3+36 y 27+28 van juntas). Si uno ES el mismo producto, anota su N.º
-- interno; si NO lo es, anota la referencia: se pasan al script.
with
tienda as (
  select id from public.stores where upper(btrim(name)) = 'LA VITRINA'
),
cot(orden_linea, linea, ref, descripcion, cantidad, costo) as (
  values
    (1,  '1',     'K1704A*CH27009',   'JUGUETE COCINA EN CAJA',                           71,  19445),
    (2,  '2',     '1158566*CH27124',  'COCINA EN CAJA',                                   69,  18889),
    (3,  '3+36',  '16916A-LOC',       'COCINA MEDIANA 34 PIEZAS FUNCIONAL',               35,  61112),   -- 17 (línea 3) + 18 (línea 36)
    (4,  '4',     '1234-8L',          'COCINA CAJA X51 PCS',                              22, 100000),
    (5,  '5',     '008-969-LOC',      'COCINA GRANDE 53 PIEZAS ROSADA',                    8, 122223),
    (6,  '6',     '27756-LOC',        '008-32 COCINA NIÑA',                                5, 133334),
    (7,  '7',     '918B-LOC',         'COCINA GRANDE 65 PCS ROJA',                         9, 133334),
    (8,  '8',     'WD-825A-LOC',      'COCINA CON ACCESORIOS 63 PCS ROJA',                 8, 138889),
    (9,  '9',     '1234-3L',          'COCINA CAJA X59 PCS',                              12, 150000),
    (10, '10',    '008-917A-LOC',     'LONCHERA TOCADOR',                                 44,  27778),
    (11, '11',    '008-916A-LOC',     'LONCHERA HERRAMIENTA',                             12,  32778),
    (12, '12',    '008-103A-LOC',     'MALETA TOCADOR 2 EN 1 FASHION',                     8,  66556),
    (13, '13',    'JH-46B-2*CH27131', 'JUGUETE CONTROL CON LUZ EN LLANTAS',               50,  20000),
    (14, '14',    'JH-46B*CH27130',   'CARRO CONTROL - LOCO LUCES',                       30,  26445),
    (15, '15',    'JH-46B-2*CH27128', 'JUGUETE CARRO CONTROL',                            30,  27223),
    (16, '16',    'JD188927*CH26474', 'PISTOLA HIDROGEL GRANDE',                          30,  38334),
    (17, '17',    'CF1109*CH27118',   'PISTA CARROS - PARQUEADERO MILITAR',                7,  36112),
    (18, '18',    'A333-21*CH27127',  'PISTA PARQUEADERO GRANDE CAJA',                    14,  24445),
    (19, '19',    'A333-210*CH27011', 'PISTA - PARQUEADERO 4 PISOS',                      20,  22000),
    (20, '20',    'JD188927*CH26475', 'PISTOLA DE HIDROGEL GRANDE',                       30,  38334),
    (21, '21',    'DS-211*CH27098',   'POP IT ELECTRONICO',                                8,   9778),
    (22, '22',    'CH21085',          'PROYECTOR ASTRONAUTA BLUETOOTH',                   72,  38334),
    (23, '23',    'DS-211*CH22539',   'JUEGO BASTA GRANDE 26 CM',                         50,  20667),
    (24, '24',    '8899-61E',         'BURBUJERO GRAFFITI',                               20,  16445),
    (25, '25',    '26WSMDM-74',       'BURBUJERO KPOP',                                   20,  13334),
    (26, '26',    'CH22517',          'LAMPARA PROYECTORA PEQUEÑA',                       30,  10889),
    (27, '27+28', 'BT-275ES',         'COMPUTADOR PORTATIL GRANDE',                       30,  87778),   -- 15 «(AZUL)» (línea 27) + 15 (línea 28)
    (29, '29',    '1882-1*CH26504',   'PELUCHE RELIGIOSO QUE RESPIRA (VIRGEN)',           30,  26667),
    (30, '30',    'D6890A-1*CH27146', 'SET DE BELLEZA - PARA EL CABELLO 29.5*22.5*5CM',    7,  20556),
    (31, '31',    '1158705*CH27106',  'SET DE BELLEZA - PARA EL CABELLO 27.5*21*4.5CM',   19,  19445),
    (32, '32',    'CH23176',          'PATINES 35-38 (FUCSIAS Y ROSADOS)',                12,  96667),
    (33, '33',    'M-635-JUG',        'COFRE PEQUEÑO DE MAQUILLAJE',                      15,  36112),
    (34, '34',    'SR020-JUG',        'MAQUILLAJE EN BOLSO',                               6,  40000),
    (35, '35',    '928B-LOC',         'COCINA GRANDE 68 PCS ROJA',                        10, 150000),
    (37, '37',    'CH20289',          'LIMA ELECTRICA PARA BEBÉ',                         20,  11667),
    (38, '38',    'CH26135',          'RATCHET X12 PIEZAS',                               43,   9889),
    (39, '39',    'CH21183',          'SARTEN 14 CM',                                     20,   6445),
    (40, '40',    'CH26253',          'JARRA CON VASOS ACRILICO CUADRADO',                20,  18334),
    (41, '41',    'WLT-21',           'SET VASOS X6 TRANSPARENTES',                       20,  18778),
    (42, '42',    'HMT218C',          'PAPEL ENCERADO CUADRADO X100 BLISTER',             20,   9334),
    (43, '43',    'HMT218R',          'PAPEL ENCERADO REDONDO X100 BLISTER',              20,   9334),
    (44, '44',    'CH26615',          'MAQUINA DE MOTILAR DIGITAL',                       20,  12000),
    (45, '45',    '26WSMDM-40',       'REFRACTARIA 1.000ML (SURTIDOS)',                    6,  12778),
    (46, '46',    'CH20183',          'MEZCLADOR ELECTRICO DE PILA',                      30,   3445),
    (47, '47',    'PTZ-0224',         'TAZA CERAMICA',                                     9,  16112),
    (48, '48',    '2D-14384',         'HERVIDOR DE HUEVOS ELECTRICO 350W',                24,  23556),
    (49, '49',    'CH22687',          'MOLINO DE CAFE ELECTRICO INOXIDABLE',              20,  19778),
    (50, '50',    'NG0478',           'CEPILLO 5 EN 1 AGUACATE',                           8,  40889),
    (51, '51',    'TP-5+1',           'CEPILLO 5 EN 1 ROSADO',                            16,  29778),
    (52, '52',    '73500',            'INFLADOR DE GLOBOS ELECTRICO',                     24,  36667),
    (53, '53',    'JS1111-LOC',       'COLECCION CARROS',                                 12,  13223),   -- 53-57: «Pendiente» en el papel
    (54, '54',    'JS1112-LOC',       'COLECCION CARROS',                                 12,  13223),
    (55, '55',    'JS1117-LOC',       'COLECCION CARROS',                                 12,  13223),
    (56, '56',    'EN813-1*CH26504',  'PELUCHE RELIGIOSO QUE RESPIRA (JESUS)',            30,  26667),
    (57, '57',    'MTK003-1G-LOC',    'BAFLE CON MICROFONO',                              20,  51667)
),
c as (
  select cot.*,
    array(select distinct y from (
              select regexp_replace(upper(cot.ref), '[^A-Z0-9]', '', 'g') as y, true as entera
              union all
              select regexp_replace(upper(t), '[^A-Z0-9]', '', 'g'), false from regexp_split_to_table(cot.ref, '[^A-Za-z0-9]+') as t
              union all   -- dos partes seguidas, pegadas: JH-46B-2 → JH46B y 46B2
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
    -- Palabras del nombre, enteras y partidas por guiones: «16916A-LOC» → 16916ALOC, 16916A, LOC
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
  select c.orden_linea, p.*,
    array_remove(array[
      -- Referencias con letras y números (K1704A): también pegadas a otras letras del nombre.
      case when c.partes && p.palabras
             or exists (select 1 from unnest(c.partes) x where x ~ '[A-Z]' and x ~ '[0-9]' and length(x) >= 4 and p.nombre_n ~ (case when x ~ '^[0-9]' then '(^|[^0-9])' else '' end || x || case when x ~ '[0-9]$' then '($|[^0-9])' else '' end))
           then 'referencia en el nombre' end,
      case when c.partes && p.codigos then 'código igual' end,
      case when not (c.partes && p.codigos)
             and exists (select 1 from unnest(c.partes) x, unnest(p.codigos) k
                         where x ~ '[A-Z]' and x ~ '[0-9]' and length(x) >= 4 and k ~ (case when x ~ '^[0-9]' then '(^|[^0-9])' else '' end || x || case when x ~ '[0-9]$' then '($|[^0-9])' else '' end))
           then 'código parecido' end
    ], null) as razones
  from c cross join p
),
filas as (
  -- Productos
  select c.orden_linea, c.linea, c.ref as referencia, c.descripcion as en_la_cot, c.cantidad, c.costo::numeric as costo,
         coalesce(array_to_string(m.razones, ' + '), 'sin parecidos → se crea nuevo') as por_que,
         m.product_no::bigint as n_interno, m.name as en_remhub, m.sku as codigo, m.barcode as codigo_barras,
         m.stock::numeric as existencias, m.active as activo, m.last_cost::numeric as ultimo_costo,
         to_char(m.last_cost_at, 'DD/MM/YYYY') as ultima_compra, m.price_1::numeric as precio_1,
         case when m.id is null then 9 when 'referencia en el nombre' = any (m.razones) then 1 when 'código igual' = any (m.razones) then 2 else 3 end as orden
  from c left join m on m.orden_linea = c.orden_linea and cardinality(m.razones) > 0
  union all
  -- Proveedor
  select 0, '0', 'PROVEEDOR', 'LA TODERA · NIT 1000751948', null, null,
         case when s.id is null then 'no hay ninguno con ese NIT ni parecido → se crea «LA TODERA»'
              when regexp_replace(coalesce(s.nit, ''), '[^0-9]', '', 'g') in ('1000751948', '10007519481')
                   or regexp_replace(split_part(coalesce(s.nit, ''), '-', 1), '[^0-9]', '', 'g') = '1000751948'
                then 'YA EXISTE con ese NIT → se usa (no se crea otro)'
              when upper(btrim(s.name)) = 'LA TODERA' then 'YA EXISTE con ese nombre → se usa (no se crea otro)'
              else 'PARECIDO: si es este, pon su id en v_proveedor_id; si no, v_crear_proveedor := true' end,
         null, s.name || coalesce(' · NIT ' || nullif(btrim(s.nit), ''), '') || coalesce(' · ' || nullif(btrim(s.contact_name), ''), '')
           || case when s.active then '' else ' (inactivo)' end || ' · id ' || s.id,
         null, null, null, s.active, null, null, null, 0
  from (select 1) uno
  left join (select su.* from public.erp_suppliers su join tienda t on t.id = su.store_id
             where regexp_replace(translate(upper(su.name || ' ' || coalesce(su.contact_name, '')), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '[^A-Z0-9]', '', 'g') ~ '(TODERA|SARYMELIZA|CORREACALLE)'
                or regexp_replace(coalesce(su.nit, ''), '[^0-9]', '', 'g') like '%1000751948%') s on true
  union all
  -- ¿Ya se registró? (mismo número, o mismo total cerca de la fecha)
  select 0, '0', 'INGRESO', 'COTIZACIÓN C-1-13614 · $40.475.734 · 10/12/2026', null, null,
         case when pu.id is null then 'no hay ningún ingreso con ese número ni de $40.475.734 cerca del 10/12/2026'
              else '¿YA ESTÁ REGISTRADO? revisa antes de correr el script' end,
         pu.number::bigint,
         case when pu.id is not null then 'Ingreso #' || pu.number || ' · ' || coalesce(sp.name, '') || ' · documento ' || coalesce(pu.invoice_ref, '—')
              || ' · ' || to_char(pu.invoice_date, 'DD/MM/YYYY') || ' · $' || replace(to_char(pu.total, 'FM999,999,999'), ',', '.') end,
         null, null, null, null, null, null, null, 0
  from (select 1) uno
  left join (public.erp_purchases pu join tienda t on t.id = pu.store_id left join public.erp_suppliers sp on sp.id = pu.supplier_id)
    on pu.status <> 'cancelled'
   and (regexp_replace(upper(coalesce(pu.invoice_ref, '')), '[^A-Z0-9]', '', 'g') in ('COTIZACIONC113614', 'C113614', '113614', '13614')
        or (pu.total = 40475734 and pu.invoice_date between date '2026-12-07' and date '2026-12-13'))
)
select linea, referencia, en_la_cot, cantidad, costo, por_que, n_interno, en_remhub, codigo, codigo_barras,
       existencias, activo, ultimo_costo, ultima_compra, precio_1
from filas
order by orden_linea, orden, en_remhub;
