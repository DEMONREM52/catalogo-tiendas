/**
 * Lo que REM sabe de cada módulo de RemHub: para qué sirve y cómo se hacen las tareas principales.
 *
 * Reglas para editar este archivo (las revisa tests/rem/catalog-sync.test.ts):
 *   · `path` tiene que ser una página real (src/app/dashboard/.../page.tsx).
 *   · `about` describe lo que la pantalla hace HOY. Si cambia la pantalla, se cambia aquí.
 *   · `howto.steps` solo con pasos leídos en el código (`verified: true`). Si no se han revisado, no se ponen pasos:
 *     REM explica para qué sirve y ofrece abrirlo.
 *   · Los permisos NO van aquí: salen del buscador (src/lib/search-index.ts) y del menú (src/lib/module-tabs.ts).
 *     Que REM sepa explicar algo no quiere decir que la persona lo pueda abrir.
 */

export type HowTo = {
  id: string;
  /** Qué se quiere lograr («crear un producto»). */
  goal: string;
  /** Palabras que lo piden: el objeto («producto») y sus sinónimos. */
  keywords: string;
  steps: string[];
  /** A dónde llevar si dice «sí, ábrelo». Tiene que estar en el buscador (search-index). */
  href?: string;
  /** Si la pantalla lo hace por voz: qué decirle a REM. */
  voice?: string;
  /** true: los pasos se leyeron en el código de la pantalla. */
  verified: boolean;
};

export type ModuleInfo = {
  id: string;
  name: string;
  /** Página principal del módulo. */
  path: string;
  /** Cómo le dice la gente («ventas», «el pos», «la caja registradora»). */
  aliases: string;
  /** Palabras que, dichas solas, son este módulo y no otro («nómina» = Gastos y nómina, no Nómina electrónica). Separadas por «|». */
  keys?: string;
  about: string;
  howto?: HowTo[];
  /** Formularios de «crear» que no viven en la misma ruta (Productos → /dashboard/products/crear). */
  creates?: string[];
};

export const MODULES: ModuleInfo[] = [
  {
    id: "home", name: "Inicio e informes", path: "/dashboard",
    aliases: "inicio informes reportes estadisticas resumen tablero principal informe de ventas cierre del dia",
    about: "Es la primera pantalla: tus pendientes, las ventas de hoy de tus puntos comparadas con ayer, lo más vendido de la semana, las metas del mes y el cierre del día.",
  },
  {
    id: "pos", name: "POS / Vender", path: "/dashboard/pos",
    aliases: "pos punto de venta vender venta facturar remision cobrar caja registradora", keys: "pos|punto de venta|vender",
    about: "Es donde se vende en el mostrador: buscas los productos, también con la cámara, armas la venta, eliges el cliente y la forma de pago y cobras. La venta descuenta las existencias del punto. Debajo del carrito sugiere lo que más se vende junto con lo que llevas («también llevan»). Antes de cobrar dice en una frase qué se va a crear (remisión o factura electrónica, número, punto y si va a la DIAN); al terminar muestra el número, el vuelto, si la DIAN la aceptó y botones para imprimir, mandarla por WhatsApp o empezar otra venta. En el celular se cobra en una sola hoja. En cada producto del carrito se cambia el precio escribiéndolo, eligiendo P1 a P5, con un descuento rápido (−5 %, −10 %, −15 %) o escribiendo otro porcentaje («Otro»); el precio con descuento se redondea a $100 y, si queda por debajo del límite del vendedor, sale con 🔒 y necesita autorización. En «⚙️ Detalles de la venta», «🏷️ Descuento a toda la venta» pone el mismo porcentaje a todos los productos del documento (también a los que se agreguen después); se ve junto a «Lista de precios», se quita con ✕ o «Quitar» y al terminar la venta se quita solo.",
    howto: [{
      id: "pos.sell", goal: "hacer una venta", keywords: "venta vender facturar cobrar remision",
      // Pasos manuales del POS sin revisar todavía: REM ofrece hacerla por voz o abrir el POS.
      steps: [], href: "/dashboard/pos", voice: "Dime «vender» y armamos la venta hablando; antes de guardarla te pregunto.", verified: true,
    }, {
      id: "pos.discount", goal: "rebajar un precio en el POS", keywords: "descuentos rebaja rebajar porcentaje bajar precio carrito otro porcentaje",
      steps: [
        "En el carrito del POS, toca la etiqueta del precio del producto (por ejemplo «🟢 Precio de lista») para ver sus opciones.",
        "En «Descuento rápido» toca −5 %, −10 % o −15 %, o escribe tu porcentaje en la casilla «Otro» (acepta un decimal, como 12,5): el precio cambia mientras escribes y al lado ves cómo queda.",
        "También puedes tocar el precio y escribir el valor exacto, o elegir P1 a P5.",
        "Si sale 🔒, ese precio queda por debajo de tu límite: escribe el motivo y toca «🔓 Pedir autorización», o súbelo.",
      ],
      href: "/dashboard/pos", verified: true,
    }, {
      id: "pos.sale_discount", goal: "rebajar toda la venta en el POS", keywords: "descuentos toda venta factura documento porcentaje general global",
      steps: [
        "En el POS, abre «⚙️ Detalles de la venta» (toca «Cambiar ▾»).",
        "En «🏷️ Descuento a toda la venta» toca −5 %, −10 % o −15 %, o escribe el porcentaje en «Otro» (acepta un decimal).",
        "Todos los productos de la venta quedan con su precio de lista menos ese porcentaje, redondeado a $100, y los que agregues después también. Ahí mismo ves cuánto ahorra el cliente y si alguno necesita autorización (🔒).",
        "Para quitarlo toca «Quitar» o la ✕ de «🏷️ … a toda la venta» junto a «Lista de precios»: los precios vuelven a la lista. Al terminar la venta se quita solo.",
      ],
      href: "/dashboard/pos", verified: true,
    }],
  },
  {
    id: "cash", name: "Caja", path: "/dashboard/caja",
    aliases: "caja arqueo cierre de caja efectivo turno abrir caja cerrar caja", keys: "caja|arqueo",
    about: "Sirve para abrir y cerrar la caja de cada punto, contar el efectivo y ver si hay diferencias.",
    howto: [{
      id: "cash.open", goal: "abrir la caja", keywords: "abrir caja abro la caja base inicial empezar turno",
      steps: ["Abre Caja y, en tu punto, toca «Abrir caja».", "Cuenta el efectivo con el que empiezas y escríbelo como base inicial. La nota es opcional.", "Toca «Abrir caja»."],
      href: "/dashboard/caja", verified: true,
    }, {
      id: "cash.close", goal: "cerrar la caja", keywords: "cerrar caja cierro la caja cierre arqueo cuadrar",
      steps: ["Abre Caja y, en tu punto, toca «Cerrar caja». Te dice cuánto debe haber.", "Cuenta billetes y monedas, o escribe el total contado.", "El sistema calcula la diferencia. Toca «Cerrar caja»."],
      href: "/dashboard/caja", verified: true,
    }],
  },
  {
    id: "layaways", name: "Apartados y cotizaciones", path: "/dashboard/apartados",
    aliases: "apartados separados abonos cotizaciones presupuestos",
    about: "Para separar productos a un cliente que va abonando, y para hacer cotizaciones.",
    howto: [{
      id: "layaways.create", goal: "hacer un apartado", keywords: "apartado apartar aparto separar separo separado abono producto",
      steps: ["Abre el POS y arma el carrito con lo que el cliente quiere separar.", "Toca «📌 Apartar». Las unidades quedan reservadas.", "Cuando el cliente abone, en Apartados toca «💵 Abonar». Para entregarlo, desde Apartados se abre el POS con la venta lista."],
      href: "/dashboard/pos", verified: true,
    }, {
      id: "quotes.create", goal: "hacer una cotización", keywords: "cotizacion cotizar presupuesto",
      steps: ["Abre el POS y arma el carrito.", "Toca «📝 Cotizar». Se guarda y la puedes compartir por WhatsApp.", "Las cotizaciones quedan en Apartados y cotizaciones."],
      href: "/dashboard/pos", verified: true,
    }],
  },
  {
    id: "promos", name: "Promociones y combos", path: "/dashboard/promociones",
    aliases: "promociones promos combos descuentos ofertas",
    about: "Para crear descuentos, ofertas y combos de productos.",
    howto: [{
      id: "promos.create", goal: "crear una promoción", keywords: "promocion promo descuento oferta",
      steps: [
        "Abre Promociones y combos y toca «➕ Nueva promoción».",
        "Ponle un nombre y elige el tipo: porcentaje de descuento o precio fijo, con su valor.",
        "Elige a qué aplica: productos elegidos, una categoría o toda la tienda.",
        "Pon desde y hasta qué día, y en qué puntos; si no marcas ninguno, aplica en todos.",
        "Toca «💾 Guardar promoción».",
      ],
      href: "/dashboard/promociones", verified: true,
    }],
  },
  {
    id: "warranty", name: "Garantías y devoluciones", path: "/dashboard/garantias",
    aliases: "garantias devoluciones cambios reclamos",
    about: "Para registrar garantías, cambios y devoluciones de lo vendido.",
    howto: [{
      id: "warranty.create", goal: "registrar una garantía o devolución", keywords: "garantia devolucion reclamo cambio falla devuelve",
      steps: [
        "Abre Garantías y devoluciones y toca «➕ Recibir garantía o devolución».",
        "Elige si es garantía, porque falla, o devolución, porque no lo quiere, y el punto.",
        "Busca el producto, escribe el cliente y qué falla o por qué lo devuelve. Celular, factura y fecha de compra son opcionales.",
        "Toca «💾 Recibir». Si el producto dañado sale del inventario, hazlo con un ajuste «Producto dañado».",
      ],
      href: "/dashboard/garantias", verified: true,
    }],
  },
  {
    id: "fiscal", name: "Factura electrónica", path: "/dashboard/fiscal",
    aliases: "factura electronica facturacion electronica dian documentos electronicos resoluciones numeracion", keys: "factura electronica|facturacion electronica|dian",
    about: "Para la facturación electrónica ante la DIAN: los documentos enviados, los que están pendientes o rechazados y la numeración con sus resoluciones.",
  },
  {
    id: "billing", name: "Datos de facturación", path: "/dashboard/store/billing",
    aliases: "datos de facturacion datos fiscales",
    about: "Son los datos de facturación de la tienda. Solo los ve el dueño o el administrador.",
  },
  {
    id: "products", name: "Productos", path: "/dashboard/products",
    aliases: "productos articulos referencias items mercancia catalogo de productos", keys: "producto|productos|articulos|referencias",
    about: "Es la lista de productos de la tienda: los buscas, los filtras, los editas, cambias fotos y precios, los activas o inactivas y los marcas para publicar en redes con Publícame. En «🔢 Códigos» se activan los códigos automáticos (PREFIJO + N.º interno, con prefijo de la tienda, por categoría o propio del producto; los códigos escritos a mano pasan al código de barras). Junto al buscador, la casilla «Código» busca solo el código exacto (1598 no trae 15980), y así funciona también en el POS, Inventario, Pedidos, la Lista general y Etiquetas. Si tocas el nombre de un producto en la lista se abre la edición rápida (foto, nombre, código de barras, categorías y descripción). Con F2 buscas otro producto para editar, también desde la pantalla de editar; si tienes cambios sin guardar te pregunta si guardas antes de cambiar. En el orden, «📥 Lo último que llegó» pone primero los productos del ingreso de mercancía más reciente: cada uno dice cuándo llegó, cuántas unidades y el N.º de ingreso (al tocarlo abre el comprobante), y arriba eliges Todo, Hoy, 7 días o 30 días. Solo muestra los ingresos que la persona puede ver (permiso de compras de su punto). En cada producto, en Precios, «Precio en los puntos» muestra lo que cobra el POS de cada punto (el precio de la tienda con la regla del punto). También ahí eliges qué etiquetas se ven en el catálogo y desde/hasta cuándo: Llegó nuevo, Bajó de precio (con el precio de antes que escribas), En promoción y Destacado.",
    creates: ["/dashboard/products/crear", "/dashboard/products/importar"],
    howto: [{
      id: "products.create", goal: "crear un producto", keywords: "producto articulo referencia item",
      steps: [
        "Abre Productos y toca «Nuevo producto».",
        "En «Lo básico», solo el nombre es obligatorio. Puedes poner foto, descripción corta, código y categoría.",
        "En «Precios» va el porcentaje de ganancia de cada lista. El precio sale solo cuando ingresas la factura de compra con el costo.",
        "Fotos y videos, descripción completa y características son opcionales.",
        "Toca «Crear producto».",
      ],
      href: "/dashboard/products/crear", verified: true,
    }, {
      id: "products.import", goal: "subir productos desde Excel", keywords: "excel importar masivo plantilla cargar subir",
      steps: [
        "En Productos toca «📥 Importar Excel».",
        "Toca «⬇️ Plantilla», llénala en Excel y toca «📂 Elegir archivo» para subirla.",
        "Revisa cuántos son nuevos y cuáles tienen error. Si traen unidades, elige el proveedor y la bodega: entran como un ingreso de factura.",
        "Toca «📥 Importar».",
      ],
      href: "/dashboard/products/importar", verified: true,
    }, {
      id: "products.bulk_update", goal: "cambiar precios de muchos productos con Excel", keywords: "actualizar masivo precios excel cambiar varios productos a la vez subir precios",
      steps: [
        "En «Importar y exportar», descarga «Productos»: el Excel trae la columna «ID RemHub».",
        "Cambia en Excel los precios, nombres, categorías o descripciones y guarda el archivo.",
        "En Productos toca «📥 Importar Excel» y sube ese archivo.",
        "Marca qué campos actualizar y qué hacer con las celdas vacías. Revisa el antes y el después; si quieres, toca «⬇️ Revisión en Excel».",
        "Toca «✅ Aplicar» y confirma. Si alguien cambió un producto mientras revisabas, ese no se toca y te avisa.",
      ],
      href: "/dashboard/products/importar", verified: true,
    }, {
      id: "products.arrived", goal: "ver lo último que llegó", keywords: "llego nuevo ultimo ingreso ultimos ingresos mercancia nueva recien llegados entro filtro llegada",
      steps: [
        "Abre Productos. En el celular, toca primero «⚙️ Filtros».",
        "En el orden (donde dice «Más nuevos») elige «📥 Lo último que llegó».",
        "Arriba de la lista elige desde cuándo: Todo, Hoy, 7 días o 30 días.",
        "Cada producto dice «📥 Llegó…» con las unidades y el N.º de ingreso; tócalo para ver el comprobante. Abajo, «Cargar más» trae ingresos más viejos.",
      ],
      href: "/dashboard/products", verified: true,
    }],
  },
  {
    id: "radar", name: "Radar de productos", path: "/dashboard/products/radar",
    aliases: "radar falencias publicame publicar productos sin foto sin precio quietos volvio llegaron codigo en el nombre",
    about: "Revisa los productos y te dice qué les falta: sin foto, sin precio, quietos o sin ventas, o con un código metido en el nombre. También arma el plan del día para publicar en redes con recordatorio, muestra lo que llegó o volvió en los últimos 7 días (y lo que llegó sin foto o sin categoría), y desde ahí puedes inactivar los que ya no hay.",
  },
  {
    id: "product-list", name: "Lista general de productos", path: "/dashboard/lista-productos",
    aliases: "lista general lista de precios consultar precios",
    about: "Es para consultar productos y precios sin poder cambiarlos.",
  },
  {
    id: "labels", name: "Etiquetas", path: "/dashboard/etiquetas",
    aliases: "etiquetas imprimir etiquetas qr data matrix pdf417 gs1 codigo de barras rotulos stickers adhesivos plantillas de etiquetas impresora de etiquetas",
    about: "Imprime etiquetas con QR, Data Matrix, PDF417 o código de barras (también GS1-128 con lote y vencimiento), nombre, referencia y precio en el papel de tu impresora (por ejemplo 3 etiquetas de 31×25 mm por fila). Eliges los productos y cuántas de cada uno (o llegas desde un producto, un ingreso, un traslado o la Lista general), la plantilla y la impresora, ves cada fila antes y se abre la ventana de impresión. Al elegir un producto en el buscador el cursor salta a su cantidad (Enter vuelve al buscador), y el botón «Imprimir» flotante está siempre abajo a la derecha. La lista se guarda sola en este equipo: al volver a Etiquetas sigue tu última lista, hasta que toques «Vaciar». Al registrar un ingreso de factura (o desde su historial, botón «🏷️ Etiquetas») se imprimen todas sus etiquetas de una vez, una por unidad, con tu plantilla. En «Plantillas» diseñas las tuyas moviendo textos, QR, códigos, imágenes y figuras en milímetros; en «Impresoras» configuras el papel y calibras con hojas de prueba; en «Historial» repites lo que ya imprimiste. Con la plantilla «QR inteligente» el QR sirve para dos cosas: el cliente que lo escanea con su celular ve el producto con el precio y las existencias del punto elegido en «Precios de» (y su WhatsApp; si está agotado o ya no se vende, productos parecidos), y el lector de RemHub toma solo el código para vender, contar o trasladar. Si el punto no tiene precios propios o catálogo público, la pantalla lo avisa. En «Escaneos» ves cuántas veces escanean cada producto, por punto, sin datos de quién lo escaneó.",
  },
  {
    id: "categories", name: "Categorías", path: "/dashboard/categories",
    aliases: "categorias grupos familias",
    about: "Agrupa los productos para ordenar el catálogo y los informes. Muestra cada categoría en tarjeta con su imagen, cuántos productos tiene, su orden y si se ve en el catálogo; arriba cuenta cuántas hay visibles, ocultas y sin imagen, y al tocar cada número filtra. También hay vista en lista.",
    howto: [{
      id: "categories.create", goal: "crear una categoría", keywords: "categoria grupo familia nueva",
      steps: ["Abre Categorías y toca «+ Nueva categoría». Se abre una ventana.", "Escribe el nombre y, si quieres, súbele una imagen y elige si se ve en el catálogo.", "Toca «Crear categoría»."],
      href: "/dashboard/categories", verified: true,
    }, {
      id: "categories.edit", goal: "cambiar una categoría", keywords: "editar categoria imagen orden ocultar",
      steps: ["Abre Categorías y toca la tarjeta de la categoría.", "Cámbiale el nombre, la imagen, el orden (el número más bajo sale primero) o si es «Visible» u «Oculta».", "Toca «Guardar». Desde ahí también puedes «Ver sus productos» o eliminarla."],
      href: "/dashboard/categories", verified: true,
    }],
  },
  {
    id: "inventory", name: "Inventario", path: "/dashboard/inventario",
    aliases: "inventario stock existencias bodega bodegas traslados ajustes kardex conteos compras facturas de compra proveedores cuentas por pagar", keys: "inventario|stock|existencias|traslados|kardex|compras|cuentas por pagar",
    about: "Aquí se maneja la mercancía: existencias por punto y bodega, traslados entre puntos, ajustes y auditorías de conteo (qué cuadra, qué sobra, qué falta y qué quedó sin contar, en unidades y en plata al costo), el «Inventario inicial» (la lista es todo lo que hay en esa bodega y lo demás queda en 0, con «↩️ Revertir» si te arrepientes), conteos, kardex, facturas de compra, proveedores, cuentas por pagar, la cuenta con los puntos y los vencimientos. El costo y las existencias entran con la factura de compra. La factura puede llevar descuentos del proveedor: un % en cada producto y otro a toda la factura (en % o en pesos, antes del IVA); el costo que entra al inventario y a la cuenta por pagar es el que queda con descuento, y el comprobante muestra el costo de lista y el descuento. En un punto con crédito, cada ajuste mueve su deuda con la bodega: lo que falta la baja y lo que sobra la sube, a precio de bodega (antes de aplicar te muestra cuánto). En el ingreso y en los ajustes, quien tiene permiso de Productos toca el nombre de un producto para editarlo rápido (foto, nombre, código de barras, categorías y descripción). Cada traslado que se guarda aquí aparece también como pedido interno (en camino), con su chat, sus cajas y el recibido: el inventario lo mueve una sola vez el traslado. Un traslado en tránsito se corrige con «✏️ Corregir productos», aquí o desde su pedido (después de «Revisó», solo el dueño o un administrador), y el pedido queda igual; uno anulado por error lo recupera el dueño o un administrador con «↩️ Deshacer anulación» (vuelve a tránsito y su pedido a «En camino»). En Existencias, con un punto o bodega elegido, «🖨️ Imprimir / PDF» saca la hoja para verificar su inventario: cada producto (con foto pequeña, mediana o grande, o sin foto) con lo que dice RemHub, una casilla «Contado» y un ✓, nunca con costos; si eliges una lista (precios P1 a P5) lleva también el precio de venta del punto, el total por producto y el valor de todo. En los buscadores de productos, el icono de escáner lee códigos con la cámara y F2 lleva al buscador.",
    howto: [{
      id: "inventory.purchase", goal: "ingresar una factura de compra", keywords: "compra factura de compra ingreso mercancia ingresar xml descuento descuentos rebaja",
      steps: [
        "Abre Inventario y luego Facturas de compra.",
        "Registra la factura del proveedor con los productos, las cantidades y los costos. También se puede cargar el XML, o un Excel o CSV con «📊 Cargar Excel o CSV» (reconoce los productos y crea los que falten antes de pasarlos a la factura).",
        "Si un producto está inactivo, igual sale en el buscador marcado «Inactivo»: lo agregas y lo activas ahí mismo o al registrar.",
        "Con «⚡ Editar rápido», debajo del nombre de cada producto, le cambias la foto, el nombre, el código de barras, las categorías o la descripción sin salir de la factura.",
        "Con «+ cód. proveedor» anotas cómo llama el proveedor a ese producto: al registrar queda aprendido y el buscador lo encuentra con ese código.",
        "Debajo de cada costo sale cuánto cambió frente a la última compra. Si cambia más del % de aviso (20 % si no lo cambias), al registrar te pide confirmar.",
        "Si el proveedor hizo descuento, en «🏷️ Descuentos» (debajo de los productos) marca «Por producto» para escribir el % en cada uno, o escribe el descuento a toda la factura en % o en pesos. Debajo del costo sale «con desc.»: ese es el costo que entra al inventario.",
        "Con eso suben las existencias y los precios se calculan con el porcentaje de ganancia de la tienda.",
      ],
      href: "/dashboard/inventario?tab=purchases", voice: "También puedes decirme «registrar una compra».", verified: true,
    }, {
      id: "inventory.purchase_order", goal: "hacer una orden de compra", keywords: "orden de compra ordenes de compra pedido pedir mercancia",
      steps: [
        "Abre Inventario, luego Compras y pagos, y la pestaña Órdenes de compra. Toca «＋ Nueva orden».",
        "Elige el proveedor, la fecha en que debe llegar y agrega los productos con su cantidad y el costo esperado. Toca «Guardar orden». No mueve el inventario.",
        "Puedes mandársela al proveedor con «Enviar por WhatsApp» o «Copiar».",
        "Cuando llegue la mercancía, abre la orden y toca «Recibir con factura»: la factura se llena con lo pendiente. Al registrarla, la orden compara lo pedido con lo que llegó.",
      ],
      href: "/dashboard/inventario?tab=orders", verified: true,
    }, {
      id: "inventory.transfer", goal: "hacer un traslado", keywords: "traslado trasladar enviar mercancia mover bodega punto",
      steps: [], href: "/dashboard/inventario?tab=transfers",
      voice: "Dime «quiero hacer un traslado» y lo hacemos hablando: me dices los productos y las cantidades, y antes de enviarlo te pregunto «¿Lo envío?».", verified: true,
    }, {
      id: "inventory.count", goal: "hacer un conteo", keywords: "conteo contar inventario fisico",
      steps: [], href: "/dashboard/inventario?tab=conteos", voice: "Abre o empieza un conteo y dime «quiero hacer un conteo»: te sigo por voz.", verified: true,
    }, {
      id: "inventory.audit", goal: "hacer una auditoría del inventario", keywords: "auditoria auditar rectificar cuadrar inventario conteo fisico que falta contar pendientes por contar faltantes sobrantes",
      steps: [
        "Abre Inventario y luego Ajustes. Elige la bodega y deja el motivo «Conteo físico».",
        "Arriba sale cuántos llevas contados y cuántos faltan de lo que el sistema dice que hay. Con «🔎 Ver lo que falta contar» ves esa lista: en cada producto toca «Contar» y escribe lo que contaste, o «No está» para que entre en 0.",
        "Debajo de la lista ves cuántos cuadran, sobran y faltan. Con «📊 Ver cuánto es en plata» ves el informe al costo sin aplicar nada.",
        "Toca «✅ Aplicar conteo y ver la auditoría». Te muestra cuántos cuadran, cuántos sobran, cuántos faltan y cuántos quedan sin contar, con la diferencia neta en plata. Confirma con «Aplicar y guardar auditoría».",
        "Solo se ajusta lo que sobra o falta. Lo que no contaste no se toca y queda en «Pendientes por contar» hasta que lo cuentes. El informe queda en «🔎 Auditorías de conteo», con Excel e Imprimir.",
      ],
      href: "/dashboard/inventario?tab=adjustments", verified: true,
    }, {
      id: "inventory.group_count", goal: "contar el inventario entre varias personas", keywords: "conteo en grupo contar entre varios varias personas al mismo tiempo celulares colaborativo ajuste en grupo a ciegas contraseña invitados enlace",
      steps: [
        "Abre Inventario y luego Ajustes. Elige la bodega y toca «👥 Nuevo conteo en grupo» (si quieres, márcalo «a ciegas» para que no vean lo que dice el sistema).",
        "Para que entre cualquiera (aunque no tenga cuenta), toca «🔑 Contraseña» y pon una de 4 a 8 números. Comparte el enlace y di la contraseña aparte: cada persona escribe su nombre y la contraseña y anota lo que cuenta, buscándolo o con «Contar escaneando». Si el mismo producto está en dos sitios, se suma lo de cada quien.",
        "Todos ven en vivo lo contado y quién contó cuánto. Cada persona solo cambia lo suyo.",
        "Al terminar, quien tiene «Ajustes de inventario» toca «Terminar y pasar al ajuste»: el total de cada producto queda en el ajuste para revisarlo y aplicarlo como siempre. Si no lo aplica, puede reabrir el conteo.",
      ],
      href: "/dashboard/inventario?tab=adjustments", verified: true,
    }, {
      id: "inventory.start", goal: "hacer un inventario inicial", keywords: "inventario inicial partida inicial punto de partida empezar de cero arrancar con lo contado lo que no este en la lista en cero sacar lo que no esta revertir conteo deshacer ajuste",
      steps: [
        "Abre Inventario y luego Ajustes. Elige la bodega y deja el motivo «Conteo físico».",
        "Elige «🚩 Inventario inicial». Te explica qué hace: la lista es todo lo que hay en esa bodega y lo que no esté en la lista queda en 0. Confirma con «Sí, es inventario inicial».",
        "Agrega lo que contaron. Arriba sale en rojo lo que se va a sacar; con «🧹 Ver lo que se va a sacar» lo revisas y, si algo sí está, tocas «Sí está: contar».",
        "Toca «🚩 Aplicar inventario inicial y ver el informe». Te muestra qué sobra, qué falta y qué se saca, en unidades y en plata. Marca la casilla «Entiendo…» y confirma.",
        "Si te arrepientes, abre ese informe en «🔎 Auditorías de conteo» y toca «↩️ Revertir»: todo vuelve como estaba, respetando lo que se haya vendido después. Solo se revierte el último conteo de esa bodega, una vez.",
      ],
      href: "/dashboard/inventario?tab=adjustments", verified: true,
    }, {
      id: "inventory.print_stock", goal: "sacar en PDF el inventario de un punto para verificarlo", keywords: "pdf imprimir imprimo imprime hoja inventario punto bodega existencias verificar revisar completo lista sacar precios valor fotos foto imagen imagenes tamaño grandes",
      steps: [
        "Abre Inventario y luego Existencias.",
        "Elige el punto o la bodega en el selector de lugar (en el celular está en «Más filtros»). Si quieres, filtra por categoría; con «Todos» salen solo los productos que tienen unidades en ese lugar, también los inactivos.",
        "Al lado de «🖨️ Imprimir / PDF», el selector de fotos decide si salen y de qué tamaño (pequeñas, medianas o grandes; más grandes caben menos productos por hoja) y el selector «sin precios / precios P1…P5» si sale el precio de venta del punto en esa lista (el de su regla, como lo cobra su POS, sin promociones).",
        "Toca «🖨️ Imprimir / PDF». En la ventana de impresión elige «Guardar como PDF» para tener el archivo, o imprímela.",
        "La hoja trae cuántos productos y unidades hay y, en cada producto, lo que dice RemHub, una casilla «Contado» y un ✓, nunca con costos. Con precios, también el precio, el total de cada producto y el valor de todo a ese precio. Si al revisar algo no cuadra, se corrige con una auditoría del inventario (Ajustes, motivo «Conteo físico»).",
      ],
      href: "/dashboard/inventario?tab=stock", verified: true,
    }],
  },
  {
    id: "orders", name: "Pedidos", path: "/dashboard/pedidos",
    aliases: "pedidos pedidos de clientes pedidos internos solicitudes whatsapp ventas en linea", keys: "pedido|pedidos|pedidos internos|pedidos de clientes",
    about: "Tiene dos partes: los pedidos de clientes que llegan por el catálogo o WhatsApp, y los pedidos internos, cuando un punto le pide mercancía a la bodega. Al recibir un pedido interno, si llegó un producto que no venía en el envío, se toca «📦 Llegó algo más»: se suma al traslado y queda en el chat para revisarlo. Quien despacha puede juntar varios pedidos que salen del mismo lugar en un lote (una sola lista para sacarlos y luego repartir lo de cada punto) y deshacerlo cuando quiera; lo que escribe en «Enviar» se guarda solo. En «Productos» del pedido están la lista y las cajas juntas: arriba, los cuadritos de las cajas (Caja 1, Caja 2…). Se chulean los productos y se toca la cajita naranja: de una vez se crea una caja nueva con ellos (todo lo que les queda) y salen de la lista; el aviso trae «Adhesivo» y «Deshacer». Cada toque es una caja nueva. Si no hay nada chuleado, la cajita deja elegirlos tocándolos en la lista (con cuántas de cada uno). Guardar en caja deja chuleado lo que queda completo (no se chulea dos veces) y lo que va completo en cajas ya no sale en la lista: queda solo en su caja (buscándolo sí aparece, con su caja). Sacarlo de la caja le quita el chulo y vuelve a la lista. Tocar una caja muestra su contenido y deja meterle los chuleados, elegir más productos, mover o sacar (así se dejan menos unidades), ponerle nombre, color, peso, medidas y sello, cerrarla, vaciarla o borrarla con todo (sus productos vuelven a la lista). Se imprime en carta, tirilla o adhesivo de guía de la medida que uses (10×15, 10×10 o la que escribas, eligiendo si lleva contenido, QR, origen y logo). También se puede empacar escaneando (lector o cámara) a la caja activa. Las cajas no mueven inventario. Abajo del todo, el botón «🖨️ Imprimir lista» (el único para imprimir el pedido) pregunta de qué punto son los precios: el que recibe o de donde sale (su nombre sale en la hoja), u otro punto o los precios generales. La hoja deja cambiar el punto (cualquiera al que se tenga acceso), el precio 1 a 5 y un segundo precio, qué columnas salen (referencia, pidió/recibido, firmas, fotos), y se imprime o se descarga en Excel. Al final de la lista, «🏷️ Imprimir etiquetas» abre Etiquetas con todos los productos del pedido, sus unidades y los precios del punto que lo recibe (también lo puede hacer quien despacha); dentro de cada caja está «Etiquetas de sus productos». Quien recibe marca «Llegó esta caja» y lo que queda completo se chulea solo; el recibido se confirma una sola vez. Lo que se escribe en «Llegó» se guarda solo y todos lo ven al instante, con quién lo anotó (no se pierde al recargar); «Cancelar conteo» lo borra para todos, preguntando antes. Todos los cambios del pedido (cantidades, cajas, chulos, firmas, estado) se ven en vivo en todos los equipos. Los traslados hechos en Inventario también salen aquí como pedidos en camino. El filtro «⏰ Atrasados» muestra los que pasaron su fecha. Con la casilla «Código» encendida se escanea pase y pase, como en una caja registradora: en «Nuevo pedido» cada código leído (lector o cámara) agrega el producto o le suma 1 y la cantidad se cambia en la lista; en «Agregar al pedido» y en «Llegó algo más» lo leído se junta en una tanda con sus cantidades y se guarda todo junto con un botón (si uno no se puede, no se guarda ninguno). El dueño y los administradores pueden cambiar los datos de un pedido abierto con «✏️ Cambiar datos» (junto a «Pidió»): de dónde sale y para dónde va (solo mientras no ha salido), quién lo pidió, la prioridad, para cuándo y la nota. Si cambia de dónde sale, vuelve a «Enviado» para que lo tome el lugar nuevo y se borra el chuleo de empaque (antes pregunta); no se puede si ya hay unidades en cajas, firmas o si está en un lote. Cada cambio queda en el chat y en la auditoría. También pueden revertir un pedido un paso a la vez con «↩️ Revertir a…» (abajo del todo), escribiendo el motivo: de Recibido a En camino se deshace exacto lo recibido (inventario y deuda del punto) para volver a recibir bien; de En camino a Preparando se anula el traslado y las unidades vuelven a quien despacha (hay que firmar otra vez «Revisó» y «Lo lleva»), también si el traslado se hizo en Inventario; de Preparando a Enviado queda sin quien lo atienda. Todo queda en el chat. Mientras va en camino, «✏️ Corregir productos» (en la tarjeta del traslado, o en Inventario → Traslados) cambia cantidades, quita o agrega productos: el origen se ajusta por la diferencia y el pedido queda igual, con el cambio en su chat; antes de «Revisó» lo hace quien tiene permiso de traslados y después solo el dueño o un administrador (las firmas se quedan). Si un traslado o un pedido se anuló, canceló o rechazó por error, el dueño o un administrador toca «↩️ Deshacer anulación»: el traslado vuelve a tránsito (las unidades salen otra vez del origen, avisa si alguna queda en negativo) y su pedido a «En camino»; un pedido cerrado antes de salir vuelve a «Enviado» o «Preparando». Al anular un traslado, el chat del pedido dice quién lo anuló y el motivo.",
    howto: [{
      id: "orders.internal", goal: "hacer un pedido interno", keywords: "pedido interno pedir mercancia solicitar bodega",
      steps: [], href: "/dashboard/pedidos?tab=internos&nuevo=1", voice: "Toca «Nuevo pedido» y dime «quiero hacer un pedido interno»: te sigo por voz.", verified: true,
    }, {
      id: "orders.boxes", goal: "guardar productos de un pedido interno en cajas", keywords: "caja cajas empacar empaque guardar en caja pedido interno etiqueta caja qr",
      steps: [
        "Abre el pedido interno en Pedidos, pestaña «Pedidos internos», y entra a «Productos».",
        "Chulea los productos que van juntos (toca el círculo o el producto).",
        "Toca la cajita naranja de abajo (o «Caja nueva con N chuleados» en el panel de cajas): se crea la caja con ellos y salen de la lista.",
        "En el aviso de arriba toca «Adhesivo» para imprimirlo, o «Deshacer» si fue sin querer.",
        "Para dejar menos unidades en la caja, tócala y saca las que no van (botón −): vuelven a la lista.",
        "Para meter más a una caja que ya existe, chulea, toca la caja y «Meter aquí los chuleados».",
      ],
      href: "/dashboard/pedidos?tab=internos", verified: true,
    }, {
      id: "orders.box_delete", goal: "borrar una caja de un pedido interno", keywords: "borrar eliminar quitar caja cajas pedido interno empaque",
      steps: [
        "Abre el pedido interno en Pedidos, pestaña «Pedidos internos», y entra a «Productos».",
        "Toca la caja (el cuadrito de arriba).",
        "Toca «Borrar caja» y confirma: sus productos vuelven a la lista sin caja y sin chulo.",
      ],
      href: "/dashboard/pedidos?tab=internos", verified: true,
    }, {
      id: "orders.revert", goal: "revertir un pedido interno a un paso anterior",
      keywords: "revertir devolver deshacer pedido interno recibido en camino preparando enviado se equivocaron mal recibido paso atras",
      steps: [
        "Abre el pedido interno en Pedidos, pestaña «Pedidos internos» (solo el dueño o un administrador).",
        "Baja hasta el final y toca «↩️ Revertir a …».",
        "Escribe el motivo y toca «Revertir»: vuelve un paso (Recibido → En camino → Preparando → Enviado) y queda en el chat. También sirve para los traslados hechos en Inventario.",
      ],
      href: "/dashboard/pedidos?tab=internos", verified: true,
    }, {
      id: "orders.fix_transfer", goal: "corregir los productos de un pedido interno o traslado que va en camino",
      keywords: "corregir modificar cambiar cantidades productos quitar agregar traslado pedido interno en camino ya enviado revisado equivocaron",
      steps: [
        "Abre el pedido interno en Pedidos, pestaña «Pedidos internos» (o el traslado en Inventario → Traslados).",
        "En la tarjeta del traslado toca «✏️ Corregir productos»: cambia cantidades, quita o agrega productos.",
        "Escribe el motivo y toca «💾 Guardar corrección»: el origen se ajusta por la diferencia, el pedido queda igual y el cambio sale en su chat.",
        "Antes de «Revisó» lo hace quien tiene permiso de traslados; después, solo el dueño o un administrador.",
      ],
      href: "/dashboard/pedidos?tab=internos", verified: true,
    }, {
      id: "orders.unvoid", goal: "deshacer la anulación de un pedido interno o un traslado",
      keywords: "deshacer anulacion anulado cancelado rechazado revertir anular traslado pedido interno por error volver",
      steps: [
        "Abre el pedido cancelado o rechazado en Pedidos, pestaña «Pedidos internos» (o el traslado anulado en Inventario → Traslados). Solo el dueño o un administrador.",
        "Baja hasta el final y toca «↩️ Deshacer anulación» (en Traslados está en el traslado anulado).",
        "Escribe el motivo: si se anuló el traslado, las unidades salen otra vez del origen y el pedido vuelve a «En camino»; si se canceló antes de salir, vuelve a «Enviado» o «Preparando». Queda en el chat.",
      ],
      href: "/dashboard/pedidos?tab=internos", verified: true,
    }, {
      id: "orders.edit_internal", goal: "cambiar de dónde sale, para dónde va o quién pidió un pedido interno",
      keywords: "cambiar editar pedido interno sale de para destino origen quien pidio solicitante prioridad fecha nota datos envio",
      steps: [
        "Abre el pedido interno en Pedidos, pestaña «Pedidos internos» (solo el dueño o un administrador).",
        "Junto a «Pidió …» toca «✏️ Cambiar datos». En el celular, toca el encabezado o el menú «⋯».",
        "Elige de dónde sale la mercancía (quien despacha) y a dónde llega (el punto que pide), o quién lo pidió; también la prioridad, para cuándo y la nota. Si quedó al revés, toca «⇅ Invertir».",
        "Lee «Al guardar» y toca «Guardar cambios». Si ya chulearon el empaque, te pregunta antes de borrarlo.",
      ],
      href: "/dashboard/pedidos?tab=internos", verified: true,
    }, {
      id: "orders.by_product", goal: "buscar los pedidos que llevan un producto", keywords: "buscar pedido producto nombre codigo quien compro que pedidos llevan",
      steps: [
        "Abre Pedidos, pestaña «Pedidos de clientes».",
        "En «Buscar» escribe el nombre del producto o su código. No importan las tildes ni el orden de las palabras.",
        "Salen los pedidos que lo llevan, con el producto debajo. Si no aparece, toca «Ver en Todos» o «Buscar en todo el historial».",
      ],
      href: "/dashboard/pedidos?tab=clientes", verified: true,
    }],
  },
  {
    id: "operations", name: "Centro de operaciones", path: "/dashboard/operaciones",
    aliases: "centro de operaciones documentos movimientos",
    about: "Reúne los documentos y movimientos de la tienda en un solo lugar: ventas, pedidos, traslados y lo de inventario.",
  },
  {
    id: "clients", name: "Terceros y cartera", path: "/dashboard/clientes",
    aliases: "clientes terceros proveedores cartera creditos fiado deudas cobrar avisos de cobro fidelidad", keys: "cliente|clientes|tercero|terceros|cartera|fiado|creditos",
    about: "Aquí están los clientes y los proveedores, la cartera con lo que te deben (abonos, notas crédito y débito, y el estado de cuenta para mandarle al cliente por WhatsApp o en PDF), los avisos de cobro por WhatsApp, los clientes frecuentes y los puntos de fidelidad. Consumidor final no puede tener crédito.",
    howto: [{
      id: "clients.create", goal: "crear un cliente", keywords: "cliente tercero proveedor persona empresa",
      steps: [
        "Abre Terceros y cartera y toca «Nuevo tercero».",
        "Si es una persona: nombre completo, tipo y número de documento. Si es una empresa: razón social y NIT; el dígito de verificación se calcula solo.",
        "Celular, correo, dirección y cupo de crédito son opcionales.",
        "Toca «Crear tercero». Si el documento ya existe, te avisa.",
      ],
      href: "/dashboard/clientes", verified: true,
    }, {
      id: "clients.statement", goal: "mandarle el estado de cuenta a un cliente", keywords: "estado de cuenta extracto enviar mandar cliente deuda saldo pdf",
      steps: [
        "Abre Terceros y cartera, pestaña «Cartera».",
        "En la fila del cliente toca «Estado de cuenta».",
        "Toca «Enviar por WhatsApp», o «Ver, imprimir o PDF», o «Copiar enlace». El enlace vence en 30 días.",
      ],
      href: "/dashboard/clientes?tab=cartera", verified: true,
    }, {
      id: "clients.credit_note", goal: "hacer una nota crédito o débito", keywords: "nota credito nota debito ajuste descuento bajar subir deuda cartera",
      steps: [
        "Abre Terceros y cartera, pestaña «Cartera», y toca «Estado de cuenta» del cliente.",
        "En el documento toca «Nota crédito» para bajar la deuda o «Nota débito» para subirla. Necesitas el permiso «Créditos» y el documento debe estar confirmado.",
        "Elige el motivo, escribe el valor (la nota crédito no puede pasar del saldo) y el detalle, y confirma.",
        "Queda con número (NC-00001 o ND-00001) en la pestaña «Notas», en el estado de cuenta y en auditoría. Se puede anular con motivo.",
        "Si devuelven productos, toca «Devolver productos» en el documento y escribe cuántas unidades de cada uno: vuelven a la bodega, se quitan del documento y la deuda baja. Pide también el permiso «Devolución de venta» y no se puede anular.",
      ],
      href: "/dashboard/clientes?tab=cartera", verified: true,
    }],
  },
  {
    id: "social", name: "Catálogos y campañas", path: "/dashboard/social",
    aliases: "catalogos catalogo en linea tienda en linea campanas redes carrusel catalogo pdf", keys: "catalogo|catalogos|campanas",
    about: "Para los catálogos en línea que compartes con los clientes, el catálogo en PDF y las campañas para redes.",
  },
  {
    id: "landing", name: "Landing pages", path: "/dashboard/landing",
    aliases: "landing landing pages pauta anuncios pagina de producto",
    about: "Páginas de un producto para pauta y anuncios, con inventario aparte por punto y sus ventas y ganancia aparte.",
  },
  {
    id: "messages", name: "Mensajes", path: "/dashboard/mensajes",
    aliases: "mensajes chat llamadas equipo",
    about: "Chat y llamadas con el equipo de la tienda.",
  },
  {
    id: "profit", name: "Rentabilidad", path: "/dashboard/rentabilidad",
    aliases: "rentabilidad ganancia utilidad margen precios por punto limites de precio liquidaciones repartos simulador", keys: "rentabilidad|ganancia|ganancias|utilidad|liquidacion|liquidaciones",
    about: "Muestra la ganancia, que es la venta menos el costo, por punto y por producto. También están los precios por punto, los límites de precio, los repartos y liquidaciones de la ganancia y un simulador de precios.",
  },
  {
    id: "expenses", name: "Gastos y nómina", path: "/dashboard/gastos",
    aliases: "gastos egresos nomina sueldos empleados vales prestamos presupuestos gastos fijos reservas flujo de caja", keys: "gasto|gastos|nomina|nominas|sueldos|vales|prestamos|empleados|presupuestos",
    about: "Para los gastos de la tienda y de cada punto, los gastos fijos, los presupuestos, la nómina de los empleados, los vales y préstamos y las reservas. El dueño o el administrador ven además el flujo de caja de los próximos 30 días: lo que entra (ventas promedio y cartera) frente a lo que sale (proveedores, gastos y nómina).",
    howto: [{
      id: "expenses.create", goal: "registrar un gasto", keywords: "gasto egreso pago salida",
      steps: [
        "Abre Gastos y nómina, luego Gastos, y toca «Nuevo gasto».",
        "Pon cuánto fue, el valor total con impuestos, la categoría y en qué se gastó.",
        "Pon la fecha del gasto y, si se debe, la fecha límite de pago.",
        "Elige de quién es el gasto, la tienda o un punto, y guarda.",
      ],
      href: "/dashboard/gastos?tab=expenses&nuevo=gasto", verified: true,
    }],
  },
  {
    id: "team", name: "Comisiones y metas", path: "/dashboard/equipo",
    aliases: "comisiones metas ranking vendedores",
    about: "Las metas del mes por punto o por vendedor, cómo van, y las comisiones.",
  },
  {
    id: "payroll-e", name: "Nómina electrónica", path: "/dashboard/nomina-electronica",
    aliases: "nomina electronica dian", keys: "nomina electronica",
    about: "Para enviar la nómina electrónica a la DIAN.",
  },
  {
    id: "accountant", name: "Para el contador", path: "/dashboard/contador",
    aliases: "contador contabilidad asientos puc exportar siigo world office",
    about: "Arma los asientos contables con el PUC para exportarlos al programa del contador.",
  },
  {
    id: "store", name: "Mi tienda", path: "/dashboard/store",
    aliases: "mi tienda datos de la tienda logo nombre redes enlaces whatsapp",
    about: "Los datos de la tienda: logo, nombre, redes, enlaces y WhatsApp.",
  },
  {
    id: "plan", name: "Mi plan", path: "/dashboard/plan",
    aliases: "mi plan suscripcion mensualidad pagar remhub",
    about: "Tu plan de RemHub y sus pagos. Solo lo ven el dueño y el administrador.",
  },
  {
    id: "users", name: "Usuarios y permisos", path: "/dashboard/store/users",
    aliases: "usuarios permisos roles accesos equipo", keys: "usuarios|permisos|roles",
    about: "Para crear los usuarios del equipo y decidir qué puede hacer cada uno.",
    howto: [{
      id: "users.create", goal: "crear un usuario", keywords: "usuario empleado acceso persona del equipo vendedor sistema entrar ingresar al sistema",
      steps: [
        "Abre Usuarios y toca «Nuevo usuario».",
        "Pon el nombre visible, el usuario con el que va a entrar y una contraseña inicial de al menos 4 caracteres. Compártela por un canal privado.",
        "Elige en qué punto trabaja y dale permisos: una plantilla o uno por uno. Necesita al menos uno.",
        "Toca «Crear usuario».",
      ],
      href: "/dashboard/store/users", verified: true,
    }],
  },
  {
    id: "points", name: "Puntos", path: "/dashboard/puntos",
    aliases: "puntos sedes sucursales puntos de venta",
    about: "Para configurar los puntos de venta y las bodegas de la tienda.",
  },
  {
    id: "optional", name: "Funciones opcionales", path: "/dashboard/vender-mas",
    aliases: "funciones opcionales vender mas carritos abandonados avisame cupones envio gratis recompra",
    about: "Funciones que se encienden o se apagan, como carritos abandonados, «Avísame cuando llegue», cupones, envío gratis y recompra. Vienen apagadas.",
  },
  {
    id: "data", name: "Importar y exportar", path: "/dashboard/datos",
    aliases: "importar exportar excel descargar subir datos", keys: "datos|importar|exportar|importar y exportar",
    about: "Para descargar en Excel los datos de la tienda (productos, existencias, terceros, cartera, ventas, compras, traslados, gastos, caja y más) y para subir datos desde Excel. Con ⚙️ en cada tema eliges filtros, qué columnas salen, su orden y su nombre, el color, la portada y, en productos, las fotos; ese diseño se guarda como plantilla propia o compartida con la tienda. Al importar con «Actualizar los que ya existen» muestra el antes y el después de cada campo. En «🕘 Historial» están las actualizaciones de productos por Excel, y de cada una se baja el antes y el después. Cada descarga queda en la auditoría.",
    howto: [{
      id: "data.export_custom", goal: "exportar a Excel con mis columnas", keywords: "personalizar exportacion columnas plantilla excel fotos filtros",
      steps: [
        "Abre «Importar y exportar» y quédate en «⬇️ Exportar».",
        "En el tema que quieres (por ejemplo Productos), toca «⚙️».",
        "Elige los filtros (y las fechas si el tema las usa) y toca «▶️ Preparar».",
        "En «Columnas» marca las que salen, muévelas con ▲ ▼ y escribe otro nombre si quieres. Abajo ves las primeras filas.",
        "Elige el tema de color y si lleva portada. Para usarlo otra vez, toca «➕ Guardar como plantilla».",
        "Toca «⬇️ Descargar Excel».",
      ],
      href: "/dashboard/datos", verified: true,
    }],
  },
  {
    id: "security", name: "Copias y seguridad", path: "/dashboard/seguridad",
    aliases: "copias de seguridad respaldo backup seguridad",
    about: "Para las copias de seguridad de la tienda.",
  },
  {
    id: "audit", name: "Auditoría", path: "/dashboard/auditoria",
    aliases: "auditoria quien hizo historial de cambios espia",
    about: "Muestra quién hizo qué, cuándo y qué cambió en la tienda.",
  },
];

/** El módulo de una ruta: el de ruta más larga que coincide (/dashboard/products/radar es Radar, no Productos). */
export function moduleOfPath(path: string): ModuleInfo | null {
  const p = path.split("?")[0].replace(/\/+$/, "") || "/";
  const hits = MODULES.filter((m) => p === m.path || p.startsWith(m.path + "/"));
  return hits.sort((a, b) => b.path.length - a.path.length)[0] ?? null;
}
