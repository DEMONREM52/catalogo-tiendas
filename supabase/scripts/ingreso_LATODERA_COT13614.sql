-- INGRESO · COTIZACIÓN C-1-13614 de «LA TODERA» (SARY MELIZA CORREA CALLE, NIT 1.000.751.948-1) · 10/12/2026
-- A nombre de ROBINSON ARLEY GIRALDO PARRA. 57 líneas en el papel · 1.249 und. · $40.475.734 · DE CONTADO.
-- Entra a la Bodega principal de LA VITRINA. Precio de venta: costo + 25 % (todos, nuevos y los que ya existían).
--
-- Decisiones del 15/12/2026:
--   · entran las 57 líneas, también las 53-57 marcadas «Pendiente» en el papel;
--   · el costo es el valor unitario del papel, SIN el 10 % de descuento por pago a 30 días;
--   · de contado: no queda cuenta por pagar;
--   · las líneas 3 y 36 son el mismo producto (16916A-LOC, 17 + 18 = 35 und.) → una sola línea;
--   · las líneas 27 y 28 traen el mismo código BT-275ES (una dice «AZUL») → un solo producto con 30 und.,
--     «COMPUTADOR PORTATIL GRANDE BT-275ES».
--   Por eso quedan 55 referencias. Todo lo demás es una línea por referencia, aunque compartan una parte del código
--   (16 y 20 JD188927; 13 y 15 JH-46B-2; 21 y 23 DS-211; 29 y 56 CH26504): el código completo es distinto.
--   · con lo que mostró parecidos_LATODERA_COT13614.sql (ya puesto abajo en v_usar / v_renombrar):
--       línea 4  1234-8L      → N.º 1939 (inactivo): se reactiva y se llama «COCINA CAJA X51 PCS 1234-8L»;
--       línea 10 008-917A-LOC → N.º 1936 (inactivo): se reactiva y se llama «LONCHERA TOCADOR 008-917A-LOC»;
--       línea 33 M-635-JUG    → N.º 1627: le suma las 15 und. y conserva su nombre;
--     el proveedor «LA TODERA» ya existe (sin NIT): se usa ese. Las otras 52 se crean nuevas.
--
-- Cómo usarlo:
--   0. Corre primero parecidos_LATODERA_COT13614.sql (solo lectura): muestra en una tabla qué se parece a qué.
--   1. Copia TODO este archivo en Supabase → SQL Editor y dale Run. Viene en SIMULACIÓN (no guarda nada).
--      · Si la referencia de un producto ya está en otro (en su nombre o en sus códigos), se DETIENE y los lista.
--        Para cada uno se decide:
--          es el MISMO → v_usar         := '{"16916A-LOC": 1532}'  (referencia → N.º interno del que ya existe)
--          es OTRO     → v_crear_nuevos := '{16916A-LOC}'          (se crea nuevo aunque se parezca)
--      · Si todo cuadra, termina con «SIMULACIÓN OK (no se guardó nada): …» y dice cómo queda cada producto.
--   2. Si está bien, cambia v_aplicar a true (línea marcada con ←) y dale Run otra vez.
-- Es un solo bloque: si algo falla, no queda nada guardado. Si la cotización ya está registrada, se detiene.
--
-- Al guardar hace lo mismo que Inventario → Ingresos:
--   · proveedor: el que tenga el NIT 1000751948; si no hay, el que se llame exactamente «LA TODERA»; si no, lo crea
--     (NIT, contacto, teléfono, correo y dirección del papel). Si hay uno PARECIDO se detiene y lo muestra;
--   · crea los productos nuevos como «DESCRIPCIÓN CÓDIGO» (p. ej. JUGUETE COCINA EN CAJA K1704A*CH27009), con el
--     código automático de la tienda y 25 % de ganancia en los precios 1 a 5;
--   · registra el ingreso de contado: suma existencias en la bodega, kardex, último costo y precios por %;
--   · a los que ya existían también les pone 25 % (v_pct_existentes; null = conservan el suyo);
--   · guarda el código como código del proveedor: con la casilla «Código» se encuentra por K1704A*CH27009, K1704A o
--     CH27009 (las partes repetidas entre líneas, como JD188927, no se guardan: serían de dos productos).
-- Busca solo por la REFERENCIA (en el nombre o en los códigos), no por nombres parecidos (decisión del 01/12/2026).
-- De la referencia solo cuentan la entera y sus partes con letras y números (K1704A, CH27009, 16916A);
-- «LOC» o «JUG» solos no. Los números solos (73500) solo si la referencia es solo números.
-- Pegada a otras letras del nombre también cuenta (COCINA16916A), pero no pegada a otro número: «916A» (de
-- 008-916A-LOC) no se toma por «16916A».
-- Lo que encuentra no se usa solo: se lista y se decide a mano.
-- =====================================================================
do $$
declare
  -- ---------------------------------------------------------- parámetros
  v_aplicar              boolean := false;            -- ← false = simulación · true = REGISTRAR DE VERDAD
  -- Decisiones del 15/12/2026 con lo que mostró parecidos_LATODERA_COT13614.sql:
  --   1234-8L      → N.º 1939 «COCINA DE JUGUETE GRANDE 51 PIEZAS 1234 8L SY 72» (inactivo): se reactiva y se renombra;
  --   008-917A-LOC → N.º 1936 «MALETÍN COSMETIQUERA INFANTIL 917A» (inactivo): se reactiva y se renombra;
  --   M-635-JUG    → N.º 1627 «JUEGO DE MAQUILLAJE TIPO MALETIN INFANTIL M 635»: suma unidades, conserva su nombre.
  v_usar                 jsonb   := '{"1234-8L": 1939, "008-917A-LOC": 1936, "M-635-JUG": 1627}';  -- es el MISMO producto: referencia → N.º interno
  v_crear_nuevos         text[]  := '{}';             -- es OTRO (se crea nuevo aunque se parezca), p. ej. '{K1704A*CH27009, 73500}'
  v_reactivar_inactivos  boolean := true;             -- true = si uno de v_usar está inactivo, se reactiva (1939 y 1936)
  v_renombrar            text[]  := '{1234-8L, 008-917A-LOC}';  -- de v_usar: cambiarles el nombre a «DESCRIPCIÓN CÓDIGO»
  v_pct_nuevos           numeric := 25;               -- % de ganancia de los nuevos (pedido: subirle un 25 %)
  v_pct_existentes       numeric := 25;               -- % de los que ya existían · null = conservan el suyo
  v_proveedor_id         uuid    := null;             -- solo si avisa de proveedores parecidos y ES uno de ellos: su id
  v_crear_proveedor      boolean := false;            -- true = crear «LA TODERA» aunque haya proveedores parecidos (si avisa y son otros)
  v_seguir_mismo_total   boolean := false;            -- true = seguir aunque haya otro ingreso de $40.475.734 por esas fechas (es otro)
  v_tienda               text    := 'LA VITRINA';
  v_bodega               text    := 'Bodega principal';
  v_proveedor            text    := 'LA TODERA';
  v_nit                  text    := '1000751948';     -- sin el dígito de verificación (-1), como lo guarda el XML
  v_documento            text    := 'COTIZACION C-1-13614';
  v_doc_claves           text[]  := '{COTIZACIONC113614, C113614, 113614, 13614}';
  v_fecha                date    := '2026-12-10';
  v_lineas_papel         integer := 57;
  v_lineas_esperadas     integer := 55;               -- referencias distintas (3+36 y 27+28 van juntas)
  v_unidades_esperadas   integer := 1249;
  v_total_esperado       numeric := 40475734;
  v_nota                 text    := 'Cotización C-1-13614 de LA TODERA (SARY MELIZA CORREA CALLE, NIT 1.000.751.948-1) a nombre de ROBINSON ARLEY GIRALDO PARRA · de contado · sin el 10 % de descuento por pago a 30 días · registrada por script';
  -- ---------------------------------------------------------- trabajo
  v_rows jsonb; v_store uuid; v_owner uuid; v_wh uuid; v_wh_name text; v_sup uuid; v_sup_new boolean := false;
  v_auto boolean; v_def_pct numeric; v_pn numeric; v_step integer; v_dir text; v_basis text;
  v_n integer; v_q bigint; v_t numeric; v_prob text[] := '{}'; v_aviso text[] := '{}';
  r record; pr record; pu record; v_id uuid; v_val text; v_key text; v_lista text; v_parecidos jsonb;
  v_ids jsonb := '{}'; v_nuevo jsonb := '{}'; v_elegido jsonb := '{}'; v_inactive jsonb := '{}'; v_before jsonb := '{}'; v_renombra jsonb := '{}';
  v_items jsonb := '[]'; v_codes jsonb := '[]'; v_res jsonb; v_purchase uuid; v_base numeric; v_exp numeric; v_lvl integer;
  v_mk numeric; v_price numeric; v_resumen text[] := '{}'; v_created integer := 0; v_reused integer := 0; v_reactivated integer := 0;
  v_fmt text;
begin
  select coalesce(jsonb_agg(jsonb_build_object('linea', linea, 'papel', papel, 'ref', ref, 'descripcion', descripcion,
                                               'cantidad', cantidad, 'costo', costo) order by linea), '[]'::jsonb)
  into v_rows
  from (values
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
  ) as d(linea, papel, ref, descripcion, cantidad, costo);

  -- 1. Los datos cuadran con el papel, y las decisiones nombran referencias que están en él.
  select count(*), sum((x->>'cantidad')::bigint), sum((x->>'cantidad')::numeric * (x->>'costo')::numeric)
  into v_n, v_q, v_t
  from jsonb_array_elements(v_rows) x;
  if v_n <> v_lineas_esperadas
     or (select count(distinct regexp_replace(upper(x->>'ref'), '[^A-Z0-9]', '', 'g')) from jsonb_array_elements(v_rows) x) <> v_lineas_esperadas then
    raise exception 'Los datos no tienen % referencias distintas (filas %).', v_lineas_esperadas, v_n;
  end if;
  if (select array_agg(t::integer order by t::integer) from jsonb_array_elements(v_rows) x, regexp_split_to_table(x->>'papel', '\+') as t)
     is distinct from array(select generate_series(1, v_lineas_papel)) then
    raise exception 'Las líneas del papel (1 a %) no están todas, o alguna está dos veces.', v_lineas_papel;
  end if;
  if v_q <> v_unidades_esperadas then raise exception 'Las unidades suman %, no %.', v_q, v_unidades_esperadas; end if;
  if v_t <> v_total_esperado then raise exception 'El total da %, no %.', v_t, v_total_esperado; end if;
  if coalesce(v_pct_nuevos, 0) not between 0 and 1000 or coalesce(v_pct_existentes, 0) not between 0 and 1000 then
    raise exception 'Los %% de ganancia deben estar entre 0 y 1000.';
  end if;
  if jsonb_typeof(v_usar) <> 'object' then raise exception 'v_usar debe ser así: ''{"16916A-LOC": 1532}'' (referencia → N.º interno).'; end if;
  for v_key in select key from jsonb_each(v_usar) union all select x from unnest(v_crear_nuevos) x union all select x from unnest(v_renombrar) x loop
    if not exists (select 1 from jsonb_array_elements(v_rows) x
                   where regexp_replace(upper(x->>'ref'), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(v_key), '[^A-Z0-9]', '', 'g')) then
      v_prob := v_prob || ('«' || v_key || '» (en v_usar, v_crear_nuevos o v_renombrar) no es una referencia de la cotización.');
    end if;
  end loop;

  -- 2. Tienda, dueño y bodega (sin adivinar).
  select count(*) into v_n from public.stores s where upper(btrim(s.name)) = upper(btrim(v_tienda));
  if v_n <> 1 then raise exception 'Tiendas con el nombre «%»: % (debe ser 1).', v_tienda, v_n; end if;
  select s.id, s.owner_id into v_store, v_owner from public.stores s where upper(btrim(s.name)) = upper(btrim(v_tienda));
  select count(*) into v_n from public.erp_warehouses w
  where w.store_id = v_store and upper(btrim(w.name)) = upper(btrim(v_bodega)) and w.active and coalesce(w.kind, 'warehouse') = 'warehouse';
  if v_n <> 1 then raise exception 'Bodegas activas con el nombre «%»: % (debe ser 1). Revisa el nombre en Inventario → Bodegas.', v_bodega, v_n; end if;
  select w.id, w.name into v_wh, v_wh_name from public.erp_warehouses w
  where w.store_id = v_store and upper(btrim(w.name)) = upper(btrim(v_bodega)) and w.active and coalesce(w.kind, 'warehouse') = 'warehouse';

  -- Reglas de la tienda: código automático, % por defecto para productos nuevos y redondeo de precios.
  select coalesce(bool_or(cs.enabled), false) into v_auto from public.erp_product_code_settings cs where cs.store_id = v_store;
  select coalesce(ps.default_markup, 15), coalesce(ps.product_round_step, 100), coalesce(ps.product_round_dir, 'nearest'), coalesce(ps.price_cost_basis, 'last')
  into v_def_pct, v_step, v_dir, v_basis
  from (select 1) uno left join public.erp_profit_settings ps on ps.store_id = v_store;
  v_pn := coalesce(v_pct_nuevos, v_def_pct);

  -- 3. Proveedor: el elegido, el del NIT, el de nombre exacto o uno nuevo (nunca dos).
  if v_proveedor_id is not null then
    select id into v_sup from public.erp_suppliers where id = v_proveedor_id and store_id = v_store;
    if v_sup is null then raise exception 'v_proveedor_id no es un proveedor de esta tienda.'; end if;
  else
    -- Por NIT (con o sin el dígito de verificación).
    select count(*), (array_agg(s.id))[1],
           string_agg(s.name || ' (NIT ' || s.nit || ')' || case when s.active then '' else ' (inactivo)' end || ' · id ' || s.id, E'\n· ' order by s.name)
    into v_n, v_sup, v_lista
    from public.erp_suppliers s
    where s.store_id = v_store
      and (regexp_replace(coalesce(s.nit, ''), '[^0-9]', '', 'g') in (v_nit, v_nit || '1')
           or regexp_replace(split_part(coalesce(s.nit, ''), '-', 1), '[^0-9]', '', 'g') = v_nit);
    if v_n > 1 then
      raise exception 'Hay % proveedores con el NIT %:%Pon el id del correcto en v_proveedor_id. No se hizo nada.', v_n, v_nit, E'\n· ' || v_lista || E'\n';
    end if;
    if v_sup is null then
      select count(*) into v_n from public.erp_suppliers where store_id = v_store and upper(btrim(name)) = upper(btrim(v_proveedor));
      if v_n > 1 then raise exception 'Hay % proveedores llamados «%». Pon el id del correcto en v_proveedor_id.', v_n, v_proveedor; end if;
      select id into v_sup from public.erp_suppliers where store_id = v_store and upper(btrim(name)) = upper(btrim(v_proveedor));
    end if;
    if v_sup is null and not v_crear_proveedor then
      select string_agg(s.name || coalesce(' (NIT ' || nullif(btrim(s.nit), '') || ')', '') || case when s.active then '' else ' (inactivo)' end
                        || ' · id ' || s.id, E'\n· ' order by s.name)
      into v_lista
      from public.erp_suppliers s
      where s.store_id = v_store
        and (regexp_replace(translate(upper(s.name || ' ' || coalesce(s.contact_name, '')), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '[^A-Z0-9]', '', 'g') ~ '(TODERA|SARYMELIZA|CORREACALLE)'
             or regexp_replace(coalesce(s.nit, ''), '[^0-9]', '', 'g') like '%' || v_nit || '%');
      if v_lista is not null then
        raise exception 'No hay un proveedor con el NIT % ni llamado exactamente «%», pero hay parecidos:%Si es uno de ellos, pon su id en v_proveedor_id; si son otros, pon v_crear_proveedor := true. No se hizo nada.',
          v_nit, v_proveedor, E'\n· ' || v_lista || E'\n';
      end if;
    end if;
  end if;
  if v_sup is not null and not coalesce((select active from public.erp_suppliers where id = v_sup), false) then
    raise exception 'El proveedor «%» está inactivo. Actívalo en Inventario → Proveedores y vuelve a correr.', (select name from public.erp_suppliers where id = v_sup);
  end if;

  -- 4. Nunca dos veces la misma cotización (ni la misma compra registrada a mano con otro número).
  if v_sup is not null and exists (
    select 1 from public.erp_purchases
    where store_id = v_store and supplier_id = v_sup and status <> 'cancelled'
      and regexp_replace(upper(coalesce(invoice_ref, '')), '[^A-Z0-9]', '', 'g') = any (v_doc_claves)) then
    raise exception 'La % de este proveedor YA está registrada. No se hizo nada.', v_documento;
  end if;
  select string_agg('Ingreso #' || pu2.number || ' · ' || coalesce(sp.name, '—') || ' · documento ' || coalesce(pu2.invoice_ref, '—')
                    || ' · ' || to_char(pu2.invoice_date, 'DD/MM/YYYY') || ' · $' || replace(to_char(pu2.total, 'FM999,999,999'), ',', '.'),
                    E'\n· ' order by pu2.number)
  into v_lista
  from public.erp_purchases pu2 left join public.erp_suppliers sp on sp.id = pu2.supplier_id
  where pu2.store_id = v_store and pu2.status <> 'cancelled'
    and (regexp_replace(upper(coalesce(pu2.invoice_ref, '')), '[^A-Z0-9]', '', 'g') = any (v_doc_claves)
         or (pu2.total = v_total_esperado and pu2.invoice_date between v_fecha - 3 and v_fecha + 3));
  if v_lista is not null and not v_seguir_mismo_total then
    raise exception '¿Ya se registró? Hay ingresos con el número 13614 o de $% por esas fechas:%Si de verdad son otros, pon v_seguir_mismo_total := true. No se hizo nada.',
      replace(to_char(v_total_esperado, 'FM999,999,999'), ',', '.'), E'\n· ' || v_lista || E'\n';
  end if;

  -- 5. Productos que ya traen la referencia de cada línea (sin mayúsculas, tildes, espacios ni guiones, y por partes:
  --    K1704A*CH27009 → K1704A y CH27009; 16916A-LOC → 16916A). Igual que parecidos_LATODERA_COT13614.sql: referencia
  --    en el nombre, código igual o código parecido. No se compara por nombres parecidos (decisión del 01/12/2026).
  with c as (
    select (x->>'linea')::integer as linea,
      array(select distinct y from (
              select regexp_replace(upper(x->>'ref'), '[^A-Z0-9]', '', 'g') as y, true as entera
              union all
              select regexp_replace(upper(t), '[^A-Z0-9]', '', 'g'), false from regexp_split_to_table(x->>'ref', '[^A-Za-z0-9]+') as t
              union all   -- dos partes seguidas, pegadas: JH-46B-2 → JH46B y 46B2
              select upper(a.t || b.t), false
              from regexp_split_to_table(x->>'ref', '[^A-Za-z0-9]+') with ordinality as a(t, n)
              join regexp_split_to_table(x->>'ref', '[^A-Za-z0-9]+') with ordinality as b(t, n) on b.n = a.n + 1
            ) z
            where length(y) >= 3
              and (entera or (y ~ '[A-Z]' and y ~ '[0-9]') or (y !~ '[A-Z]' and upper(x->>'ref') !~ '[A-Z]'))) as partes
    from jsonb_array_elements(v_rows) x
  ),
  p as (
    select pr2.id, pr2.product_no, pr2.name, pr2.sku, pr2.stock, pr2.active, pr2.last_cost, pr2.last_cost_at,
      regexp_replace(translate(upper(pr2.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '[^A-Z0-9]', '', 'g') as nombre_n,
      array(select regexp_replace(w, '[^A-Z0-9]', '', 'g') from regexp_split_to_table(translate(upper(pr2.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '\s+') as w
            union
            select w from regexp_split_to_table(translate(upper(pr2.name), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '[^A-Z0-9]+') as w) as palabras,
      array_remove(
        array[regexp_replace(upper(coalesce(pr2.sku, '')), '[^A-Z0-9]', '', 'g'), regexp_replace(upper(coalesce(pr2.barcode, '')), '[^A-Z0-9]', '', 'g')]
        || array(select regexp_replace(upper(lc), '[^A-Z0-9]', '', 'g') from unnest(coalesce(pr2.legacy_codes, '{}'::text[])) as lc)
        || array(select regexp_replace(upper(sm.supplier_code), '[^A-Z0-9]', '', 'g') from public.erp_supplier_item_map sm where sm.product_id = pr2.id),
        '') as codigos
    from public.products pr2
    where pr2.store_id = v_store
  ),
  m as (
    select c.linea, p.*,
      array_remove(array[
        case when c.partes && p.palabras
               or exists (select 1 from unnest(c.partes) y where y ~ '[A-Z]' and y ~ '[0-9]' and length(y) >= 4 and p.nombre_n ~ (case when y ~ '^[0-9]' then '(^|[^0-9])' else '' end || y || case when y ~ '[0-9]$' then '($|[^0-9])' else '' end))
             then 'referencia en el nombre' end,
        case when c.partes && p.codigos then 'código igual' end,
        case when not (c.partes && p.codigos)
               and exists (select 1 from unnest(c.partes) y, unnest(p.codigos) k
                           where y ~ '[A-Z]' and y ~ '[0-9]' and length(y) >= 4 and k ~ (case when y ~ '^[0-9]' then '(^|[^0-9])' else '' end || y || case when y ~ '[0-9]$' then '($|[^0-9])' else '' end))
             then 'código parecido' end
      ], null) as razones
    from c cross join p
  )
  select coalesce(jsonb_object_agg(z.linea::text, z.items), '{}'::jsonb)
  into v_parecidos
  from (
    select m.linea,
      jsonb_agg(jsonb_build_object('no', m.product_no, 'name', m.name, 'sku', m.sku, 'stock', coalesce(m.stock, 0),
                  'active', coalesce(m.active, true), 'cost', m.last_cost, 'at', to_char(m.last_cost_at, 'DD/MM/YYYY'),
                  'por', array_to_string(m.razones, ' + '))
                order by case when 'referencia en el nombre' = any (m.razones) then 1 when 'código igual' = any (m.razones) then 2 else 3 end,
                         m.name) as items
    from m
    where cardinality(m.razones) > 0
    group by m.linea
  ) z;

  -- 6. Cada línea: el producto que se eligió (v_usar), uno nuevo (v_crear_nuevos o sin parecidos), o se detiene.
  for r in select (x->>'linea')::integer as linea, x->>'papel' as papel, x->>'ref' as ref, x->>'descripcion' as descripcion,
                  (x->>'cantidad')::integer as cantidad, (x->>'costo')::numeric as costo,
                  regexp_replace(upper(x->>'ref'), '[^A-Z0-9]', '', 'g') as ref_n
           from jsonb_array_elements(v_rows) x order by 1 loop
    v_id := null;
    v_val := null;
    select e.value #>> '{}' into v_val from jsonb_each(v_usar) e
    where regexp_replace(upper(e.key), '[^A-Z0-9]', '', 'g') = r.ref_n limit 1;
    if v_val is not null then
      if exists (select 1 from unnest(v_crear_nuevos) x where regexp_replace(upper(x), '[^A-Z0-9]', '', 'g') = r.ref_n) then
        v_prob := v_prob || (r.ref || ': está en v_usar y en v_crear_nuevos; deja solo una de las dos.');
        continue;
      end if;
      select count(*), (array_agg(p2.id))[1] into v_n, v_id
      from public.products p2
      where p2.store_id = v_store and (p2.product_no::text = btrim(v_val) or upper(btrim(coalesce(p2.sku, ''))) = upper(btrim(v_val)));
      if v_n <> 1 then
        v_prob := v_prob || (r.ref || ': en v_usar pusiste «' || v_val || '», pero '
                             || case when v_n = 0 then 'no hay ningún producto con ese N.º interno o código.'
                                     else 'hay ' || v_n || ' productos con ese N.º o código.' end);
        continue;
      end if;
      v_elegido := v_elegido || jsonb_build_object(r.linea::text, true);
      if not coalesce((select active from public.products where id = v_id), true) then
        v_inactive := v_inactive || jsonb_build_object(r.linea::text, true);
        if not v_reactivar_inactivos then
          v_prob := v_prob || (r.ref || ': el producto elegido está inactivo (pon v_reactivar_inactivos := true para reactivarlo).');
        end if;
      end if;
      v_ids := v_ids || jsonb_build_object(r.linea::text, v_id);
    elsif exists (select 1 from unnest(v_crear_nuevos) x where regexp_replace(upper(x), '[^A-Z0-9]', '', 'g') = r.ref_n) then
      v_nuevo := v_nuevo || jsonb_build_object(r.linea::text, true);
    elsif v_parecidos ? r.linea::text then
      select string_agg(format('N.º %s · %s [%s]%s · %s und.%s · %s',
               coalesce(e->>'no', '—'), e->>'name', coalesce(e->>'sku', '—'),
               case when (e->>'active')::boolean then '' else ' (INACTIVO)' end,
               e->>'stock',
               case when e->>'cost' is not null
                    then ' · último costo $' || replace(to_char((e->>'cost')::numeric, 'FM999,999,999'), ',', '.') || coalesce(' (' || (e->>'at') || ')', '')
                    else '' end,
               e->>'por'), E'\n      ' order by n)
      into v_lista
      from jsonb_array_elements(v_parecidos->(r.linea::text)) with ordinality as z(e, n)
      where n <= 12;
      v_n := jsonb_array_length(v_parecidos->(r.linea::text));
      v_prob := v_prob || ('línea ' || r.papel || ' · ' || r.ref || ' ' || r.descripcion || ' (' || r.cantidad || ' und. a $'
                           || replace(to_char(r.costo, 'FM999,999,999'), ',', '.') || '): su referencia ya está en ' || v_n
                           || case when v_n = 1 then ' producto:' else ' productos:' end || E'\n      ' || v_lista
                           || case when v_n > 12 then E'\n      … y ' || (v_n - 12) || ' más (míralos con parecidos_LATODERA_COT13614.sql)' else '' end);
    else
      v_nuevo := v_nuevo || jsonb_build_object(r.linea::text, true);
    end if;
  end loop;
  -- Un mismo producto no puede recibir dos líneas de la cotización.
  select string_agg(x.lineas, ' · ') into v_lista from (
    select 'líneas ' || string_agg(j.key, ' y ' order by j.key::integer) || ' → ' || min(p3.name) as lineas
    from jsonb_each(v_ids) j join public.products p3 on p3.id = (j.value #>> '{}')::uuid
    group by p3.id having count(*) > 1) x;
  if v_lista is not null then
    v_prob := v_prob || ('Dos líneas caen en el mismo producto: ' || v_lista || '. Revisa v_usar.');
  end if;
  -- Renombrar: solo productos que ya existían (v_usar), y sin repetir el nombre de otro producto.
  for r in select (x->>'linea')::integer as linea, x->>'ref' as ref, upper(btrim((x->>'descripcion') || ' ' || (x->>'ref'))) as nuevo
           from jsonb_array_elements(v_rows) x
           where exists (select 1 from unnest(v_renombrar) z where regexp_replace(upper(z), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(x->>'ref'), '[^A-Z0-9]', '', 'g')) loop
    if not (v_ids ? r.linea::text) then
      v_prob := v_prob || (r.ref || ': está en v_renombrar pero no en v_usar (solo se renombra un producto que ya existe).');
    elsif exists (select 1 from public.products o where o.store_id = v_store and upper(btrim(o.name)) = r.nuevo and o.id <> (v_ids->>(r.linea::text))::uuid) then
      v_prob := v_prob || (r.ref || ': ya hay otro producto llamado «' || r.nuevo || '»; no se puede renombrar con ese nombre.');
    else
      v_renombra := v_renombra || jsonb_build_object(r.linea::text, r.nuevo);
    end if;
  end loop;
  if array_length(v_prob, 1) > 0 then
    select count(*), string_agg(x->>'papel' || ' ' || (x->>'ref'), ', ' order by (x->>'linea')::integer) into v_n, v_lista
    from jsonb_array_elements(v_rows) x where v_nuevo ? (x->>'linea');
    raise exception '%', 'No se hizo nada. Revisa:'
      || E'\n· ' || array_to_string(v_prob, E'\n· ')
      || case when v_lista is not null then E'\n\nSu referencia no está en ningún producto (se crearían ' || v_n || ' nuevos): ' || v_lista else '' end
      || E'\n\nPara cada línea encontrada, decide (o dime cuál es cuál y lo ajusto):'
      || E'\n  es el MISMO producto → v_usar := ''{"16916A-LOC": 1532}''   (referencia → N.º interno)'
      || E'\n  es OTRO              → v_crear_nuevos := ''{16916A-LOC}''';
  end if;

  -- Antes de tocar nada: existencias, precios y % de los que ya existían (para comprobar que se SUMA).
  for r in select j.key as linea, (j.value #>> '{}')::uuid as id from jsonb_each(v_ids) j loop
    select p4.* into pr from public.products p4 where p4.id = r.id;
    v_before := v_before || jsonb_build_object(r.linea, jsonb_build_object(
      'total', coalesce(pr.stock, 0),
      'bodega', coalesce((select qty from public.erp_stock_levels where warehouse_id = v_wh and product_id = r.id), 0),
      'prices', jsonb_build_array(pr.price_1, pr.price_2, pr.price_3, pr.price_4, pr.price_5),
      'markups', jsonb_build_array(pr.markup_1, pr.markup_2, pr.markup_3, pr.markup_4, pr.markup_5),
      'name', pr.name, 'active', coalesce(pr.active, true)));
  end loop;

  -- 7. Actuar como el dueño (igual que si lo hiciera desde la app, con sus permisos y su auditoría).
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform set_config('role', 'authenticated', true);

  if v_sup is null then
    insert into public.erp_suppliers (store_id, name, nit, contact_name, phone, email, address, payment_days, active, notes)
    values (v_store, upper(btrim(v_proveedor)), v_nit, 'SARY MELIZA CORREA CALLE', '3137803140', 'facturacion.latodera@gmail.com',
            'CRA 59 N 48 16, Medellín', 0, true,
            'IMPORTACIONES LA TODERA · comercio al por mayor y al detal · NIT 1.000.751.948-1 · creado con la ' || v_documento
            || ' del ' || to_char(v_fecha, 'DD/MM/YYYY') || '.')
    returning id into v_sup;
    v_sup_new := true;
  end if;

  for r in select (x->>'linea')::integer as linea, x->>'papel' as papel, x->>'ref' as ref, x->>'descripcion' as descripcion,
                  (x->>'cantidad')::integer as cantidad, (x->>'costo')::numeric as costo
           from jsonb_array_elements(v_rows) x order by 1 loop
    if v_ids ? r.linea::text then
      v_id := (v_ids->>(r.linea::text))::uuid;
      v_reused := v_reused + 1;
      if v_inactive ? r.linea::text then
        update public.products set active = true, updated_at = now() where id = v_id and store_id = v_store;
        v_reactivated := v_reactivated + 1;
      end if;
      if v_renombra ? r.linea::text then
        update public.products set name = v_renombra->>(r.linea::text), updated_at = now() where id = v_id and store_id = v_store;
      end if;
    else
      -- Igual que Productos → Crear: costo y precios en 0 (los pone el ingreso) y el % ya puesto.
      -- Con códigos automáticos el código lo arma la base (prefijo + N.º); si no, la referencia.
      v_val := regexp_replace(upper(btrim(r.ref)), '[^A-Z0-9-]', '-', 'g');
      insert into public.products (store_id, name, sku, description, cost_price, price_1, price_2, price_3, price_4, price_5,
                                   price_retail, price_wholesale, min_wholesale, stock, active,
                                   markup_1, markup_2, markup_3, markup_4, markup_5)
      values (v_store, upper(btrim(r.descripcion || ' ' || r.ref)),
              case when v_auto or exists (select 1 from public.products o where o.store_id = v_store and upper(btrim(o.sku)) = v_val) then null else v_val end,
              '', 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, true, v_pn, v_pn, v_pn, v_pn, v_pn)
      returning id into v_id;
      v_ids := v_ids || jsonb_build_object(r.linea::text, v_id);
      v_before := v_before || jsonb_build_object(r.linea::text, jsonb_build_object('total', 0, 'bodega', 0));
      v_created := v_created + 1;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', v_id, 'qty', r.cantidad, 'unit_cost', r.costo, 'tax_rate', 0, 'warehouse_id', v_wh));
    -- Códigos del proveedor: el código tal cual y, si trae «*», cada parte (K1704A*CH27009 → K1704A y CH27009),
    -- menos las partes que también están en otra línea (JD188927, DS-211, JH-46B-2, CH26504: serían de dos productos).
    -- Un código que este proveedor ya tiene puesto a OTRO producto no se pisa: se avisa.
    for v_val in
      select distinct q.cd from (
        select upper(btrim(r.ref)) as cd
        union all
        select upper(btrim(t)) from regexp_split_to_table(r.ref, '\*') as t where position('*' in r.ref) > 0
      ) q
      where q.cd <> ''
        and (q.cd = upper(btrim(r.ref))
             or regexp_replace(q.cd, '[^A-Z0-9]', '', 'g') not in (
                  select regexp_replace(upper(t2), '[^A-Z0-9]', '', 'g')
                  from jsonb_array_elements(v_rows) o, regexp_split_to_table(o->>'ref', '\*') as t2
                  where (o->>'linea')::integer <> r.linea))
      order by 1
    loop
      if exists (select 1 from public.erp_supplier_item_map sm
                 where sm.supplier_id = v_sup and upper(btrim(sm.supplier_code)) = v_val and sm.product_id <> v_id) then
        v_aviso := v_aviso || ('línea ' || r.papel || ': el código «' || v_val || '» de LA TODERA ya es de otro producto; no se cambió.');
      else
        v_codes := v_codes || jsonb_build_array(jsonb_build_object('code', v_val, 'product_id', v_id, 'description', upper(r.descripcion)));
      end if;
    end loop;
  end loop;

  -- Los que ya existían pasan a 25 % ANTES del ingreso, para que sus precios salgan del costo nuevo con ese %.
  if v_pct_existentes is not null then
    update public.products
    set markup_1 = v_pct_existentes, markup_2 = v_pct_existentes, markup_3 = v_pct_existentes, markup_4 = v_pct_existentes, markup_5 = v_pct_existentes
    where store_id = v_store
      and id in (select (j.value #>> '{}')::uuid from jsonb_each(v_ids) j where v_elegido ? j.key);
  end if;

  v_purchase := public.erp_receive_invoice(
    p_store => v_store, p_supplier => v_sup, p_invoice_ref => v_documento, p_invoice_date => v_fecha,
    p_payment_type => 'cash', p_due_date => null, p_notes => v_nota, p_checked_by => null, p_items => v_items);

  if jsonb_array_length(v_codes) > 0 then
    v_res := public.erp_supplier_item_map_save(v_store, v_sup, v_codes);
    if not coalesce((v_res->>'ok')::boolean, false) then
      raise exception 'No se guardaron los códigos del proveedor: %. No se hizo nada.', coalesce(v_res->>'message', v_res::text);
    end if;
  end if;

  -- Volver a ser el administrador de la base para revisar todo.
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- 8. Comprobar todo antes de dejarlo guardado.
  select * into pu from public.erp_purchases where id = v_purchase;
  if pu.id is null then raise exception 'No quedó la compra.'; end if;
  if pu.total <> v_total_esperado or coalesce(pu.tax, 0) <> 0 or pu.subtotal <> v_total_esperado then
    raise exception 'Total de la compra: % (esperado %).', pu.total, v_total_esperado;
  end if;
  if pu.payment_type <> 'cash' or pu.due_date is not null or pu.invoice_date <> v_fecha or pu.supplier_id <> v_sup or pu.warehouse_id <> v_wh then
    raise exception 'La compra no quedó como se esperaba (pago %, vence %, fecha %).', pu.payment_type, pu.due_date, pu.invoice_date;
  end if;
  select count(*), sum(qty), count(distinct product_id) into v_n, v_q, v_t from public.erp_purchase_items where purchase_id = v_purchase;
  if v_n <> v_lineas_esperadas or v_q <> v_unidades_esperadas or v_t <> v_lineas_esperadas then
    raise exception 'Líneas: % con % und. (esperado % con %).', v_n, v_q, v_lineas_esperadas, v_unidades_esperadas;
  end if;
  if exists (select 1 from public.erp_purchase_items where purchase_id = v_purchase and (line_total <> qty * unit_cost or warehouse_id <> v_wh)) then
    raise exception 'Alguna línea no da cantidad × costo o no va a la bodega elegida.';
  end if;
  if exists (select 1 from public.erp_payables where purchase_id = v_purchase and status <> 'void' and balance > 0) then
    raise exception 'Quedó una cuenta por pagar abierta, y es de contado.';
  end if;
  if (select count(*) from public.inventory_movements where ref_type = 'purchase' and ref_id = v_purchase) <> v_lineas_esperadas
     or (select sum(qty) from public.inventory_movements where ref_type = 'purchase' and ref_id = v_purchase) <> v_unidades_esperadas then
    raise exception 'El kardex no tiene las % entradas.', v_lineas_esperadas;
  end if;
  if (select count(*) from public.erp_supplier_item_map sm
      join jsonb_array_elements(v_codes) cj on sm.supplier_code = cj->>'code' and sm.product_id = (cj->>'product_id')::uuid
      where sm.supplier_id = v_sup) <> jsonb_array_length(v_codes) then
    raise exception 'Los códigos del proveedor no quedaron todos.';
  end if;

  for r in select (x->>'linea')::integer as linea, x->>'papel' as papel, x->>'ref' as ref, (x->>'cantidad')::integer as cantidad,
                  (x->>'costo')::numeric as costo
           from jsonb_array_elements(v_rows) x order by 1 loop
    select p5.* into pr from public.products p5 where p5.id = (v_ids->>(r.linea::text))::uuid;
    if coalesce(pr.stock, 0) <> (v_before #>> array[r.linea::text, 'total'])::numeric + r.cantidad then
      raise exception '%: existencias totales % (esperado % + %).', r.ref, pr.stock, v_before #>> array[r.linea::text, 'total'], r.cantidad;
    end if;
    if coalesce((select qty from public.erp_stock_levels where warehouse_id = v_wh and product_id = pr.id), 0)
       <> (v_before #>> array[r.linea::text, 'bodega'])::numeric + r.cantidad then
      raise exception '%: la bodega no sumó % unidades.', r.ref, r.cantidad;
    end if;
    if coalesce(pr.last_cost, 0) <> r.costo then raise exception '%: último costo % (esperado %).', r.ref, pr.last_cost, r.costo; end if;
    if v_renombra ? r.linea::text and pr.name is distinct from v_renombra->>(r.linea::text) then
      raise exception '%: el nombre quedó «%» (esperado «%»).', r.ref, pr.name, v_renombra->>(r.linea::text);
    end if;
    if v_inactive ? r.linea::text and not coalesce(pr.active, false) then raise exception '%: no quedó activo.', r.ref; end if;
    if v_nuevo ? r.linea::text or v_pct_existentes is not null then
      v_mk := case when v_nuevo ? r.linea::text then v_pn else v_pct_existentes end;
      if (pr.markup_1, pr.markup_2, pr.markup_3, pr.markup_4, pr.markup_5) is distinct from (v_mk, v_mk, v_mk, v_mk, v_mk) then
        raise exception '%: el %% de ganancia no quedó en %.', r.ref, v_mk;
      end if;
    end if;
    -- Precio de cada nivel = costo × (1 + %) con el redondeo de la tienda (sin % = no cambia).
    v_base := case when v_basis = 'last' and coalesce(pr.last_cost, 0) > 0 then pr.last_cost else pr.cost_price end;
    for v_lvl in 1..5 loop
      v_mk := case v_lvl when 1 then pr.markup_1 when 2 then pr.markup_2 when 3 then pr.markup_3 when 4 then pr.markup_4 else pr.markup_5 end;
      v_price := case v_lvl when 1 then pr.price_1 when 2 then pr.price_2 when 3 then pr.price_3 when 4 then pr.price_4 else pr.price_5 end;
      v_exp := case when v_mk is not null then public.erp__round_step(round(v_base * (1 + v_mk / 100), 0), v_step, v_dir)
                    else (v_before #>> array[r.linea::text, 'prices', (v_lvl - 1)::text])::numeric end;
      if v_price is distinct from v_exp then
        if v_nuevo ? r.linea::text then
          raise exception '%: precio % = % (esperado % = % × (1 + % %%)).', r.ref, v_lvl, v_price, v_exp, v_base, v_mk;
        end if;
        v_aviso := v_aviso || (r.ref || ': precio ' || v_lvl || ' quedó en $' || replace(to_char(v_price, 'FM999,999,999'), ',', '.')
                               || ' (con su % daría $' || replace(to_char(v_exp, 'FM999,999,999'), ',', '.') || '): revísalo en Productos.');
      end if;
    end loop;
    v_resumen := v_resumen || format('%s · %s → %s «%s» N.º %s [%s] · %s und. a $%s · %s → precio $%s%s',
      r.papel, r.ref,
      case when v_nuevo ? r.linea::text then 'NUEVO' else 'YA EXISTÍA' end,
      pr.name, coalesce(pr.product_no::text, '—'), coalesce(pr.sku, '—'), r.cantidad,
      replace(to_char(r.costo, 'FM999,999,999'), ',', '.'),
      case when pr.markup_1 is null then 'sin %' else trim(to_char(pr.markup_1, 'FM9990.99'), '.') || ' %' end,
      replace(to_char(pr.price_1, 'FM999,999,999'), ',', '.'),
      case when v_nuevo ? r.linea::text then ''
           else ' (antes $' || replace(to_char((v_before #>> array[r.linea::text, 'prices', '0'])::numeric, 'FM999,999,999'), ',', '.')
                || coalesce(' con ' || trim(to_char((v_before #>> array[r.linea::text, 'markups', '0'])::numeric, 'FM9990.99'), '.') || ' %', '')
                || '; existencias ' || (v_before #>> array[r.linea::text, 'total']) || ' → ' || coalesce(pr.stock, 0)
                || case when v_inactive ? r.linea::text then '; REACTIVADO' else '' end
                || case when v_renombra ? r.linea::text then '; RENOMBRADO, antes «' || (v_before #>> array[r.linea::text, 'name']) || '»' else '' end
                || ')' end);
  end loop;

  v_fmt := format('Ingreso #%s · %s de %s%s · %s líneas del papel en %s referencias (%s nuevas, %s ya existían%s) · %s und. a %s · $%s DE CONTADO (sin cuenta por pagar) · %s códigos del proveedor guardados',
    pu.number, v_documento, (select name from public.erp_suppliers where id = v_sup), case when v_sup_new then ' (proveedor NUEVO)' else '' end,
    v_lineas_papel, v_lineas_esperadas, v_created, v_reused,
    case when v_reactivated > 0 then ', ' || v_reactivated || ' reactivados' else '' end
      || case when (select count(*) from jsonb_object_keys(v_renombra)) > 0 then ', ' || (select count(*) from jsonb_object_keys(v_renombra)) || ' renombrados' else '' end,
    replace(to_char(v_unidades_esperadas, 'FM999,999'), ',', '.'), v_wh_name, replace(to_char(v_total_esperado, 'FM999,999,999'), ',', '.'),
    jsonb_array_length(v_codes))
    || E'\n' || array_to_string(v_resumen, E'\n')
    || case when array_length(v_aviso, 1) > 0 then E'\n⚠ ' || array_to_string(v_aviso, E'\n⚠ ') else '' end;

  if not v_aplicar then
    raise exception 'SIMULACIÓN OK (no se guardó nada): %', v_fmt
      using hint = 'Si todo está bien, cambia v_aplicar a true y dale Run otra vez. Los N.º internos de los nuevos pueden salir distintos al guardar.';
  end if;
  raise notice 'LISTO: %', v_fmt;
end $$;

-- Revisión (solo sale si se guardó): las 55 líneas del ingreso con sus existencias y precios de ahora.
select pu.number as ingreso, pu.invoice_ref as documento, s.name as proveedor, to_char(pu.invoice_date, 'DD/MM/YYYY') as fecha,
       pu.payment_type as pago, p.product_no as n_interno, p.name as producto, p.sku as codigo,
       i.qty as cantidad, i.unit_cost as costo, i.line_total as subtotal, p.stock as existencias, p.price_1 as precio_1, pu.total as total_ingreso
from public.erp_purchases pu
join public.stores st on st.id = pu.store_id and upper(btrim(st.name)) = 'LA VITRINA'
join public.erp_suppliers s on s.id = pu.supplier_id
join public.erp_purchase_items i on i.purchase_id = pu.id
join public.products p on p.id = i.product_id
where regexp_replace(upper(coalesce(pu.invoice_ref, '')), '[^A-Z0-9]', '', 'g') = 'COTIZACIONC113614' and pu.status <> 'cancelled'
order by p.name;
