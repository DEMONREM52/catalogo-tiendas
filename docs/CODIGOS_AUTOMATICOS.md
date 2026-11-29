# Códigos automáticos y búsqueda exacta por código

Pedido del 29/11/2026. Migración `20261355_codigos_automaticos.sql`, con su prueba en `tests/sql/codigos_automaticos.test.mjs` (40 pruebas).

## Qué hace

- **El código lo arma el sistema.** Código del producto = PREFIJO + N.º interno, por ejemplo `RV1359`.
  - El N.º interno (`product_no`) existe desde 20261031 y no cambia nunca.
  - Nadie edita el código. Lo que alguien escriba como código pasa al código de barras; si el código de barras ya está ocupado, queda en «códigos anteriores».
- **El prefijo se elige en tres niveles.** Puede ser de la tienda, de la categoría principal o propio del producto. El más específico manda.
  - Solo letras, de 1 a 5. Así `RV` + `1359` nunca se confunde con `R` + `V1359`.
  - Sin prefijo, el código es el número solo.
- **Se activa tienda por tienda.** En Productos → «🔢 Códigos» se ve primero una vista previa (cuántos cambian, a dónde va cada código viejo, con ejemplos) y después se aplica. Solo pueden hacerlo el dueño o un administrador con permiso de Productos. Lleva llave de idempotencia y queda en la auditoría.
- **Al activar, los códigos escritos a mano no se pierden.** Pasan al código de barras; si el producto ya tenía uno, o si otro producto ya usa ese código, quedan en `legacy_codes`.
- **Al cambiar un prefijo,** o cuando el producto cambia de categoría, el código anterior también queda guardado. Así las etiquetas impresas se siguen encontrando.
- **Al apagar,** los códigos quedan como están y se vuelven a poder editar.

## Casilla «Código» en los buscadores

Con la casilla encendida se busca **solo** el código exacto: 1598 trae el 1598 y nunca el 15980. La comparación no distingue mayúsculas, tildes ni espacios, y no cuenta el `#` del inicio.

Coincide contra cualquiera de estos:
- el código del producto;
- el N.º interno solo;
- el código de barras;
- los códigos anteriores;
- los códigos de proveedor.

**Comportamiento**
- La casilla se recuerda en cada equipo y es la misma en todos los buscadores.
- `erp_product_code_lookup` en la base dice cuáles productos son exactos.
- El buscador de cada pantalla trae las filas con sus columnas de siempre (`exactCodeSearch`). Si un producto solo se encuentra por un código anterior, se pide por su código actual.
- Si la migración todavía no se ha corrido, se aplica la regla exacta sobre lo que trae la búsqueda normal.
- En el POS se filtra sobre la lista del equipo, así que funciona sin internet.

**Archivos**
- `src/lib/products/code-match.ts`: la regla y la casilla. No carga Supabase, así que lo pueden usar las páginas públicas.
- `src/lib/products/code-search.ts`: la consulta a la base.
- `src/components/products/CodeToggle.tsx`: la casilla.

**Dónde está** (29/11/2026, dos entregas)
- POS (también sin conexión).
- ProductFinder: búsqueda por foto o texto en Productos, Lista general, Etiquetas y POS.
- Productos.
- Todo lo que usa `useProductSearch`/`ProductPicker`: ingresos, traslados, conteos, órdenes de compra, crédito interno, manifiestos, operaciones e importar XML.
- Pedidos internos.
- Lista general.
- Etiquetas.

- Segunda entrega:
  - buscar dentro de un traslado (editor y lista), una factura de ingreso o un pedido interno;
  - alistar varios pedidos, cajas y recibir;
  - auditoría del conteo (las cuatro listas);
  - existencias, valorización por punto y mercancía quieta;
  - promociones (producto y combo), garantías, inventario dañado y vales a empleados;
  - reglas de precio por punto, márgenes y simulador;
  - tarjetas para redes, campañas, lo más vendido, productos de un catálogo y landing;
  - radar;
  - conteo por enlace (invitados, sobre lo que trae su búsqueda).
- Las consultas directas a «products» usan `codeFilter` + `applyCodeFilter`. Es síncrono a propósito: una consulta de Supabase devuelta por una función async se ejecuta sola.

## Sin la casilla (a propósito)

- Informe de traslados y resumen de rentabilidad: agrupan por producto, punto o categoría, y el resumen no trae códigos.
- Buscar traslados por número o persona: no es un buscador de productos.
- Lector del conteo y «Escanear y contar»: ya comparan el código exacto.

## Corrección 20261356 (permisos por columna)

`products` se lee y se edita por columna: 20261107 esconde el costo. Por eso las columnas nuevas, `code_prefix` y `legacy_codes`, quedaron sin permiso. Al correr 20261355, el POS dejó de cargar con el error «permission denied for table products».

20261356 arregla esto:
- da permiso de leer las dos columnas;
- da permiso de editar solo `code_prefix`.

`legacy_codes` lo llena el sistema. El POS ahora también carga sin esas columnas si les falta el permiso.

**Regla:** toda columna nueva en `products` necesita su `grant select (...)` en la misma migración.

## Pendiente

- Probar en producción la activación con los productos reales. Primero la vista previa.
