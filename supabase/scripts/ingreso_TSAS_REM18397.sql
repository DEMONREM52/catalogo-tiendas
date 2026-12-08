-- INGRESO · REMISIÓN 18397 de «T-SAS» · 30/11/2026 · a nombre de ROBINSON ARLEY GIRALDO (C.C. Manhattan BG 802), asesor ANDRES DUQUE
-- 11 referencias · 273 und. · $6.915.000 · a crédito 30 días (30/11/2026 → 30/12/2026).
-- Entra a la Bodega principal de LA VITRINA (como la COT 1707, que venía al mismo nombre).
-- OJO: la remisión dice «no se aceptan reclamos ni devoluciones pasados 3 días»: revisen la mercancía YA.
-- Las líneas 5, 6 y 7 son LUCES LED de referencias distintas (2835, GC-567/2835 y GC-576): quedan como 3 productos.
--
-- Cómo usarlo:
--   0. Corre primero parecidos_TSAS_REM18397.sql (solo lectura): muestra en una tabla qué se parece a qué.
--   1. Copia TODO este archivo en Supabase → SQL Editor y dale Run. Viene en SIMULACIÓN (no guarda nada).
--      · Si la referencia de un producto ya está en otro (en su nombre o en sus códigos), se DETIENE y los lista.
--        Para cada uno se decide:
--          es el MISMO → v_usar         := '{"GC-128": 1532}'  (referencia → N.º interno del que ya existe)
--          es OTRO     → v_crear_nuevos := '{GC-128}'          (se crea nuevo aunque se parezca)
--      · Si todo cuadra, termina con «SIMULACIÓN OK (no se guardó nada): …» y dice cómo queda cada producto.
--   2. Si está bien, cambia v_aplicar a true (línea marcada con ←) y dale Run otra vez.
-- Es un solo bloque: si algo falla, no queda nada guardado. Si la remisión ya está registrada, se detiene.
--
-- Al guardar hace lo mismo que Inventario → Ingresos:
--   · crea el proveedor T-SAS (crédito 30 días; NIT pendiente: la remisión no lo trae), si no existe ya. Si hay uno
--     PARECIDO (p. ej. «T SAS» o «TSAS S.A.S.») se detiene y lo muestra: pon su id en v_proveedor_id;
--   · crea los productos nuevos como «DESCRIPCIÓN REFERENCIA» (p. ej. BATERIA PARA CARRO GC-128), con el código
--     automático de la tienda y el % de ganancia por defecto de la tienda (o el de v_pct_nuevos);
--   · registra el ingreso: suma existencias en la bodega, kardex, último costo, precios por % y cuenta por pagar;
--   · guarda la referencia como código del proveedor T-SAS: con la casilla «Código» se encuentra por GC-128, DM-12…
-- Busca solo por la REFERENCIA (en el nombre o en los códigos), no por nombres parecidos (decisión del 01/12/2026).
-- De la referencia solo cuentan la entera y sus partes con letras y números (GC567, SERIES11); «TECLADO» o «MINI»
-- solos no (traerían todos los teclados). Los números solos (2835, 658) solo si la referencia es solo números.
-- Lo que encuentra no se usa solo: se lista y se decide a mano.
-- =====================================================================
do $$
declare
  -- ---------------------------------------------------------- parámetros
  v_aplicar              boolean := false;            -- ← false = simulación · true = REGISTRAR DE VERDAD
  v_usar                 jsonb   := '{}';             -- es el MISMO producto: '{"REFERENCIA": N.º interno}', p. ej. '{"GC-128": 1532, "DM-12": 1610}'
  v_crear_nuevos         text[]  := '{}';             -- es OTRO (se crea nuevo aunque se parezca), p. ej. '{2835, GC-576}'
  v_reactivar_inactivos  boolean := false;            -- true = si uno de v_usar está inactivo, se reactiva
  v_pct_nuevos           numeric := null;             -- % de ganancia de los nuevos · null = el «% por defecto» de la tienda
  v_pct_existentes       numeric := null;             -- % de los que ya existían · null = conservan el suyo
  v_proveedor_id         uuid    := null;             -- solo si avisa de proveedores parecidos y ES uno de ellos: su id
  v_crear_proveedor      boolean := false;            -- true = crear «T-SAS» aunque haya proveedores parecidos (si avisa y son otros)
  v_seguir_mismo_total   boolean := false;            -- true = seguir aunque haya otro ingreso de $6.915.000 por esas fechas (es otro)
  v_tienda               text    := 'LA VITRINA';
  v_bodega               text    := 'Bodega principal';
  v_proveedor            text    := 'T-SAS';
  v_documento            text    := 'REMISION 18397';
  v_fecha                date    := '2026-11-30';
  v_vence                date    := '2026-12-30';
  v_plazo                integer := 30;
  v_lineas_esperadas     integer := 11;
  v_unidades_esperadas   integer := 273;
  v_total_esperado       numeric := 6915000;
  v_nota                 text    := 'Remisión 18397 de T-SAS a nombre de ROBINSON ARLEY GIRALDO (C.C. Manhattan BG 802) · asesor ANDRES DUQUE · registrada por script';
  -- ---------------------------------------------------------- trabajo
  v_rows jsonb; v_store uuid; v_owner uuid; v_wh uuid; v_wh_name text; v_sup uuid; v_sup_new boolean := false;
  v_auto boolean; v_def_pct numeric; v_pn numeric; v_step integer; v_dir text; v_basis text;
  v_doc_n text; v_doc_num text; v_n integer; v_q bigint; v_t numeric; v_prob text[] := '{}'; v_aviso text[] := '{}';
  r record; pr record; pu record; v_id uuid; v_val text; v_key text; v_lista text; v_parecidos jsonb;
  v_ids jsonb := '{}'; v_nuevo jsonb := '{}'; v_elegido jsonb := '{}'; v_inactive jsonb := '{}'; v_before jsonb := '{}';
  v_items jsonb := '[]'; v_codes jsonb := '[]'; v_res jsonb; v_purchase uuid; v_base numeric; v_exp numeric; v_lvl integer;
  v_mk numeric; v_price numeric; v_resumen text[] := '{}'; v_created integer := 0; v_reused integer := 0; v_reactivated integer := 0;
  v_fmt text;
begin
  select coalesce(jsonb_agg(jsonb_build_object('linea', linea, 'ref', ref, 'descripcion', descripcion, 'cantidad', cantidad, 'costo', costo) order by linea), '[]'::jsonb)
  into v_rows
  from (values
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
  ) as d(linea, ref, descripcion, cantidad, costo);

  -- 1. Los datos de la remisión cuadran, y las decisiones nombran referencias que están en ella.
  select count(*), sum((x->>'cantidad')::bigint), sum((x->>'cantidad')::numeric * (x->>'costo')::numeric)
  into v_n, v_q, v_t
  from jsonb_array_elements(v_rows) x;
  if v_n <> v_lineas_esperadas
     or (select count(distinct regexp_replace(upper(x->>'ref'), '[^A-Z0-9]', '', 'g')) from jsonb_array_elements(v_rows) x) <> v_lineas_esperadas then
    raise exception 'Los datos no tienen % referencias distintas (filas %).', v_lineas_esperadas, v_n;
  end if;
  if v_q <> v_unidades_esperadas then raise exception 'Las unidades suman %, no %.', v_q, v_unidades_esperadas; end if;
  if v_t <> v_total_esperado then raise exception 'El total da %, no %.', v_t, v_total_esperado; end if;
  if v_vence <> v_fecha + v_plazo then
    raise exception 'Fechas: documento %, vence %, plazo % días no cuadran.', v_fecha, v_vence, v_plazo;
  end if;
  if coalesce(v_pct_nuevos, 0) not between 0 and 1000 or coalesce(v_pct_existentes, 0) not between 0 and 1000 then
    raise exception 'Los %% de ganancia deben estar entre 0 y 1000.';
  end if;
  if jsonb_typeof(v_usar) <> 'object' then raise exception 'v_usar debe ser así: ''{"GC-128": 1532}'' (referencia → N.º interno).'; end if;
  for v_key in select key from jsonb_each(v_usar) union all select x from unnest(v_crear_nuevos) x loop
    if not exists (select 1 from jsonb_array_elements(v_rows) x
                   where regexp_replace(upper(x->>'ref'), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(v_key), '[^A-Z0-9]', '', 'g')) then
      v_prob := v_prob || ('«' || v_key || '» (en v_usar o v_crear_nuevos) no es una referencia de la remisión.');
    end if;
  end loop;
  v_doc_n := regexp_replace(upper(v_documento), '[^A-Z0-9]', '', 'g');      -- REMISION18397
  v_doc_num := regexp_replace(v_documento, '[^0-9]', '', 'g');              -- 18397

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

  -- 3. Proveedor: el elegido, el de nombre exacto o uno nuevo (nunca dos).
  if v_proveedor_id is not null then
    select id into v_sup from public.erp_suppliers where id = v_proveedor_id and store_id = v_store;
    if v_sup is null then raise exception 'v_proveedor_id no es un proveedor de esta tienda.'; end if;
  else
    select count(*) into v_n from public.erp_suppliers where store_id = v_store and upper(btrim(name)) = upper(btrim(v_proveedor));
    if v_n > 1 then raise exception 'Hay % proveedores llamados «%». Pon el id del correcto en v_proveedor_id.', v_n, v_proveedor; end if;
    select id into v_sup from public.erp_suppliers where store_id = v_store and upper(btrim(name)) = upper(btrim(v_proveedor));
    if v_sup is null and not v_crear_proveedor then
      select string_agg(s.name || coalesce(' (NIT ' || nullif(btrim(s.nit), '') || ')', '') || case when s.active then '' else ' (inactivo)' end
                        || ' · id ' || s.id, E'\n· ' order by s.name)
      into v_lista
      from public.erp_suppliers s
      where s.store_id = v_store
        and regexp_replace(upper(s.name), '[^A-Z0-9]', '', 'g') like '%' || regexp_replace(upper(v_proveedor), '[^A-Z0-9]', '', 'g') || '%';
      if v_lista is not null then
        raise exception 'No hay un proveedor llamado exactamente «%», pero hay parecidos:%Si es uno de ellos, pon su id en v_proveedor_id; si son otros, pon v_crear_proveedor := true. No se hizo nada.',
          v_proveedor, E'\n· ' || v_lista || E'\n';
      end if;
    end if;
  end if;
  if v_sup is not null and not coalesce((select active from public.erp_suppliers where id = v_sup), false) then
    raise exception 'El proveedor «%» está inactivo. Actívalo en Inventario → Proveedores y vuelve a correr.', (select name from public.erp_suppliers where id = v_sup);
  end if;

  -- 4. Nunca dos veces la misma remisión (ni la misma compra registrada a mano con otro número).
  if v_sup is not null and exists (
    select 1 from public.erp_purchases
    where store_id = v_store and supplier_id = v_sup and status <> 'cancelled'
      and regexp_replace(upper(coalesce(invoice_ref, '')), '[^A-Z0-9]', '', 'g') in (v_doc_n, v_doc_num)) then
    raise exception 'La % de este proveedor YA está registrada. No se hizo nada.', v_documento;
  end if;
  select string_agg('Ingreso #' || pu2.number || ' · ' || coalesce(sp.name, '—') || ' · documento ' || coalesce(pu2.invoice_ref, '—')
                    || ' · ' || to_char(pu2.invoice_date, 'DD/MM/YYYY') || ' · $' || replace(to_char(pu2.total, 'FM999,999,999'), ',', '.'),
                    E'\n· ' order by pu2.number)
  into v_lista
  from public.erp_purchases pu2 left join public.erp_suppliers sp on sp.id = pu2.supplier_id
  where pu2.store_id = v_store and pu2.status <> 'cancelled'
    and (regexp_replace(upper(coalesce(pu2.invoice_ref, '')), '[^A-Z0-9]', '', 'g') in (v_doc_n, v_doc_num)
         or (pu2.total = v_total_esperado and pu2.invoice_date between v_fecha - 3 and v_fecha + 3));
  if v_lista is not null and not v_seguir_mismo_total then
    raise exception '¿Ya se registró? Hay ingresos con el número % o de $% por esas fechas:%Si de verdad son otros, pon v_seguir_mismo_total := true. No se hizo nada.',
      v_doc_num, replace(to_char(v_total_esperado, 'FM999,999,999'), ',', '.'), E'\n· ' || v_lista || E'\n';
  end if;

  -- 5. Productos que ya traen la referencia de cada línea (sin mayúsculas, tildes, espacios ni guiones, y por partes:
  --    GC-567/2835 → GC567; SERIES_11 MINI → SERIES11). Igual que parecidos_TSAS_REM18397.sql: referencia en el
  --    nombre, código igual o código parecido. No se compara por nombres parecidos (decisión del 01/12/2026).
  with c as (
    select (x->>'linea')::integer as linea,
      array(select distinct y from (
              select regexp_replace(upper(x->>'ref'), '[^A-Z0-9]', '', 'g') as y, true as entera
              union all
              select regexp_replace(upper(t), '[^A-Z0-9]', '', 'g'), false from regexp_split_to_table(x->>'ref', '[^A-Za-z0-9]+') as t
              union all   -- dos partes seguidas, pegadas: SERIES_11 MINI → SERIES11 y 11MINI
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
               or exists (select 1 from unnest(c.partes) y where y ~ '[A-Z]' and y ~ '[0-9]' and length(y) >= 4 and p.nombre_n like '%' || y || '%')
             then 'referencia en el nombre' end,
        case when c.partes && p.codigos then 'código igual' end,
        case when not (c.partes && p.codigos)
               and exists (select 1 from unnest(c.partes) y, unnest(p.codigos) k
                           where y ~ '[A-Z]' and y ~ '[0-9]' and length(y) >= 4 and k like '%' || y || '%')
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
  for r in select (x->>'linea')::integer as linea, x->>'ref' as ref, x->>'descripcion' as descripcion,
                  (x->>'cantidad')::integer as cantidad, (x->>'costo')::numeric as costo,
                  regexp_replace(upper(x->>'ref'), '[^A-Z0-9]', '', 'g') as ref_n
           from jsonb_array_elements(v_rows) x order by 1 loop
    v_id := null;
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
      v_prob := v_prob || (r.linea || ' · ' || r.ref || ' ' || r.descripcion || ' (' || r.cantidad || ' und. a $'
                           || replace(to_char(r.costo, 'FM999,999,999'), ',', '.') || '): su referencia ya está en ' || v_n
                           || case when v_n = 1 then ' producto:' else ' productos:' end || E'\n      ' || v_lista
                           || case when v_n > 12 then E'\n      … y ' || (v_n - 12) || ' más (míralos con parecidos_TSAS_REM18397.sql)' else '' end);
    else
      v_nuevo := v_nuevo || jsonb_build_object(r.linea::text, true);
    end if;
  end loop;
  -- Un mismo producto no puede recibir dos líneas de la remisión.
  select string_agg(x.lineas, ' · ') into v_lista from (
    select 'líneas ' || string_agg(j.key, ' y ' order by j.key) || ' → ' || min(p3.name) as lineas
    from jsonb_each(v_ids) j join public.products p3 on p3.id = (j.value #>> '{}')::uuid
    group by p3.id having count(*) > 1) x;
  if v_lista is not null then
    v_prob := v_prob || ('Dos líneas caen en el mismo producto: ' || v_lista || '. Revisa v_usar.');
  end if;
  if array_length(v_prob, 1) > 0 then
    select string_agg(x->>'linea' || ' ' || (x->>'ref'), ', ' order by (x->>'linea')::integer) into v_lista
    from jsonb_array_elements(v_rows) x where v_nuevo ? (x->>'linea');
    raise exception '%', 'No se hizo nada. Revisa:'
      || E'\n· ' || array_to_string(v_prob, E'\n· ')
      || case when v_lista is not null then E'\n\nSu referencia no está en ningún producto (se crearían nuevas): ' || v_lista else '' end
      || E'\n\nPara cada línea encontrada, decide (o dime cuál es cuál y lo ajusto):'
      || E'\n  es el MISMO producto → v_usar := ''{"GC-128": 1532}''   (referencia → N.º interno)'
      || E'\n  es OTRO              → v_crear_nuevos := ''{GC-128}''';
  end if;

  -- Antes de tocar nada: existencias, precios y % de los que ya existían (para comprobar que se SUMA).
  for r in select j.key as linea, (j.value #>> '{}')::uuid as id from jsonb_each(v_ids) j loop
    select p4.* into pr from public.products p4 where p4.id = r.id;
    v_before := v_before || jsonb_build_object(r.linea, jsonb_build_object(
      'total', coalesce(pr.stock, 0),
      'bodega', coalesce((select qty from public.erp_stock_levels where warehouse_id = v_wh and product_id = r.id), 0),
      'prices', jsonb_build_array(pr.price_1, pr.price_2, pr.price_3, pr.price_4, pr.price_5),
      'markups', jsonb_build_array(pr.markup_1, pr.markup_2, pr.markup_3, pr.markup_4, pr.markup_5)));
  end loop;

  -- 7. Actuar como el dueño (igual que si lo hiciera desde la app, con sus permisos y su auditoría).
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform set_config('role', 'authenticated', true);

  if v_sup is null then
    insert into public.erp_suppliers (store_id, name, payment_days, active, notes)
    values (v_store, upper(btrim(v_proveedor)), v_plazo, true,
            'Creado con la ' || v_documento || ' del ' || to_char(v_fecha, 'DD/MM/YYYY') || '. NIT pendiente (la remisión no lo trae). Asesor: ANDRES DUQUE.')
    returning id into v_sup;
    v_sup_new := true;
  end if;

  for r in select (x->>'linea')::integer as linea, x->>'ref' as ref, x->>'descripcion' as descripcion,
                  (x->>'cantidad')::integer as cantidad, (x->>'costo')::numeric as costo
           from jsonb_array_elements(v_rows) x order by 1 loop
    if v_ids ? r.linea::text then
      v_id := (v_ids->>(r.linea::text))::uuid;
      v_reused := v_reused + 1;
      if v_inactive ? r.linea::text then
        update public.products set active = true, updated_at = now() where id = v_id and store_id = v_store;
        v_reactivated := v_reactivated + 1;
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
    -- Código del proveedor: la referencia tal cual y, si trae «/», cada una (GC-567/2835 → GC-567/2835 y GC-567),
    -- menos la que es la referencia de otra línea («2835» es la línea 5).
    v_codes := v_codes || coalesce((
      select jsonb_agg(jsonb_build_object('code', cd, 'product_id', v_id, 'description', upper(r.descripcion)) order by cd)
      from (select distinct btrim(cd0) as cd
            from (select upper(r.ref) as cd0 union all select upper(t) from regexp_split_to_table(r.ref, '/') as t) q0
            where btrim(cd0) <> ''
              and (upper(btrim(cd0)) = upper(btrim(r.ref))
                   or regexp_replace(upper(cd0), '[^A-Z0-9]', '', 'g') not in (
                        select regexp_replace(upper(o->>'ref'), '[^A-Z0-9]', '', 'g') from jsonb_array_elements(v_rows) o
                        where (o->>'linea')::integer <> r.linea))) q1), '[]'::jsonb);
  end loop;

  v_purchase := public.erp_receive_invoice(
    p_store => v_store, p_supplier => v_sup, p_invoice_ref => v_documento, p_invoice_date => v_fecha,
    p_payment_type => 'credit', p_due_date => v_vence, p_notes => v_nota, p_checked_by => null, p_items => v_items);

  if v_pct_existentes is not null then
    update public.products
    set markup_1 = v_pct_existentes, markup_2 = v_pct_existentes, markup_3 = v_pct_existentes, markup_4 = v_pct_existentes, markup_5 = v_pct_existentes
    where store_id = v_store
      and id in (select (j.value #>> '{}')::uuid from jsonb_each(v_ids) j where v_elegido ? j.key);
  end if;

  v_res := public.erp_supplier_item_map_save(v_store, v_sup, v_codes);
  if not coalesce((v_res->>'ok')::boolean, false) then
    raise exception 'No se guardaron los códigos del proveedor: %. No se hizo nada.', coalesce(v_res->>'message', v_res::text);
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
  if pu.payment_type <> 'credit' or pu.due_date <> v_vence or pu.invoice_date <> v_fecha or pu.supplier_id <> v_sup or pu.warehouse_id <> v_wh then
    raise exception 'La compra no quedó como se esperaba (pago %, vence %, fecha %).', pu.payment_type, pu.due_date, pu.invoice_date;
  end if;
  select count(*), sum(qty), count(distinct product_id) into v_n, v_q, v_t from public.erp_purchase_items where purchase_id = v_purchase;
  if v_n <> v_lineas_esperadas or v_q <> v_unidades_esperadas or v_t <> v_lineas_esperadas then
    raise exception 'Líneas: % con % und. (esperado % con %).', v_n, v_q, v_lineas_esperadas, v_unidades_esperadas;
  end if;
  if exists (select 1 from public.erp_purchase_items where purchase_id = v_purchase and (line_total <> qty * unit_cost or warehouse_id <> v_wh)) then
    raise exception 'Alguna línea no da cantidad × costo o no va a la bodega elegida.';
  end if;
  if (select count(*) from public.erp_payables where purchase_id = v_purchase) <> 1
     or not exists (select 1 from public.erp_payables where purchase_id = v_purchase and supplier_id = v_sup and total = v_total_esperado
                    and balance = v_total_esperado and status = 'open' and due_date = v_vence) then
    raise exception 'La cuenta por pagar no quedó en $% abierta con vencimiento %.', v_total_esperado, v_vence;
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

  for r in select (x->>'linea')::integer as linea, x->>'ref' as ref, (x->>'cantidad')::integer as cantidad, (x->>'costo')::numeric as costo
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
    v_resumen := v_resumen || format('%s · %s → %s «%s» N.º %s [%s] · %s und. a $%s · %s → precio 1 $%s%s',
      r.linea, r.ref,
      case when v_nuevo ? r.linea::text then 'NUEVO' else 'YA EXISTÍA' end,
      pr.name, coalesce(pr.product_no::text, '—'), coalesce(pr.sku, '—'), r.cantidad,
      replace(to_char(r.costo, 'FM999,999,999'), ',', '.'),
      case when pr.markup_1 is null then 'sin %' else trim(to_char(pr.markup_1, 'FM9990.##'), '.') || ' %' end,
      replace(to_char(pr.price_1, 'FM999,999,999'), ',', '.'),
      case when v_nuevo ? r.linea::text then ''
           else ' (antes $' || replace(to_char((v_before #>> array[r.linea::text, 'prices', '0'])::numeric, 'FM999,999,999'), ',', '.')
                || '; existencias ' || (v_before #>> array[r.linea::text, 'total']) || ' → ' || coalesce(pr.stock, 0) || ')' end);
  end loop;

  v_fmt := format('Ingreso #%s · %s de %s%s · %s referencias (%s nuevas, %s ya existían%s) · %s und. a %s · $%s a crédito, vence %s · cuenta por pagar abierta · %s códigos del proveedor guardados',
    pu.number, v_documento, upper(btrim(v_proveedor)), case when v_sup_new then ' (proveedor NUEVO, NIT pendiente)' else '' end,
    v_lineas_esperadas, v_created, v_reused, case when v_reactivated > 0 then ', ' || v_reactivated || ' reactivadas' else '' end,
    v_unidades_esperadas, v_wh_name, replace(to_char(v_total_esperado, 'FM999,999,999'), ',', '.'), to_char(v_vence, 'DD/MM/YYYY'),
    jsonb_array_length(v_codes))
    || E'\n' || array_to_string(v_resumen, E'\n')
    || case when array_length(v_aviso, 1) > 0 then E'\n⚠ ' || array_to_string(v_aviso, E'\n⚠ ') else '' end;

  if not v_aplicar then
    raise exception 'SIMULACIÓN OK (no se guardó nada): %', v_fmt
      using hint = 'Si todo está bien, cambia v_aplicar a true y dale Run otra vez. Los N.º internos de los nuevos pueden salir distintos al guardar.';
  end if;
  raise notice 'LISTO: %', v_fmt;
end $$;

-- Revisión (solo sale si se guardó): las 11 líneas del ingreso con sus existencias y precios de ahora.
select pu.number as ingreso, pu.invoice_ref as documento, s.name as proveedor, to_char(pu.invoice_date, 'DD/MM/YYYY') as fecha,
       to_char(pu.due_date, 'DD/MM/YYYY') as vence, p.product_no as n_interno, p.name as producto, p.sku as codigo,
       i.qty as cantidad, i.unit_cost as costo, i.line_total as subtotal, p.stock as existencias, p.price_1 as precio_1, pu.total as total_ingreso
from public.erp_purchases pu
join public.stores st on st.id = pu.store_id and upper(btrim(st.name)) = 'LA VITRINA'
join public.erp_suppliers s on s.id = pu.supplier_id and upper(btrim(s.name)) = 'T-SAS'
join public.erp_purchase_items i on i.purchase_id = pu.id
join public.products p on p.id = i.product_id
where regexp_replace(upper(coalesce(pu.invoice_ref, '')), '[^A-Z0-9]', '', 'g') = 'REMISION18397' and pu.status <> 'cancelled'
order by i.unit_cost desc;
