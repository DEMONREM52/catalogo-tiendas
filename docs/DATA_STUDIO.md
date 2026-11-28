# RemHub Data Studio — seguimiento

Pedido «REMHUB DATA STUDIO PRO» (47 secciones, 27/11/2026): importar, exportar y Excel profesionales en todo RemHub. Se hace por fases; aquí quedan la revisión, lo hecho, lo verificado, lo pendiente y los límites.

## 1. Revisión (lo que había)

| Pieza | Dónde | Estado antes |
|---|---|---|
| Motor de Excel | `src/lib/data/xlsx.ts` | Propio, sin librerías: ZIP sin comprimir, encabezado en negrita y fijo, filtro. Sin tipos (todo número o texto), sin formatos de plata ni fechas, sin totales ni tablas. |
| Usos del motor | `/dashboard/datos` (13 exportaciones), auditoría de conteo, cuentas por pagar, informe de traslados, radar, contador, nómina y préstamos | 10 lugares. |
| CSV | ~20 pantallas (rentabilidad, caja, gastos, existencias, fiscal…) | CSV propios por pantalla. |
| Importar | `/dashboard/datos` (7 temas: terceros, proveedores, categorías, cartera y cuentas por pagar iniciales, conteo) y `/dashboard/products/importar` | Revisan contra la base y muestran fila por fila; el de productos leía solo la primera hoja. |
| Lector | `read-excel-file` (dependencia existente) + `src/lib/data/read-table.ts` | Entiende $ 12.500, DD/MM/AAAA, fechas de Excel, Sí/No. |

## 2. Decisiones

1. **Sin librería nueva**: se amplió el motor propio. ExcelJS/SheetJS no hacen falta para lo pedido y suman ~250 kB; el motor propio pesa poco y se carga solo al exportar. Tablas dinámicas y segmentadores **no** se hacen (ninguna librería libre los escribe bien): se documenta como límite.
2. **Compatibilidad**: `XSheet`, `buildXlsx`, `downloadXlsx`, `xDate` siguen iguales; todos los Excel existentes mejoran sin tocarlos (tipos inferidos por el encabezado).
3. **Reimportar**: las hojas de datos dejan el encabezado en la fila 1. La portada «Resumen» va primero, y los importadores eligen la hoja por su nombre o sus columnas (`pickSheet`), nunca la portada.
4. **Seguridad**: los textos se escriben como texto literal (un nombre con «=» no se vuelve fórmula en el .xlsx); `csvSafe` para CSV; solo enlaces `https`.
5. **Verificación con Excel real**: los ejemplos se abren con Microsoft Excel por automatización (solo lectura) y se revisan los valores, los formatos y las imágenes de cada hoja.

## 3. Fases

| Fase | Estado | Qué |
|---|---|---|
| 1. Revisión | ✅ | Sección 1. |
| 2-3. Motor profesional | ✅ | Ver §4. |
| 4. Selector de columnas y plantillas | ✅ | Ver §4c. Falta: exportar «los seleccionados» desde las listas (hoy: filtrados o todos). |
| 5-6. Importación, actualización masiva y simulación | ✅ | Productos (§22, ver §4b). Terceros, proveedores y categorías: antes → después campo por campo, «sin cambios» se omite, se guarda solo lo que cambia, al confirmar se compara con lo revisado (si otra persona cambió algo, avisa y no guarda), nombres repetidos sin documento/NIT no se adivinan, «Revisión en Excel» y plantillas con hoja de instrucciones (`src/lib/data/diff.ts`, 4 pruebas). Cartera, cuentas por pagar y conteo siguen por sus funciones de negocio (crean saldos iniciales o un ajuste; no se «actualizan»). |
| 7. Integración en módulos | ✅ | Todo lo que usa el motor (10 lugares) mejoró solo. CSV → Excel (`src/lib/data/export-file.ts`, motor bajado solo al exportar): existencias, traslados, ingresos, productos quietos, mercancía del punto, margen por producto, informes de rentabilidad (6 pantallas por `downloadCsv`), cartera (con indicadores saldo y vencido con fórmula). Siguen en CSV, ahora **protegido contra fórmulas** (`csvCell`): facturación electrónica (para otros programas), auditoría y pagos de suscripciones. La importación de inventario (FileImport) solo lee CSV. |
| 9b. Informe de ventas | ✅ | Libro con portada (indicadores con el periodo anterior), «Comparación» con cambio % por fórmula, hojas por fecha (gráfico de líneas con el periodo anterior), punto y producto (barras) y clientes. |
| 8. Imágenes, enlaces, QR | 🟡 | El motor ya pone fotos (sin deformar, la misma foto una sola vez) y enlaces. Falta llevarlo a las exportaciones de productos/catálogo. |
| 9. Resumen y gráficos | 🟡 | El motor ya hace la hoja «Resumen» con indicadores (fórmulas) y gráficos nativos (columnas, barras, líneas, torta). Falta en los informes. |
| 10. Historial | ✅ | «🕘 Historial» en «Importar y exportar»: cada actualización masiva de productos (quién, cuándo, archivo, resultado, campos) y su antes → después en Excel. Lo demás, en Auditoría. |
| 11. Rendimiento | ✅ | Medido (ver §6). |
| 12. Automático, imágenes, móvil | ⏳ | Ver §6 «Pendiente». |

## 4. Motor de Excel (hecho y verificado)

`src/lib/data/xlsx.ts` — `buildXlsx`/`buildXlsxAsync`/`downloadXlsx` con `{ sheets, meta }`:

- **Tipos**: referencia, código de barras, NIT, teléfono → texto (`@`, sin perder ceros ni pasar a 1E+15; sin el triángulo verde de «número como texto»). Plata → número con `"$"#,##0` (negativos en rojo). Cantidades → `#,##0`. Fechas → fecha real (`dd/mm/yyyy`, con hora si la tiene, hora de Colombia). Porcentaje → `0.0%`.
- **Tabla nativa** con filtros y orden, encabezado fijo, filas alternadas por formato condicional (siguen bien al ordenar), anchos por contenido (nombres largos en varias líneas; Excel ajusta el alto solo).
- **Totales** al pie con `SUBTOTAL(109, Tabla[Columna])`: respetan los filtros. Solo donde sumar tiene sentido (valores, saldos, cantidades; no precios ni costos unitarios).
- **Fórmulas por fila** con valor ya calculado; el libro se recalcula al abrir.
- **Formato condicional** por columna (menor, mayor, entre, vacío, contiene) con tonos bad/good/warn/info/muted; siempre con el valor o texto visible (no solo color).
- **Listas desplegables**, **enlaces** (solo https), **impresión** (horizontal si hay muchas columnas, ajustado al ancho, encabezado repetido, «Página X de Y», nombre de la empresa y fecha).
- **Resumen**: título, empresa, fecha real de generación, quién, filtros, indicadores con fórmulas, índice de hojas con enlaces y notas.
- **Fotos** dentro de la celda (sin deformar; la misma foto se guarda una vez) y **gráficos** nativos ligados a los datos.
- **Temas**: Amethyst, Profesional, Minimalista, Corporativo, Azul empresarial, Verde financiero, Blanco y negro, o un color propio.
- **Compresión** deflate en el navegador: archivos ~4 veces más livianos.

### Verificado en Microsoft Excel (27/11/2026)

`npm run excel:samples` genera `docs/ejemplos-excel/*-PRUEBA.xlsx` con datos de prueba. Abiertos con Excel por automatización:

- Los 5 abren sin «reparar». Excel ve las tablas (con fila de totales), las reglas de formato condicional, los enlaces, el gráfico y las 6 fotos.
- `00001234` y `0012345678905` siguen como texto; `$61,000` es número; `=E2*F2` da `$2,562,000`; el margen `=IF(G2=0,"",(G2-F2)/G2)` da `31.5%`; `SUBTOTAL(109,[Unidades])` da 208.
- Indicadores del resumen calculados por Excel; conteo «Falta» en rojo con diferencia en plata; `SUMIF` entre tablas en el traslado por cajas; listas desplegables «Belleza, Cocina…» y «Sí, No».
- Un nombre muy largo queda en 3 líneas (Excel ajusta el alto de la fila).
- Lo exportado se vuelve a leer con el lector de los importadores (prueba `tests/data/xlsx.test.ts`).

No verificado todavía: LibreOffice y Google Sheets (no instalados aquí), abrir en celular.

## 4b. Actualización masiva de productos (§22, hecho)

Productos → «📥 Importar Excel» (`src/app/dashboard/products/importar`), lógica en `src/lib/data/product-import.ts` y `product-update.ts`, base en `20261353_actualizar_productos_excel.sql` (**sin correr**).

- **Reconocer el producto**: ID de RemHub (la exportación de productos trae la columna «ID RemHub (no cambiar)») → referencia → código de barras, solo si es de un único producto. **Nunca por el nombre.** Un ID que no es de la tienda es error: no crea ni toca nada.
- **Modos**: saltar los que existen · actualizar y crear nuevos · solo actualizar (por defecto si el archivo trae el ID: un error de referencia nunca crea un producto).
- **Campos**: se marcan los que se actualizan (solo los que trae el archivo); los precios exigen «Cambiar precios». Lo no marcado no se toca. Referencia, costo y unidades nunca se cambian desde aquí (costo y unidades solo por ingreso de factura).
- **Celda vacía**: conserva el valor (por defecto) o lo deja vacío (código de barras, categoría, descripción). Nombre y precios nunca se borran.
- **Simulación**: tarjetas (nuevos, con cambios, sin cambios, se saltan, no están, con error), tabla con el antes tachado y el después, y «⬇️ Revisión en Excel» con todo. Nada se guarda hasta confirmar.
- **Aplicar** (`products_bulk_update`, de a 500): permisos «Editar productos» + «Importar productos» (+ «Cambiar precios»), llave del envío (un reintento no aplica dos veces), cada fila lleva lo que se vio antes: si alguien cambió el producto mientras tanto, esa fila no se toca y se avisa. Errores por fila (categoría ajena, código repetido, precio inválido) no detienen las demás.
- **Precio por %**: si el producto tiene % de ganancia y costo, el precio escrito queda exacto y el % pasa a ser el que da ese precio (como al escribirlo en el producto). Por debajo del costo no se toca (el aviso no muestra el costo).
- **Auditoría**: un registro `producto.actualizacion_excel` por envío; `erp_product_bulk_runs` guarda el antes y el después; el historial de precios y la auditoría de cada producto se llenan solos.
- Lo ya creado o ya ingresado sale de la revisión al terminar: volver a aplicar nunca lo repite.

**Verificado**: 24 pruebas de la base (`tests/sql/actualizar_productos_excel.test.mjs`), 11 de la lógica (`tests/data/product-*.test.ts`, con la vuelta exportar → leer → revisar). En **Microsoft Excel** (28/11/2026): se abrió `docs/ejemplos-excel/productos-para-actualizar-PRUEBA.xlsx`, Excel cambió el precio 3 de MV-759 (99.000 → 95.000) y borró una descripción, lo guardó, y el importador encontró exactamente esos 2 cambios (el de la descripción solo con «dejar vacío»), 0 unidades y el código `0012345678905` con sus ceros.

Falta probar en la tienda real (después de correr la migración 20261353).

## 4c. Asistente de exportación y plantillas (§4, §42; hecho)

«Importar y exportar» → ⚙️ en cada tema (`src/app/dashboard/datos/ExportWizard.tsx`, se baja solo al abrirlo). Lógica pura en `src/lib/data/export-layout.ts`; productos en `src/lib/data/product-export.ts`; plantillas en `20261354_plantillas_exportacion.sql` (**sin correr**; sin ella el asistente funciona pero no guarda).

- **Filtros** por tema (productos: categoría, estado, existencias, nombre o referencia) y fechas donde aplica.
- **Columnas**: marcar, mover (▲ ▼), renombrar, «Todas», «Como sale» y vista previa de 5 filas. Las fórmulas por fila **siguen a sus columnas** al moverlas u ocultar otras (C2*D2 → K3*L3); si falta una de sus columnas, queda el valor. Un gráfico sin su columna se quita.
- Una columna que la plantilla no conocía sale al final (nadie pierde datos sin verlo). Renombrar u ocultar el ID avisa que el archivo ya no se reimporta tal cual.
- **Tema** de color y **portada** (resumen con indicadores). Los indicadores nombran su tabla por la hoja (`{tabla:Productos}`), así la fórmula sigue bien aunque la hoja cambie de lugar.
- **Productos**: fotos dentro de la celda (miniatura reducida a ~160 px en JPEG, hasta 1.500; una foto que no carga queda vacía), valor del inventario y margen P3 con fórmula (si ve costos), alertas (sin unidades, margen < 15 %), hoja «Por categoría» con gráfico de barras y totales, enlace «Ver foto».
- **Plantillas**: propias o compartidas con la tienda; solo las ve quien puede exportar; solo las cambia o borra quien las hizo (o el dueño, las compartidas); no guardan datos (máximo 20 kB).
- La fila «Total» del pie se salta al volver a importar (en todos los importadores).

**Verificado**: 17 pruebas de la base (`tests/sql/plantillas_exportacion.test.mjs`), 8 del diseño (`tests/data/export-layout.test.ts`). En **Microsoft Excel** (28/11/2026) con `docs/ejemplos-excel/productos-con-plantilla-PRUEBA.xlsx` (columnas ocultas, movidas y renombradas, tema verde): Excel calculó los indicadores con fórmula (208 unidades, 1 sin unidades, $5.556.000), las fórmulas movidas (`=K3*L3`, margen 47,5 %), 4 fotos y el gráfico; se cambió «Precio detal» 99.000 → 95.000 (el margen pasó solo a 45,3 %), se guardó y al volver a importarlo salió exactamente ese cambio (7 productos, la fila de totales no contó).

## 6. Informe (28/11/2026)

### Entregado

| Commit | Qué |
|---|---|
| e921ebd | Motor de Excel profesional (fases 1-3). |
| b6ba202 | §22 actualizar productos con Excel: antes → después, campos elegidos, celda vacía, ID → referencia → código, base que no pisa cambios ajenos, auditoría (20261353). |
| 13bfb21 | Asistente de exportación: filtros, columnas, fotos, tema, portada, plantillas (20261354); fila «Total» ignorada al reimportar. |
| f336248 | Antes → después en terceros, proveedores y categorías; sin adivinar por nombre. |
| 0fc4c7a | CSV → Excel en 9 pantallas + informe de ventas con gráficos; CSV restantes protegidos contra fórmulas. |
| (este) | Historial de actualizaciones de productos. |

Novedades 170-174. Pruebas: 427 de lógica (`npm test`), 24 + 17 de base nuevas (`npm run test:sql`).

### Flujo §42 verificado de punta a punta

Exportar productos filtrados → elegir columnas (ocultas, movidas, renombradas) → Excel con fotos, fórmulas, portada con indicadores y gráfico → editar el precio en **Microsoft Excel** → guardar → volver a importar → antes → después (exactamente el precio cambiado) → confirmar → la base aplica con llave y revisión de cambios ajenos (probado en PGlite) → auditoría y historial → volver a exportar con la misma plantilla. La parte de la base real (Supabase) se prueba en la tienda cuando corras 20261354.

### Rendimiento (motor, Node 24)

| Productos | Armar el Excel | Tamaño | Volver a leerlo |
|---|---|---|---|
| 1.000 | 0,09 s | 0,11 MB | 0,06 s |
| 10.000 | 0,25 s | 0,95 MB | 0,30 s |
| 50.000 | 1,12 s | 4,73 MB | 1,43 s |

Lo que más tarda es traer los datos (de a 1.000 filas por consulta). Con fotos, cada foto se reduce a ~160 px (hasta 1.500 por archivo).

### Pendiente (y por qué)

- **Exportaciones programadas** (que lleguen solas por correo): necesitan un proceso en el servidor y un servicio de correo → **costo e infraestructura: requiere tu autorización**.
- **Importar fotos en bloque** (subir muchas imágenes nombradas con la referencia o el código de barras): diseño listo, no hecho todavía.
- **Exportar «los seleccionados»** desde la lista de productos (hoy: filtrados o todos).
- **Resumen y gráficos** en inventario valorizado, auditoría de conteo, traslados por cajas y cuentas por pagar (ya usan el motor; falta su portada con indicadores).
- **No verificado**: LibreOffice, Google Sheets y abrir en celular (no están en este equipo).

## 5. Límites reales

- Tablas dinámicas y segmentadores: no (se puede filtrar con la tabla y ordenar).
- Un libro de Excel admite 1.048.576 filas por hoja; las exportaciones de RemHub leen de a 1.000 filas y hasta 100.000 por tema.
- Las fotos se insertan como vengan (PNG/JPEG); falta reducirlas antes de ponerlas en exportaciones grandes.
