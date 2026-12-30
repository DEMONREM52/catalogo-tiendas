/**
 * Novedades de RemHub: qué cambió y en qué páginas. De aquí sale el aviso de «Nueva versión».
 *
 *   · Solo se avisa si alguna novedad toca la página donde está la persona (`paths`) o si es `important`.
 *   · Si no la toca, la versión nueva se aplica sola al cambiar de sección (sin molestar).
 *   · `demo` son los pasos del simulador que se muestra antes y después de actualizar.
 *
 * Al publicar algo que la gente deba notar: agregar una entrada al final con el siguiente `id`.
 * `paths` son inicios de ruta («/dashboard/pedidos» cubre todo lo de pedidos). Sin `paths` = no se avisa.
 */
import type { Release } from "./release";

export type { Release, ReleaseStep } from "./release";
export { isPanelPath, releaseTouches } from "./release";

export const RELEASES: Release[] = [
  {
    id: 1, date: "2026-10-30", title: "Agregar y quitar productos de un pedido interno",
    summary: "Quien despacha puede mandar más productos o quitar los que no hay. Cada cambio queda en el chat.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📦", text: "Abre un pedido interno" },
      { icon: "➕", text: "Toca «Agregar producto al envío»" },
      { icon: "🔎", text: "Busca el producto y escribe cuántas" },
      { icon: "💬", text: "Queda en el chat: «Sara agregó 2 × Trípode»" },
    ],
  },
  {
    id: 2, date: "2026-10-30", title: "Firmas por enlace desde «Preparó»",
    summary: "Manda un enlace (WhatsApp, QR o copiar) para que los bodegueros firmen desde su celular, sin cuenta.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "✍️", text: "En «Firmas de responsables» toca 🔗 Enlace" },
      { icon: "📲", text: "Mándalo por WhatsApp o muestra el QR" },
      { icon: "🧑‍🔧", text: "El bodeguero firma con el dedo" },
      { icon: "✅", text: "La firma aparece en el pedido «por enlace»" },
    ],
  },
  {
    id: 3, date: "2026-10-31", title: "Lista de chequeo del pedido",
    summary: "Chulea cada producto al empacarlo o al recibirlo: se pone verde y sube en orden.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "⚪", text: "Toca el círculo de un producto" },
      { icon: "🟢", text: "Se pone verde y sube arriba" },
      { icon: "📊", text: "La barra muestra «12 de 56»" },
      { icon: "🎉", text: "Al terminar, queda en el chat" },
    ],
  },
  {
    id: 4, date: "2026-11-01", title: "Buscar dentro del pedido",
    summary: "Encuentra un producto que ya está en el pedido. Con un solo resultado, Enter lo chulea.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "🔎", text: "Escribe en «Buscar en este pedido»" },
      { icon: "🎯", text: "Queda solo el producto que buscas" },
      { icon: "⏎", text: "Enter lo chulea y limpia la búsqueda" },
    ],
  },
  {
    id: 5, date: "2026-11-03", title: "Un solo enlace para el pedido y su traslado",
    summary: "El enlace del pedido muestra la conversación y, cuando sale, pasa solo al seguimiento del traslado.",
    paths: ["/dashboard/pedidos", "/firma-pedido", "/traslado"],
    demo: [
      { icon: "🔗", text: "Comparte el enlace del pedido" },
      { icon: "💬", text: "Quien lo abre ve los productos y la conversación" },
      { icon: "🚚", text: "Al enviarlo, el mismo enlace es el seguimiento" },
    ],
  },
  {
    id: 6, date: "2026-11-03", title: "Guardar producto desde abajo en el celular",
    summary: "Al editar o crear un producto en el celular, el botón de guardar queda abajo, a la mano del pulgar.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "✏️", text: "Cambia algo del producto" },
      { icon: "👇", text: "Abajo aparece «💾 Guardar cambios»" },
      { icon: "✅", text: "Guarda sin subir hasta arriba" },
    ],
  },
  {
    // Botones más fáciles de tocar, esqueletos de carga y «reducir movimiento»: en toda la app, sin avisar.
    id: 7, date: "2026-11-03", title: "Botones más cómodos de tocar",
    summary: "Áreas táctiles de 44 px, botones de cerrar más grandes y cargas que muestran la forma del contenido.",
    paths: [],
  },
  {
    id: 8, date: "2026-11-03", title: "Avisos de actualización más inteligentes",
    summary: "Solo te pedimos actualizar si cambió algo de la página donde estás, y te mostramos qué cambió.",
    paths: [],
  },
  {
    // Cargas, POS táctil y botones con nombre: en toda la app, sin avisar.
    id: 9, date: "2026-11-03", title: "Cargas más claras y POS más cómodo en tablet",
    summary: "Esqueletos de carga en todo el panel, botones de cantidad más grandes en pantallas táctiles y cobro protegido contra doble envío.",
    paths: [],
  },
  {
    id: 10, date: "2026-11-03", title: "Un solo enlace que sabe de dónde viene cada visita",
    summary: "Ya no necesitas un enlace por red: RemHub reconoce Facebook, Instagram, TikTok, Google y YouTube solo, y lo manda al píxel de Facebook.",
    paths: ["/dashboard/landing", "/dashboard/social"],
    demo: [
      { icon: "🔗", text: "Copia el «Un solo enlace» del Kit de pauta" },
      { icon: "📱", text: "Lo abren desde Instagram, TikTok o Google" },
      { icon: "🧭", text: "RemHub reconoce de dónde llegó la visita" },
      { icon: "🔵", text: "El píxel lo recibe como traffic_source" },
    ],
  },
  {
    id: 11, date: "2026-11-03", title: "Emojis en el chat",
    summary: "Botón 😊 junto al clip: caras, gestos, tienda, símbolos y comida, con tus recientes primero.",
    paths: ["/dashboard/pedidos", "/dashboard/mensajes"],
    demo: [
      { icon: "😊", text: "Toca el botón de emojis junto al clip" },
      { icon: "📦", text: "Escoge una categoría (hay una de tienda)" },
      { icon: "👍", text: "El emoji entra donde estabas escribiendo" },
      { icon: "🕘", text: "Los que más usas quedan en «Recientes»" },
    ],
  },
  {
    id: 12, date: "2026-11-03", title: "Informes de traslados a la medida",
    summary: "Mira qué se trasladó a cada punto: agrupa por punto, ruta, producto, categoría, fecha o persona, y exporta a Excel o PDF.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "📊", text: "En Traslados toca «Informes»" },
      { icon: "🏬", text: "Escoge «Agrupar por»: punto, producto, mes…" },
      { icon: "📅", text: "Filtra fechas, puntos, estado o categoría" },
      { icon: "⬇️", text: "Descárgalo en Excel o imprímelo en PDF" },
    ],
  },
  {
    id: 13, date: "2026-11-03", title: "Las 4 firmas desde el pedido",
    summary: "«En camino» y «Recibió» también se firman en el panel del pedido, sin enlace.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📦", text: "Firman «Preparó» y «Revisó»" },
      { icon: "🚚", text: "En «En camino» toca «Enviar y firmar aquí»" },
      { icon: "✅", text: "Al llegar, «Recibió» se firma en el mismo panel" },
      { icon: "🔒", text: "Cada paso bloqueado dice qué falta" },
    ],
  },
  {
    id: 14, date: "2026-11-03", title: "Pedidos internos en colores",
    summary: "Cada estado tiene su color en la tarjeta, con barra de pasos, de dónde sale y a dónde llega.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "🟣", text: "Morado: enviado, esperando respuesta" },
      { icon: "🟠", text: "Naranja: preparando · Azul: en camino" },
      { icon: "🟢", text: "Verde: recibido · Rojo: urgente" },
      { icon: "💬", text: "Rosado: mensajes sin leer" },
    ],
  },
  {
    id: 15, date: "2026-11-03", title: "Nuevo aspecto: vidrio",
    summary: "Tarjetas, ventanas y menús transparentes como vidrio, con fondo de colores. Se apaga en Apariencia → Vidrio.",
    paths: ["/dashboard"],
    demo: [
      { icon: "✨", text: "Las tarjetas dejan ver el fondo, como vidrio esmerilado" },
      { icon: "🪟", text: "Las ventanas y avisos también son de vidrio" },
      { icon: "🧾", text: "En el POS e informes queda casi sólido para leer rápido" },
      { icon: "🌗", text: "Abajo a la izquierda: Apariencia → Vidrio para apagarlo" },
    ],
  },
  {
    id: 16, date: "2026-11-03", title: "Fondo animado en el panel",
    summary: "El fondo de la página principal (red con pulsos, lluvia de código y luz que sigue al mouse) ahora también en el panel.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🌌", text: "Detrás de las tarjetas de vidrio se mueve la red con pulsos" },
      { icon: "🖱️", text: "En computador, una luz sigue al mouse" },
      { icon: "🧾", text: "En POS e informes no va, para trabajar sin distracción" },
      { icon: "🌗", text: "Apariencia → Fondo animado para apagarlo" },
    ],
  },
  {
    id: 17, date: "2026-11-03", title: "Productos cómodos en el celular",
    summary: "En celular: el nombre se lee completo, los botones bajan a su fila, los filtros se pliegan y lo demás va en el menú ⋯.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "📱", text: "El nombre del producto a todo lo ancho" },
      { icon: "⚙️", text: "Toca «Filtros» para ver estado, stock y categoría" },
      { icon: "⋯", text: "Recargar, importar y exportar en el menú ⋯" },
      { icon: "💲", text: "Se ven P2 (mayor) y P3 (detal); el resto en computador" },
    ],
  },
  {
    id: 18, date: "2026-11-03", title: "Toca la foto para verla en grande",
    summary: "En Productos, la foto se amplía con una animación suave; doble toque o rueda para acercar.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "🖼️", text: "Toca la foto del producto" },
      { icon: "🔍", text: "Doble toque (o rueda del mouse) para acercar" },
      { icon: "✋", text: "Con zoom, arrastra para moverla" },
      { icon: "👇", text: "Desliza hacia abajo o toca el fondo para cerrar" },
    ],
  },
  {
    id: 19, date: "2026-11-03", title: "Pedido interno más ordenado en el celular",
    summary: "La ruta a todo lo ancho, la lista de empaque compacta y cada producto con chips cortos de existencias.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📤", text: "Arriba: de dónde sale → 📥 a dónde llega" },
      { icon: "📦", text: "Barra de empaque pequeña: 6/6 y «Faltan»" },
      { icon: "🔍", text: "Toca la lupa para buscar dentro del pedido" },
      { icon: "🖼️", text: "Toca la foto para verla en grande" },
    ],
  },
  {
    id: 20, date: "2026-11-03", title: "Más cómodo en el celular",
    summary: "Inventario, Pedidos y Clientes ordenados para el celular: lo que más usas a la vista y lo demás plegado.",
    paths: ["/dashboard/inventario", "/dashboard/pedidos", "/dashboard/clientes"],
    demo: [
      { icon: "📦", text: "Existencias en tarjetas con el total grande" },
      { icon: "⚙️", text: "Filtros plegados: toca «Filtros» o «Más filtros»" },
      { icon: "⋯", text: "Lo que se usa poco va en el menú ⋯" },
      { icon: "🖼️", text: "Toca la foto de un producto para verla en grande" },
    ],
  },
  {
    id: 21, date: "2026-11-03", title: "¿Hay en otros puntos? desde el POS",
    summary: "En cada producto del carrito puedes ver cuánto hay en los otros puntos y pedirlo con un toque.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "🛒", text: "Agrega el producto al carrito" },
      { icon: "🏬", text: "Toca «¿Hay en otros puntos?»" },
      { icon: "📍", text: "Mira cuánto hay en cada punto y bodega" },
      { icon: "📨", text: "«Pedir a otro punto» abre el pedido interno listo" },
    ],
  },
  {
    id: 22, date: "2026-11-03", title: "Permisos más claros",
    summary: "Al dar un permiso que necesita otro, se marca solo (ej. «Anular compras» marca «Compras»).",
    paths: ["/dashboard/store/users"],
    demo: [
      { icon: "🔗", text: "Cada permiso muestra lo que incluye" },
      { icon: "✅", text: "Marcar uno agrega el que necesita" },
      { icon: "❌", text: "Quitar el base quita los que dependen de él" },
      { icon: "🧩", text: "Las plantillas ya vienen completas" },
    ],
  },
  {
    id: 23, date: "2026-11-05", title: "Todo el panel más cómodo en el celular",
    summary: "Las tablas se ven como tarjetas, las explicaciones largas se ocultan y los menús desplegables se leen bien.",
    paths: ["/dashboard", "/admin"],
    demo: [
      { icon: "📱", text: "Cada fila de una tabla es una tarjeta" },
      { icon: "🏷️", text: "Cada dato lleva el nombre de su columna encima" },
      { icon: "✂️", text: "Sin párrafos largos debajo del título" },
      { icon: "▾", text: "Menús desplegables con fondo del tema" },
    ],
  },
  {
    id: 24, date: "2026-11-05", title: "Buscar dentro de un traslado",
    summary: "Al abrir los productos de un traslado (o al contar lo que llegó) hay un buscador por nombre o código.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🔍", text: "Escribe parte del nombre o el código" },
      { icon: "🔤", text: "No importan tildes ni mayúsculas" },
      { icon: "🔢", text: "Muestra cuántos coinciden" },
      { icon: "🖼️", text: "La foto se amplía al tocarla" },
    ],
  },
  {
    id: 25, date: "2026-11-05", title: "Pedidos internos más limpios",
    summary: "Menos recuadros y textos: cada pedido muestra lo justo y lo que necesita acción salta a la vista.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "🔢", text: "Los números van en las pestañas" },
      { icon: "🚚", text: "Arriba solo lo que pide acción" },
      { icon: "🃏", text: "Tarjetas más bajas: número, estado, ruta y hora" },
      { icon: "🎨", text: "La guía de colores, plegada al final" },
    ],
  },
  {
    id: 26, date: "2026-11-05", title: "Recibir un traslado, igual que un pedido",
    summary: "En el enlace del traslado y en Inventario se recibe tocando cada producto, con buscador, y el pedido interno se cierra solo.",
    paths: ["/dashboard/inventario", "/dashboard/pedidos", "/traslado"],
    demo: [
      { icon: "✅", text: "Toca cada producto al contarlo: se pone verde" },
      { icon: "➖", text: "Si falta algo, bájalo con − / +" },
      { icon: "📥", text: "«Recibir ahora» sin esperar las firmas de antes" },
      { icon: "🔗", text: "El pedido se cierra solo y queda en su chat" },
    ],
  },
  {
    id: 27, date: "2026-11-05", title: "Recibir cuando llega de más",
    summary: "Al recibir un traslado ya se puede anotar más de lo enviado: esas unidades se descuentan del origen.",
    paths: ["/dashboard/inventario", "/traslado"],
    demo: [
      { icon: "➕", text: "Sube la cantidad con + si llegó de más" },
      { icon: "🏬", text: "Las unidades de más salen del origen" },
      { icon: "📝", text: "Se pide una nota explicando la diferencia" },
      { icon: "💬", text: "El chat del pedido lo dice" },
    ],
  },
  {
    id: 28, date: "2026-11-06", title: "Más espacio para el chat del pedido",
    summary: "En el celular, el encabezado del pedido ocupa una sola línea y el chat se ve mucho más grande.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📏", text: "Número, ruta, llamar y cerrar en una fila" },
      { icon: "⋯", text: "Videollamada, buscar, silenciar y avisos en ⋯" },
      { icon: "👆", text: "Toca la ruta para ver todo el detalle" },
      { icon: "⌨️", text: "Las respuestas rápidas se esconden al escribir" },
    ],
  },
  {
    id: 29, date: "2026-11-06", title: "Pegar o arrastrar la foto",
    summary: "En la imagen del producto (y logos, categorías, catálogos) ya puedes arrastrar la foto o pegarla con Ctrl+V.",
    paths: ["/dashboard/products", "/dashboard/categories", "/dashboard/store", "/dashboard/social", "/admin"],
    demo: [
      { icon: "🖱️", text: "Arrastra la foto desde la carpeta al recuadro" },
      { icon: "📋", text: "O copia la imagen y toca «📋 Pegar»" },
      { icon: "⌨️", text: "O pon el mouse encima y presiona Ctrl+V" },
      { icon: "🗜️", text: "Se comprime sola antes de subir" },
    ],
  },
  {
    id: 30, date: "2026-11-06", title: "Buscar pedidos por producto",
    summary: "En Pedidos de clientes escribe el nombre, código o código de barras de un producto y salen los pedidos que lo llevan.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "🔎", text: "Escribe «camion» o el código RC 48786" },
      { icon: "🧾", text: "Salen los pedidos que llevan ese producto" },
      { icon: "📦", text: "Cada pedido muestra qué producto coincidió" },
    ],
  },
  {
    id: 31, date: "2026-11-06", title: "Anular pedido y traslado juntos",
    summary: "Si se anula el traslado de un pedido interno, el pedido queda cancelado y deja de salir «En camino». Quien tiene permiso de traslados lo puede anular desde el mismo pedido.",
    paths: ["/dashboard/pedidos", "/dashboard/inventario"],
    demo: [
      { icon: "🚚", text: "Abre el pedido que está «En camino»" },
      { icon: "🚫", text: "Toca «Anular pedido y traslado» y escribe el motivo" },
      { icon: "↩️", text: "La mercancía vuelve a quien la envió" },
      { icon: "💬", text: "El chat del pedido lo deja anotado" },
    ],
  },
  {
    id: 32, date: "2026-11-06", title: "Arrastrar la foto en la búsqueda por foto",
    summary: "En todos los buscadores por foto (POS, productos, lista y catálogo) puedes soltar la imagen en cualquier parte de la ventana, aunque ya haya resultados.",
    paths: ["/dashboard", "/admin"],
    demo: [
      { icon: "📷", text: "Abre la búsqueda por foto" },
      { icon: "🖱️", text: "Arrastra la foto desde una carpeta u otra página" },
      { icon: "📥", text: "Suéltala en cualquier parte de la ventana" },
      { icon: "📋", text: "O pégala con Ctrl+V, incluso en «Nombre o código»" },
    ],
  },
  {
    id: 33, date: "2026-11-06", title: "Comentarios por producto y botón flotante",
    summary: "Cada producto del pedido interno tiene sus comentarios (necesito más, otro color, dañado…) con «✓ Atendido». Agregar productos y bajar a las firmas siempre está a la mano. Firmar «Preparó» ya toma el pedido.",
    paths: ["/dashboard/pedidos"],
    important: true,
    demo: [
      { icon: "💬", text: "Toca 💬 en un producto y escribe o elige «➕ Necesito más»" },
      { icon: "✅", text: "Quien despacha lo marca «Atendido» o lo agrega al pedido con un toque" },
      { icon: "➕", text: "El botón «Agregar» flota abajo: no hay que bajar cada vez" },
      { icon: "⬇️", text: "La flecha baja directo a las firmas; ⬆️ sube al inicio" },
      { icon: "✍️", text: "Firmar «Preparó» deja el pedido tomado y en preparación" },
    ],
  },
  {
    id: 34, date: "2026-11-06", title: "Notificaciones más cómodas",
    summary: "La campana abre un panel completo (en el celular sube desde abajo y ya no se corta), con filtros de urgentes y nuevas.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🔔", text: "Toca la campana" },
      { icon: "📱", text: "En el celular el panel sube desde abajo, completo" },
      { icon: "🔴", text: "Filtra: Todas · Nuevas · Urgentes · Atención" },
      { icon: "👆", text: "Toca un aviso para ir directo; queda como visto" },
    ],
  },
  {
    id: 35, date: "2026-11-06", title: "Amethyst Glass: temas nuevos y tus propios temas",
    summary: "Nuevos temas oficiales Pearl Amethyst (claro) y Obsidian Amethyst (oscuro). Crea todos los temas que quieras con vista previa en vivo; se guardan en tu cuenta y te siguen en todos tus dispositivos.",
    paths: ["/dashboard", "/admin"],
    important: true,
    demo: [
      { icon: "🎨", text: "Toca el botón de apariencia (abajo a la izquierda)" },
      { icon: "💎", text: "Elige Pearl Amethyst, Obsidian Amethyst o Automático" },
      { icon: "➕", text: "«Crear tema»: colores, fondos, vidrio, bordes, letra…" },
      { icon: "👁️", text: "Míralo en vivo; «Cancelar» deja todo como estaba" },
      { icon: "📱", text: "Tu tema aparece al entrar desde otro celular o computador" },
    ],
  },  {
    id: 36, date: "2026-11-06", title: "Obsidian y Pearl más elegantes",
    summary: "Menos morado: superficies grafito (oscuro) o blanco perla (claro), vidrio más limpio y el violeta solo en lo que importa.",
    paths: ["/dashboard", "/admin"],
    demo: [
      { icon: "🖤", text: "Obsidian: negro y grafito con cristal ahumado" },
      { icon: "🤍", text: "Pearl: blanco perla con cristal claro" },
      { icon: "💜", text: "El violeta queda en botones principales y lo seleccionado" },
    ],
  },  {
    id: 37, date: "2026-11-06", title: "Obsidian Aurora: oscuro con más vida",
    summary: "El modo oscuro pasa a grafito ciruela con cristal ahumado: ya no es casi negro y cada capa se distingue mejor.",
    paths: ["/dashboard", "/admin"],
    demo: [
      { icon: "🌌", text: "Fondo ciruela oscuro en vez de negro" },
      { icon: "🪟", text: "Contenedores, filtros y filas con tonos distintos" },
      { icon: "✨", text: "Vidrio con bordes iluminados y reflejo suave" },
    ],
  },
  {
    id: 38, date: "2026-11-07", title: "Redes con sus iconos y colores",
    summary: "Las redes del catálogo se eligen tocando su icono, el nombre se escribe solo (sin errores) y al pegar el enlace se reconoce la red.",
    paths: ["/dashboard/social", "/dashboard/store"],
    demo: [
      { icon: "📲", text: "Toca + TikTok o + Instagram para agregarla" },
      { icon: "🔗", text: "Pega el enlace: la red se reconoce sola" },
      { icon: "🪄", text: "El nombre queda bien escrito automáticamente" },
    ],
  },
  {
    id: 39, date: "2026-11-07", title: "Tarjeta para compartir, a tu gusto",
    summary: "La tarjeta para estados e historias ahora trae 8 estilos listos o tus colores, 3 formatos, productos elegidos por ti, etiqueta y vista previa en vivo.",
    paths: ["/dashboard/social"],
    demo: [
      { icon: "🎨", text: "Elige un estilo o tus propios colores" },
      { icon: "📐", text: "Historia, publicación vertical o cuadrada" },
      { icon: "🛍️", text: "Toca los productos que quieres mostrar" },
      { icon: "📤", text: "Compártela directo a WhatsApp" },
    ],
  },
  {
    id: 40, date: "2026-11-07", title: "Usuarios y permisos, nuevos",
    summary: "Crear y editar usuarios ahora es un asistente por pasos con 67 permisos en 15 áreas, nivel de riesgo, plantillas, resumen de lo que verá y un mapa de permisos de todo el equipo.",
    paths: ["/dashboard/store/users"],
    demo: [
      { icon: "🧑‍💼", text: "Persona: nombre, usuario y contraseña" },
      { icon: "📍", text: "Acceso: punto donde trabaja o administrador" },
      { icon: "🛡️", text: "Permisos por área, con riesgo y plantillas" },
      { icon: "📋", text: "Resumen: qué verá y qué no podrá hacer" },
    ],
  },
  {
    id: 41, date: "2026-11-07", title: "Anticipos en las liquidaciones",
    summary: "Si un punto entrega dinero antes de liquidar, regístralo como anticipo: otra persona lo aprueba y se descuenta solo en la próxima liquidación, de un beneficiario o de todo el pozo.",
    paths: ["/dashboard/rentabilidad"],
    demo: [
      { icon: "💸", text: "Registra el anticipo con fecha, forma y soporte" },
      { icon: "✅", text: "Otra persona lo aprueba" },
      { icon: "🧮", text: "Se descuenta solo en la próxima liquidación" },
      { icon: "📄", text: "Queda en el informe PDF y en Excel" },
    ],
  },
  {
    id: 42, date: "2026-11-08", title: "Ganancia con el último costo",
    summary: "Cada punto puede calcular la ganancia de sus ventas con el último costo (el mismo del precio), sin pérdidas falsas por mercancía vieja más cara, y corregir ventas ya hechas que no estén en liquidaciones aprobadas.",
    paths: ["/dashboard/rentabilidad"],
    demo: [
      { icon: "⚖️", text: "Escoge «Último costo» en el punto" },
      { icon: "🔎", text: "Revisa qué ventas cambian" },
      { icon: "🪄", text: "Corrige y vuelve a preparar la liquidación" },
    ],
  },
  {
    id: 43, date: "2026-11-08", title: "Gastos compartidos y resumen de la liquidación",
    summary: "Registra gastos del punto (transporte, consumo…) junto a los anticipos y escoge cómo se reparte cada uno: mitad y mitad, según el reparto, otros % o uno solo. «Por liquidar hoy» muestra ventas, costo, ganancia, gastos, anticipos y lo que se paga.",
    paths: ["/dashboard/rentabilidad"],
    demo: [
      { icon: "🧾", text: "Toca «Gasto» y escribe en qué se gastó" },
      { icon: "⚖️", text: "Escoge mitad y mitad u otros %" },
      { icon: "📋", text: "Mira el resumen: ventas − costo − gastos − anticipos" },
    ],
  },
  {
    id: 44, date: "2026-11-08", title: "Anticipos: abono al costo de la mercancía",
    summary: "Los anticipos ahora se abonan al costo de la mercancía (bajan lo que la sede debe entregar) y no tocan la ganancia de los beneficiarios. Los gastos siguen restándose de la ganancia como escojas repartirlos.",
    paths: ["/dashboard/rentabilidad"],
    demo: [
      { icon: "💸", text: "Registra el anticipo que entregó la sede" },
      { icon: "📦", text: "Se abona al costo de la mercancía" },
      { icon: "🤝", text: "La ganancia se reparte completa (menos gastos)" },
    ],
  },
  {
    id: 45, date: "2026-11-08", title: "Liquidaciones firmadas y aviso de revisión",
    summary: "Cada liquidación se firma virtualmente: quien preparó, quien aprobó y cada beneficiario, con copia de los valores firmados. Al enviarla a revisión se ve quién la aprueba y le llega aviso al celular.",
    paths: ["/dashboard/rentabilidad"],
    demo: [
      { icon: "📨", text: "Envía a revisión: avisa a quien aprueba" },
      { icon: "✍️", text: "Firma con el dedo desde el enlace" },
      { icon: "📄", text: "Las firmas salen en el informe PDF" },
    ],
  },
  {
    id: 46, date: "2026-11-08", title: "Informes por fecha y hora, y liquidación del punto mejorada",
    summary: "Nuevo informe de ventas, costo y ganancia en cualquier rango con hora (por punto, día a día, productos y vendedores, con Excel y PDF). La liquidación del punto compara las 5 listas y explica cada producto con pérdida.",
    paths: ["/dashboard/rentabilidad", "/dashboard/inventario"],
    demo: [
      { icon: "📅", text: "Toca «Por fechas y horas» en Puntos" },
      { icon: "⏰", text: "Escoge desde y hasta, con la hora" },
      { icon: "⚠️", text: "En la liquidación mira «Pérdidas» y «Comparar listas»" },
    ],
  },
  {
    id: 47, date: "2026-11-08", title: "Mercancía del punto con el último costo de factura",
    summary: "La liquidación del punto puede valorizar con el último costo de factura (y el precio de bodega sobre ese costo), muestra el promedio y el último costo de cada producto y avisa los costos sospechosos.",
    paths: ["/dashboard/rentabilidad", "/dashboard/inventario"],
    demo: [
      { icon: "🧾", text: "Escoge «Costo: Último de factura»" },
      { icon: "🔒", text: "Lo trasladado conserva su precio de bodega" },
      { icon: "⚠️", text: "Revisa los costos sospechosos" },
    ],
  },
  {
    id: 48, date: "2026-11-08", title: "La deuda de los puntos sigue al último costo",
    summary: "Cuando la madre cambia el costo en una factura, la deuda de los puntos por las unidades que tienen se ajusta sola: nota crédito si baja, cargo si sube. Con historial y botón «Revaluar ahora».",
    paths: ["/dashboard/rentabilidad", "/dashboard/inventario"],
    demo: [
      { icon: "🧾", text: "La madre ingresa una factura más barata" },
      { icon: "♻️", text: "A cada punto le baja la deuda sola" },
      { icon: "📋", text: "Mira el historial en la liquidación del punto" },
    ],
  },
  {
    id: 49, date: "2026-11-08", title: "Cobrar el inventario inicial como deuda",
    summary: "Si un punto recibió su inventario inicial como factura propia, ahora se puede cobrar como deuda inicial con la bodega: solo lo que todavía tiene, a último costo + % de la bodega, con vista previa por producto.",
    paths: ["/dashboard/rentabilidad", "/dashboard/inventario"],
    demo: [
      { icon: "📥", text: "Abre la liquidación del punto" },
      { icon: "🧾", text: "Escoge el ingreso inicial y revisa la vista previa" },
      { icon: "✅", text: "Cóbralo: queda en la cuenta con la bodega" },
    ],
  },
  {
    id: 50, date: "2026-11-08", title: "Mercancía del punto igual en todas partes",
    summary: "«Mercancía en el punto» de la cuenta con puntos ahora suma todo lo que tiene el punto (también su inventario inicial), igual que la liquidación a precio de bodega.",
    paths: ["/dashboard/rentabilidad", "/dashboard/inventario"],
    demo: [
      { icon: "📦", text: "Mira «Mercancía en el punto» en la tarjeta" },
      { icon: "📊", text: "Abre la liquidación: el precio de bodega es el mismo" },
    ],
  },
  {
    id: 51, date: "2026-11-08", title: "Mercancía de los puntos a costo real",
    summary: "En la cuenta con puntos ahora ves la mercancía de cada punto a precio de bodega (lo que debe) y también a costo real (lo que costó).",
    paths: ["/dashboard/rentabilidad", "/dashboard/inventario"],
    demo: [
      { icon: "📦", text: "Precio de bodega: costo + % de la bodega" },
      { icon: "🏷️", text: "Costo real: lo que costó la mercancía" },
    ],
  },
  {
    id: 52, date: "2026-11-08", title: "Recalcular la deuda inicial",
    summary: "«Cobrar ingreso inicial» ahora suma los traslados que llegaron antes de activar el crédito (nunca se cobraron) y deja recalcular un ingreso ya cobrado: anula el cobro anterior y registra el nuevo.",
    paths: ["/dashboard/rentabilidad", "/dashboard/inventario"],
    demo: [
      { icon: "📥", text: "Abre «Cobrar ingreso inicial» y escoge el ingreso" },
      { icon: "🚚", text: "Mira la columna «Traslados sin cobro»" },
      { icon: "♻️", text: "Toca «Recalcular»: la deuda cambia solo la diferencia" },
    ],
  },
  {
    id: 53, date: "2026-11-08", title: "La liquidación abona la deuda con la bodega",
    summary: "Al aprobar la liquidación de un punto, el costo de lo vendido se abona solo a su cuenta con la bodega. Cambiar el % de la bodega recalcula la deuda sola, y «Cuadrar» deja la deuda en lo que de verdad debe.",
    paths: ["/dashboard/rentabilidad", "/dashboard/inventario"],
    demo: [
      { icon: "✅", text: "Aprueba la liquidación: el abono a la bodega queda solo" },
      { icon: "⚙️", text: "Cambia el % de la bodega: la deuda se recalcula" },
      { icon: "⚖️", text: "Usa «Cuadrar» en la liquidación del punto" },
    ],
  },
  {
    id: 54, date: "2026-11-08", title: "Informe del punto en PDF completo",
    summary: "La liquidación del punto se descarga como PDF completo: mercancía, cuenta con la bodega, por pagar, movimientos, comparación de listas, pérdidas, costos para revisar y todos los productos. En el celular se comparte directo.",
    paths: ["/dashboard/rentabilidad", "/dashboard/inventario"],
    demo: [
      { icon: "📊", text: "Abre la liquidación del punto" },
      { icon: "📄", text: "Toca «PDF completo»" },
      { icon: "📲", text: "En el celular, compártelo por WhatsApp" },
    ],
  },
  {
    id: 55, date: "2026-11-08", title: "Pestañas nuevas y buscador maestro",
    summary: "Las pestañas de cada sección tienen su ícono y su color para ubicarlas de un vistazo. Y el buscador (Ctrl+K) entiende lo que escribes: «vales», «nueva factura», «liquidasion» con error… te lleva directo a la pestaña o abre el formulario para crear.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🔍", text: "Toca Buscar o Ctrl + K" },
      { icon: "✍️", text: "Escribe «vales» o «nuevo vale»" },
      { icon: "⚡", text: "Enter: te lleva directo, o abre el formulario" },
    ],
  },
  {
    id: 56, date: "2026-11-08", title: "Crear y editar producto, más fácil",
    summary: "La ficha del producto ahora va por secciones (Lo básico, Precios, Inventario, Fotos y videos, Descripción, Características, Códigos y Catálogos), con lo listo marcado ✓, lo opcional señalado, vista previa de cómo se ve en el catálogo y Guardar siempre a la mano.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "📦", text: "Abre un producto o «Nuevo producto»" },
      { icon: "👉", text: "Ve sección por sección con «Siguiente»" },
      { icon: "👀", text: "Mira a la derecha cómo queda en el catálogo" },
    ],
  },
  {
    id: 57, date: "2026-11-08", title: "Buscadores más livianos",
    summary: "Los buscadores ya no consultan en cada letra: esperan a que pares de escribir (una sola letra espera más) y una línea debajo muestra cuándo va a buscar. Enter busca de una vez, y lo que buscaste hace poco no se vuelve a consultar.",
    paths: ["/dashboard"],
    demo: [
      { icon: "⌨️", text: "Escribe en un buscador" },
      { icon: "⏳", text: "La línea se llena mientras espera" },
      { icon: "⚡", text: "Enter para buscar de una vez" },
    ],
  },
  {
    id: 58, date: "2026-11-08", title: "Lista de productos más cómoda en el celular",
    summary: "Arriba solo queda el buscador y una fila de filtros que se desliza; el punto, la categoría y el orden se abren con «Filtros». Cada producto ocupa menos y hay un botón para volver arriba.",
    paths: ["/dashboard/lista-productos"],
    demo: [
      { icon: "🔎", text: "Busca arriba; la lista se ve casi completa" },
      { icon: "⚙️", text: "Toca «Filtros» para punto, categoría y orden" },
      { icon: "⬆️", text: "Botón flotante para volver arriba" },
    ],
  },
  {
    id: 59, date: "2026-11-08", title: "Mi tienda, por secciones",
    summary: "La configuración de la tienda ahora va por secciones con su ícono y color: Identidad, Apariencia, WhatsApp, Encuéntranos, Enlaces y dominio, Marketing y Google, Clientes, Copias y Acceso rápido. Arriba, el logo, el estado y Guardar.",
    paths: ["/dashboard/store"],
    demo: [
      { icon: "🏪", text: "Abre Mi tienda" },
      { icon: "👉", text: "Elige una sección a la izquierda (o arriba en el celular)" },
      { icon: "💾", text: "Guarda desde arriba" },
    ],
  },
  {
    id: 60, date: "2026-11-08", title: "Inicio e informes renovados",
    summary: "El inicio ahora tiene números que se animan, fichas de colores con su tendencia, «Lo que dicen tus números» (tu mejor día, el producto estrella, la proyección del mes y alertas), gráfica de ventas, ganancia o pedidos, dona de canales, tus días más fuertes y el podio de productos.",
    paths: ["/dashboard"],
    demo: [
      { icon: "💡", text: "Lee «Lo que dicen tus números»" },
      { icon: "📈", text: "Cambia la gráfica entre ventas, ganancia y pedidos" },
      { icon: "🏆", text: "Mira el podio de productos y tus días más fuertes" },
    ],
  },
  {
    id: 61, date: "2026-11-08", title: "Código de tienda para el equipo",
    summary: "Ahora tu equipo entra desde el mismo inicio de sesión: toca «Equipo», escribe el código de la tienda y luego su usuario y contraseña. El código lo pones en Mi tienda → Identidad.",
    paths: ["/dashboard/store"],
    demo: [
      { icon: "🔑", text: "Mi tienda → Identidad → Código de la tienda" },
      { icon: "🎲", text: "Toca «Generar» y guarda" },
      { icon: "👥", text: "Compártelo con tu equipo" },
    ],
  },
  {
    id: 62, date: "2026-11-08", title: "Catálogos y campañas más ordenados",
    summary: "Arriba las pestañas (Catálogos, Campañas, Imagen para redes y Landing pages). Cada catálogo con sus datos en una línea y tres botones: Editar, Ver y Compartir (enlace, WhatsApp, QR y PDF). Buscador y filtro de activos y pausados. Las campañas con su portada, estado y acciones claras.",
    paths: ["/dashboard/social"],
    demo: [
      { icon: "🛍️", text: "Busca o filtra tus catálogos" },
      { icon: "📤", text: "Toca «Compartir» para enlace, WhatsApp, QR o PDF" },
      { icon: "🎯", text: "En Campañas, muestra u oculta con un toque" },
    ],
  },
  {
    id: 63, date: "2026-11-09", title: "POS más cómodo en el celular",
    summary: "Al tocar un producto se pregunta la cantidad y te lleva a él en el carrito para revisar el precio. La lista ya no tiene doble barra para bajar. Abajo, el carrito pequeño con la cantidad de unidades y un botón para crear la remisión de una vez. En celulares sencillos el panel quita efectos para ir más rápido. En el comprobante del pedido se ve mejor el total y hay botón para completar el pedido.",
    paths: ["/dashboard/pos", "/pedido"],
    demo: [
      { icon: "🔢", text: "Toca un producto y escoge la cantidad" },
      { icon: "🛒", text: "El carrito de abajo muestra cuántas unidades llevas" },
      { icon: "⚡", text: "«Crear remisión» directo desde la barra" },
      { icon: "✅", text: "Al confirmar un pedido, complétalo ahí mismo" },
    ],
  },
  {
    id: 64, date: "2026-11-09", title: "Pedidos pendientes en la campana",
    summary: "La campana avisa cuántos pedidos tienes sin confirmar y cuántos confirmados sin completar, con el total; al tocar el aviso se abre Pedidos con esa lista. Y en el POS, cuando ya creaste la remisión, esa venta no vuelve a aparecer al entrar otra vez: solo se recupera la que no alcanzaste a crear.",
    paths: ["/dashboard", "/dashboard/pos", "/dashboard/pedidos"],
    demo: [
      { icon: "🔔", text: "Mira la campana: pedidos sin confirmar y sin completar" },
      { icon: "📦", text: "Toca el aviso y se abre la lista para atenderlos" },
      { icon: "🧾", text: "La venta ya creada no se vuelve a cargar en el POS" },
    ],
  },
  {
    id: 65, date: "2026-11-09", title: "El pedido de mercancía no se pierde",
    summary: "Mientras armas un pedido interno se guarda solo en este equipo. Si te sales por error, cierras la ventana o se recarga la página, al abrir «Pedir mercancía» otra vez sigue con todos los productos, cantidades y el mensaje. En la lista de pedidos internos aparece «Tienes un pedido sin enviar» para seguirlo. Se borra al enviarlo o con «Empezar de cero».",
    paths: ["/dashboard/pedidos", "/dashboard/lista-productos"],
    demo: [
      { icon: "💾", text: "Arma el pedido: se guarda solo" },
      { icon: "📝", text: "Si sales, toca «Seguir armándolo»" },
      { icon: "🗑️", text: "«Empezar de cero» si ya no lo necesitas" },
    ],
  },
  {
    id: 66, date: "2026-11-09", title: "Centro de operaciones en vivo",
    summary: "Ahora sí muestra todo lo que se mueve en el negocio y se actualiza solo: ventas de hoy con su gráfica por hora y comparación con ayer a la misma hora, ventas por punto, lo que está por confirmar y por completar, pedidos internos, traslados en camino, cajas, compras y gastos del mes. Abajo, todos los movimientos por día (ventas, pedidos, traslados, ingresos, ajustes, gastos y cajas) con filtros, buscador y enlace a cada uno. Accesos rápidos para vender, pedir mercancía, trasladar, ingresar factura o registrar un gasto.",
    paths: ["/dashboard/operaciones"],
    demo: [
      { icon: "🟢", text: "Se actualiza solo cada 45 segundos" },
      { icon: "📈", text: "Ventas de hoy contra ayer a la misma hora" },
      { icon: "⏳", text: "Filtra «Por atender» para ver lo pendiente" },
      { icon: "⌨️", text: "Teclas: V vender, P pedir, / buscar" },
    ],
  },
  {
    id: 67, date: "2026-11-09", title: "«¡Publícame!» y Radar de productos",
    summary: "En cada producto hay un botón con megáfono para marcar que lo publicaste hoy (y dónde). Escoge cada cuánto te lo recuerda: diario, cada 3 días, semanal, mensual o los días que quieras; cuando le toca, el megáfono se mueve y la campana te avisa. Nuevo modo Radar en Productos: la salud de cada ficha de 0 a 100, qué le falta (foto, precio, categoría, descripción, costo…), cuáles toca publicar, cuáles están quietos sin vender y agotados. Cada falencia abre el producto en otra ventana justo donde se arregla, y puedes marcar muchos como publicados a la vez.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "📣", text: "En el producto toca «Publícame»" },
      { icon: "⏰", text: "Escoge cada cuánto te lo recuerdo" },
      { icon: "📡", text: "Cambia a «Radar» para ver lo que falta" },
      { icon: "🩺", text: "Toca una falencia para arreglarla" },
    ],
  },
  {
    id: 68, date: "2026-11-09", title: "Radar de productos más completo",
    summary: "Plan de hoy con los productos que conviene publicar (lo atrasado primero) y aviso al celular a la hora que escojas. «¡Publícame!» trae un kit con el texto listo, las fotos y WhatsApp; al compartir queda marcado solo, y muestra cuánto se vendió la semana antes y después de cada publicación. El Radar muestra la plata quieta, sugiere trasladar a donde sí se vende, filtra por punto, detecta fotos rotas, pequeñas o repetidas, margen bajo y nombres largos, y «Nombre repetido» te muestra cuáles se llaman igual. Editor rápido sin salir, arreglos en grupo (categoría, activar, ocultar), tareas para el equipo, calendario de publicaciones con quién publicó más, gráfica de salud con meta y exportar a Excel.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "🗓️", text: "Mira tu «Plan de hoy» en el Radar" },
      { icon: "✨", text: "En «Publícame» usa el kit y WhatsApp" },
      { icon: "⚡", text: "Toca «Rápido» para arreglar sin salir" },
      { icon: "📋", text: "Selecciona productos y «Asignar» a alguien" },
    ],
  },
  {
    id: 69, date: "2026-11-09", title: "Plantillas de mensajes para publicar",
    summary: "Arma tus propios mensajes para publicar productos y úsalos con cualquiera: escribe el texto con botones para meter el nombre, precio, descripción, características, enlace, categoría, código, tienda y WhatsApp, negrilla y emojis, y míralo como se ve en WhatsApp. {NOMBRE} en mayúsculas pone el nombre en MAYÚSCULAS. Marca una con ⭐ para usarla siempre. Ya viene «Tu estilo»: 🔥 *NOMBRE* 🔥 💰🔥 *PRECIO* 🔥💰.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "📣", text: "Abre «Publícame» en un producto" },
      { icon: "📝", text: "Toca «Plantillas» en el kit" },
      { icon: "➕", text: "Arma tu mensaje con los botones" },
      { icon: "⭐", text: "Márcala para usarla siempre" },
    ],
  },
  {
    id: 70, date: "2026-11-09", title: "Comprar desde el enlace y «Lo más vendido»",
    summary: "La página del producto ahora vende: «Comprar ahora» (lo deja en el carrito y lo abre para pedir) y «Agregar y seguir comprando» (lo deja en el carrito del catálogo para sumar más), con cantidad, barra fija en el celular, aviso real de pocas unidades, «Lo más vendido» y «También te puede gustar». Cada plantilla del kit puede llevar a un catálogo (con su precio). En todos los catálogos sale «🔥 Lo más vendido» con insignias Top; se configura en Catálogos y campañas → Campañas: automático, a mano o apagado.",
    paths: ["/dashboard/social", "/dashboard/products"],
    demo: [
      { icon: "📝", text: "En la plantilla escoge a qué catálogo lleva el enlace" },
      { icon: "⚡", text: "El cliente toca «Comprar ahora» y pide" },
      { icon: "🛒", text: "O «Agregar y seguir comprando» para sumar más" },
      { icon: "🔥", text: "Configura «Lo más vendido» en Campañas" },
    ],
  },
  {
    id: 71, date: "2026-11-09", title: "Ofertas «antes y ahora» y destacados",
    summary: "En Precios de cada producto: «Precio de oferta» con fecha de fin opcional y etiqueta (Oferta, Nuevo precio, Liquidación…). Mientras dure se cobra en catálogos y POS, y se ve «Antes $20.000 · Ahora $15.000 · -25 %» con cuenta regresiva; al vencer vuelve solo al precio normal (los precios 1-5 no cambian). Marca productos ⭐ destacados: salen primero y en su franja. Los catálogos muestran «🏷️ Ofertas especiales» y «Destacados». El kit para publicar trae {precio_antes} y {descuento}, más emojis por categorías con buscador, cursiva y tachado, y los canales «Grupo de WhatsApp» y «Difusión de WhatsApp».",
    paths: ["/dashboard/products", "/dashboard/social"],
    demo: [
      { icon: "💲", text: "Producto → Precios → «Oferta y destacado»" },
      { icon: "📅", text: "Pon el precio de oferta y hasta cuándo" },
      { icon: "🏷️", text: "Se ve tachado el de antes en el catálogo" },
      { icon: "⭐", text: "Marca destacados para que salgan primero" },
    ],
  },
  {
    id: 72, date: "2026-11-09", title: "Botón de comprar siempre a la vista",
    summary: "En la página del producto la barra de compra queda fija abajo (celular y computador): cambias la cantidad ahí mismo, el carrito naranja se mueve suave para invitar a agregar y «Comprar» en verde lleva directo a pedir.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "📱", text: "Abre un producto desde el catálogo" },
      { icon: "➕", text: "Cambia la cantidad en la barra de abajo" },
      { icon: "🛒", text: "Toca el carrito para seguir comprando" },
      { icon: "⚡", text: "O «Comprar» para pedir de una" },
    ],
  },
  {
    id: 73, date: "2026-11-09", title: "Productos destacados que resaltan",
    summary: "Los productos ⭐ destacados salen primero en el catálogo con borde dorado que gira, cinta «Destacado» con brillo y botón de agregar dorado, y aparecen en la franja «Destacados». Puedes destacar varios a la vez desde el Radar (selecciona y toca «⭐ Destacar»), uno por uno en Producto → Precios, o por catálogo en Catálogos → Productos.",
    paths: ["/dashboard/products", "/dashboard/social"],
    demo: [
      { icon: "📡", text: "En el Radar selecciona productos" },
      { icon: "⭐", text: "Toca «⭐ Destacar»" },
      { icon: "✨", text: "Salen primero y dorados en el catálogo" },
    ],
  },
  {
    id: 74, date: "2026-11-10", title: "«Lo más vendido» por catálogo",
    summary: "En Campañas → Lo más vendido hay una pestaña General y una por cada catálogo. La general escoge en qué catálogos sale; cada catálogo puede tener la suya propia (automático, a mano o apagado, sus productos, título, subtítulo, emoji, cuántos mostrar). En automático, un catálogo con punto (como Zamora) muestra lo más vendido de ese punto. Los precios son siempre los de cada catálogo. Además, el carrito de la página del producto lleva al catálogo de donde vino el producto (Zamora, mayoristas…).",
    paths: ["/dashboard/social"],
    demo: [
      { icon: "🔥", text: "Campañas → Lo más vendido" },
      { icon: "🛍️", text: "Escoge en qué catálogos sale" },
      { icon: "✨", text: "En un catálogo toca «Personalizar»" },
      { icon: "😀", text: "Cambia su título, emoji y productos" },
    ],
  },
  {
    id: 75, date: "2026-11-10", title: "Funciones opcionales para vender más",
    summary: "Nueva sección Configuración → Funciones opcionales: un interruptor por función, todas apagadas hasta que las enciendas. Carritos abandonados (quién dejó su WhatsApp y no envió el pedido, para escribirle con un toque), «Avísame cuando llegue» en productos agotados, cupones de descuento (por % o por valor, con fechas, límite de usos y catálogos; no se suman a las ofertas) y la barra «te faltan $X para el envío gratis» con tus propios mensajes. La campana te avisa cuando hay carritos por recuperar o cuando llegó lo que alguien esperaba.",
    paths: ["/dashboard/vender-mas"],
    demo: [
      { icon: "🧩", text: "Configuración → Funciones opcionales" },
      { icon: "🔘", text: "Enciende la que quieras" },
      { icon: "🎟️", text: "Crea un cupón como BIENVENIDO" },
      { icon: "🛒", text: "Escríbele a quien dejó su carrito" },
    ],
  },
  {
    id: 76, date: "2026-11-10", title: "Más funciones opcionales: clientes, traslados y conteos",
    summary: "En Funciones opcionales ahora también puedes encender: imagen de oferta para estados (precio de antes tachado, el de ahora y el %), recompra y cumpleaños de clientes (a quién escribirle porque ya debería volver, quién cumple esta semana y el historial de cada cliente), traslados sugeridos («Zamora tiene 20 y no vende; Manhattan está en 0», arma el traslado con un toque) y conteo por zonas con aprobación (cuentas con la cámara sin cerrar la tienda y se ajusta solo la diferencia cuando alguien lo aprueba). El cierre del día también se puede apagar y ahora dice cuántos pedidos siguen sin confirmar.",
    paths: ["/dashboard/vender-mas", "/dashboard/clientes", "/dashboard/inventario"],
    demo: [
      { icon: "🧩", text: "Enciende la función en Funciones opcionales" },
      { icon: "🎂", text: "Clientes → Recompra: felicita y escribe" },
      { icon: "🔀", text: "Traslados → Ver desbalances" },
      { icon: "📷", text: "Stock → Conteos: cuenta una zona" },
    ],
  },
  {
    id: 77, date: "2026-11-10", title: "Primeros pasos guiados y tienda demo",
    summary: "Los primeros pasos de una tienda nueva ahora marcan el siguiente paso, incluyen «confirma tu primera venta» y celebran cuando terminas (se pueden apagar en Funciones opcionales). Para el administrador de RemHub: tienda de demostración en Admin → Tienda demo. Escoges una tienda de prueba y el usuario con el que entran los visitantes, tomas una foto y cada cierto tiempo (tú lo escoges) vuelve sola a como estaba. Los visitantes entran desde remhub.co/demo.",
    paths: ["/admin/demo", "/dashboard/vender-mas"],
    demo: [
      { icon: "🧪", text: "Admin → Tienda demo" },
      { icon: "🏪", text: "Escribe la tienda y el usuario demo" },
      { icon: "📸", text: "Toma la foto de la base" },
      { icon: "🚀", text: "Comparte remhub.co/demo" },
    ],
  },
  {
    id: 78, date: "2026-11-10", title: "POS: contado o crédito junto al pago",
    summary: "Al cobrar escoges primero «💵 De contado» o «💳 A crédito», justo encima de cómo paga: a crédito ya no salen efectivo ni vuelto, sino el cupo del cliente, botones de 8, 15, 30 o 60 días y la fecha en que vence. El dueño y los administradores salen como vendedores en todos los puntos. Y si una venta no alcanza a guardar el punto y el vendedor, ahora te avisa y puedes reintentar.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "🛒", text: "Agrega productos al POS" },
      { icon: "💳", text: "Toca «A crédito» junto al pago" },
      { icon: "📅", text: "Escoge en cuántos días paga" },
      { icon: "✅", text: "Crea la venta a crédito" },
    ],
  },
  {
    id: 79, date: "2026-11-10", title: "Volver a pedir: hazla de nuevo en el POS",
    summary: "En el comprobante de una venta, «🔁 Hacer de nuevo en el POS» te lleva al POS con los mismos productos ya agregados (a los precios de hoy) y con el cliente, el punto, el vendedor y el tipo de documento de la original. Cambia el cliente, agrega o quita productos y cobra.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "🧾", text: "Abre el comprobante de una venta" },
      { icon: "🔁", text: "Toca «Hacer de nuevo en el POS»" },
      { icon: "✏️", text: "Cambia cliente, vendedor o productos" },
      { icon: "✅", text: "Cobra la venta nueva" },
    ],
  },
  {
    id: 80, date: "2026-11-11", title: "Un vendedor en dos o más puntos",
    summary: "En Usuarios, al editar a alguien con punto, marca «También trabaja y vende en»: en el POS escoge entre sus puntos, ve sus existencias y sus documentos, y sale como vendedor en todos ellos. «También puede consultar» sigue siendo solo para ver.",
    paths: ["/dashboard/pos", "/dashboard/store/users"],
    demo: [
      { icon: "👤", text: "Edita un usuario con punto" },
      { icon: "🛒", text: "Marca «También trabaja y vende en»" },
      { icon: "📍", text: "En el POS escoge el punto donde está hoy" },
      { icon: "✅", text: "Vende con las existencias de ese punto" },
    ],
  },
  {
    id: 81, date: "2026-11-11", title: "Permisos del POS uno por uno",
    summary: "En Usuarios → Ventas y caja ahora puedes quitar por separado «Vender a crédito», «Apartados», «Cotizaciones» y «Ver ventas de otros vendedores». Quien ya tenía POS los conserva todos; sin «Ver ventas de otros», en Documentos cada vendedor ve solo las suyas.",
    paths: ["/dashboard/pos", "/dashboard/store/users", "/dashboard/apartados"],
    demo: [
      { icon: "👤", text: "Edita un usuario" },
      { icon: "💳", text: "Quita «Vender a crédito» si solo vende de contado" },
      { icon: "🧾", text: "Quita «Ver ventas de otros» para que vea solo las suyas" },
      { icon: "✅", text: "Guarda: la base lo exige también" },
    ],
  },
  {
    id: 82, date: "2026-11-11", title: "Conteos físicos con permiso propio",
    summary: "En Usuarios → Inventario ahora está «Conteos físicos»: decide quién cuenta por zonas sin darle el resto. Quien ya tenía Inventario lo conserva. Aprobar un conteo sigue pidiendo «Ajustes de inventario».",
    paths: ["/dashboard/inventario", "/dashboard/store/users"],
    demo: [
      { icon: "👤", text: "Edita un usuario" },
      { icon: "📋", text: "Marca o quita «Conteos físicos»" },
      { icon: "🔧", text: "Para aprobar conteos, «Ajustes de inventario»" },
    ],
  },
  {
    id: 83, date: "2026-11-12", title: "Buscar por foto, ahora hasta en celulares viejos",
    summary: "La cámara se abre dentro de RemHub (ya no se pierde la foto si el celular cierra el navegador), con linterna, zoom y tocar para enfocar. En celulares lentos se activa solo el «Modo liviano»: RemHub analiza la foto y el celular no descarga nada pesado.",
    paths: ["/dashboard/pos", "/dashboard/products", "/dashboard/lista-productos"],
    demo: [
      { icon: "📷", text: "Toca la cámara en el buscador" },
      { icon: "🔲", text: "Pon el producto dentro del cuadro" },
      { icon: "🔦", text: "Linterna o ×2 si está oscuro o pequeño" },
      { icon: "⚡", text: "En celulares lentos: Modo liviano" },
    ],
  },
  {
    id: 84, date: "2026-11-12", title: "📷 Buscar con foto en todos los buscadores de productos",
    summary: "Al lado de cada buscador de productos hay un botón de cámara: inventario, compras, traslados, conteos, pedidos internos, promociones, catálogos, landing, garantías, vales, rentabilidad, auditoría y más. Toma la foto y el producto se agrega, se filtra o se abre según la pantalla.",
    paths: ["/dashboard/inventario", "/dashboard/pedidos", "/dashboard/promociones", "/dashboard/social", "/dashboard/garantias", "/dashboard/gastos", "/dashboard/rentabilidad", "/dashboard/clientes", "/dashboard/auditoria", "/dashboard/products/radar"],
    demo: [
      { icon: "🔎", text: "Busca el botón 📷 al lado del buscador" },
      { icon: "📸", text: "Toma la foto del producto o su etiqueta" },
      { icon: "✅", text: "Toca el resultado: se agrega o se filtra" },
    ],
  },
  {
    id: 85, date: "2026-11-12", title: "🎙️ REM: arma traslados hablando",
    summary: "Toca 🎙️ REM arriba y di «quiero hacer un traslado». REM te contesta con voz, entiende de dónde a dónde, las referencias dichas («tres de la A B guion doce cuarenta») y te lee opciones si hay varias. Nada se envía sin que digas «sí».",
    // REM está en el encabezado de todas las páginas del panel.
    paths: ["/dashboard"],
    demo: [
      { icon: "🎙️", text: "Toca REM y di: quiero hacer un traslado" },
      { icon: "🏬", text: "«De bodega principal a Zamora»" },
      { icon: "📦", text: "«Tres de la AB-1240» · «la dos» · «quita el último»" },
      { icon: "✅", text: "«Listo» → REM resume → «Sí» y se envía" },
    ],
  },
  {
    id: 86, date: "2026-11-13", title: "🎙️ REM ahora también en conteos, pedidos internos, compras y POS",
    summary: "Dile a REM «quiero hacer un conteo», «un pedido interno», «registrar una compra» o «vender» y dicta los productos. En conteos: «zapatera hay doce». En compras: «diez de la AB-1240 a doce mil». Di «foto» para buscar con la cámara. Opcional: llamarlo diciendo «Oye REM».",
    paths: ["/dashboard"],
    demo: [
      { icon: "🎙️", text: "Toca REM: «quiero hacer un conteo»" },
      { icon: "📋", text: "«Zapatera negra hay doce»" },
      { icon: "📷", text: "«Foto» → toma la foto → «cuatro»" },
      { icon: "👂", text: "En ¿Qué le puedo decir?, enciende «Oye REM»" },
    ],
  },
  {
    id: 87, date: "2026-11-13", title: "🎙️ REM sigue solo al abrir el pedido interno",
    summary: "Al decirle «quiero pedir mercancía a la bodega», REM abre el nuevo pedido y sigue la conversación sin que lo vuelvas a tocar. Dentro de la ventana del pedido hay un botón 🎙️ REM para llamarlo.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🎙️", text: "«Quiero pedir mercancía a la bodega»" },
      { icon: "📦", text: "Se abre el pedido y REM pregunta los productos" },
      { icon: "🔘", text: "Botón 🎙️ REM junto a la ✕ de la ventana" },
    ],
  },
  {
    id: 88, date: "2026-11-13", title: "🗓️ Plan de hoy: «Ver otros» y meta a la mano",
    summary: "En el Radar, «Ver otros» cambia los productos sugeridos por otros nuevos. Los que toca publicar por recordatorio (📌) se quedan. La meta del día se cambia ahí mismo, sin entrar a ajustes.",
    paths: ["/dashboard/products/radar"],
    demo: [
      { icon: "🔄", text: "Toca «Ver otros» para ver productos nuevos" },
      { icon: "📌", text: "Los de recordatorio no se cambian" },
      { icon: "🎯", text: "Cambia «Meta 10» junto al contador" },
    ],
  },
  {
    id: 89, date: "2026-11-13", title: "🎙️ «Oye REM» entiende más formas y REM dice bien su nombre",
    summary: "REM se despierta aunque el celular escriba «oye ren», «olle rem» o «REM, quiero…». Ahora dice «Rrem» y no «rien». En ¿Qué le puedo decir? hay un botón para probar el llamado y ver qué oyó.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🧪", text: "REM → ¿Qué le puedo decir? → Probar «Oye REM»" },
      { icon: "👂", text: "Enciende «Llamarlo diciendo Oye REM»" },
      { icon: "🗣️", text: "«Oye REM, quiero hacer un traslado»" },
    ],
  },
  {
    id: 90, date: "2026-11-13", title: "🎙️ REM entiende aunque se equivoque y se le puede interrumpir",
    summary: "Si REM no encuentra el producto exacto («cámaras de la bts 30»), busca lo que suena parecido y pregunta: «¿Estás intentando decir cámara de seguridad triple solar VTS30?». Contéstale «sí», «esa» o «no» sin esperar a que termine. Entiende «necesito», «dame», «mándame»… al pedir.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🗣️", text: "«Necesito cinco cámaras de la bts 30»" },
      { icon: "🤔", text: "REM: «¿Estás intentando decir…?»" },
      { icon: "✅", text: "Interrúmpelo: «sí, esa»" },
    ],
  },
  {
    id: 91, date: "2026-11-13", title: "🎙️ REM más inteligente: pregunta cuando duda, aprende y te deja hablar encima",
    summary: "REM ya no agrega un producto que no se parece a lo que dijiste: si duda, pregunta. Si te equivocas o se equivoca, dile «no» o «esa no, la VTS 30» y lo corrige; lo que le confirmas o corriges lo aprende. En el computador puedes hablarle encima: se calla y te escucha la frase completa, aunque hagas pausas. «Oye REM» ahora está arriba en el panel, con interruptor.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🤔", text: "«Cinco cámaras vtf 30» → ¿Estás intentando decir…?" },
      { icon: "✋", text: "«No, es la VTS 30»: quita y corrige" },
      { icon: "🧠", text: "La próxima vez la encuentra sola" },
      { icon: "👂", text: "Interruptor «Oye REM» arriba en el panel" },
    ],
  },
  {
    id: 92, date: "2026-11-13", title: "🎙️ REM ya no se responde a sí mismo",
    summary: "Si el micrófono oye a REM por el parlante, lo reconoce y no lo toma como si fueras tú. Si pasa seguido, deja de escuchar mientras habla y te escucha al terminar (con audífonos puedes seguir interrumpiéndolo). Se puede apagar en ¿Qué le puedo decir? → «Interrumpirlo hablando».",
    paths: ["/dashboard"],
    demo: [
      { icon: "🔊", text: "REM ya no se oye a sí mismo por el parlante" },
      { icon: "🎧", text: "Con audífonos puedes hablarle encima" },
      { icon: "⚙️", text: "¿Qué le puedo decir? → «Interrumpirlo hablando»" },
    ],
  },
  {
    id: 93, date: "2026-11-13", title: "POS: editar todos los datos del cliente",
    summary: "Con un cliente elegido en el POS, «Editar todos los datos del cliente» abre su ficha completa (la misma de Clientes): documento, dirección, ciudad, régimen, lista de precios, vendedor, crédito y más. Al guardar, la venta toma los datos nuevos.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "👤", text: "Elige el cliente de la venta" },
      { icon: "🗂️", text: "Toca «Editar todos los datos del cliente»" },
      { icon: "💾", text: "Guarda: la venta se actualiza sola" },
    ],
  },
  {
    id: 94, date: "2026-11-13", title: "🎙️ REM: interrúmpelo siempre y «sí, necesito tres»",
    summary: "Ahora siempre puedes interrumpir a REM mientras habla, aunque use el parlante: ignora su propia voz y se calla apenas le hablas. Y entiende «sí, necesito tres», «esa, cinco» o «necesito tres» para confirmar con cantidad.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🤔", text: "REM: ¿Estás intentando decir…?" },
      { icon: "✋", text: "Interrúmpelo: «sí, necesito tres»" },
      { icon: "✅", text: "Lo agrega con 3" },
    ],
  },
  {
    id: 95, date: "2026-11-13", title: "🔮 REM ahora es una esfera que siempre está ahí",
    summary: "REM es una esfera de cristal morada que flota sobre todo el panel y reacciona cuando escucha y cuando habla. Enciéndelo una vez con el botón REM y queda ahí: llámalo diciendo «Rem…», interrúmpelo hablando y toca la esfera para ver la conversación o apagarlo. Abre cualquier sección («Rem, abre los gastos») y aprende de los errores en tu equipo.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🔮", text: "La esfera flota y reacciona a tu voz" },
      { icon: "🗣️", text: "«Rem, abre los gastos»" },
      { icon: "💬", text: "Tócala: ves la conversación o la apagas" },
    ],
  },
  {
    id: 96, date: "2026-11-13", title: "📦 Productos recuerda cómo lo dejaste",
    summary: "La lista de productos recuerda la búsqueda, los filtros, la categoría, el orden y hasta dónde bajaste: al volver de editar un producto sigues donde ibas. Y en la tarjeta para compartir, «Elegir yo» busca entre todos tus productos con foto, no solo los más nuevos.",
    paths: ["/dashboard/products", "/dashboard/social"],
    demo: [
      { icon: "🔎", text: "Tu búsqueda y filtros siguen ahí" },
      { icon: "↩️", text: "Vuelves al mismo punto de la lista" },
      { icon: "🖼️", text: "«Elegir yo» con cualquier producto" },
    ],
  },
  {
    id: 97, date: "2026-11-13", title: "🎙️ REM entiende «quiero ir a…» y «borra todo»",
    summary: "En medio de un traslado o una venta puedes decirle «quiero ir a campañas» o «¿puedes abrir la nómina?» y te lleva. Y «borra todo» o «el traslado bórralo» vacía la lista (antes te pregunta).",
    paths: ["/dashboard"],
    demo: [
      { icon: "🗣️", text: "«Quiero ir a campañas»" },
      { icon: "🧹", text: "«Borra todo» → ¿Borro los 5 productos?" },
      { icon: "✅", text: "«Sí» y queda vacía" },
    ],
  },
  {
    id: 98, date: "2026-11-13", title: "🎙️ REM suena en iPhone y entiende más",
    summary: "En iPhone REM ya puede hablar: el sonido se activa al tocarlo. Entiende «abre la rentabilidad de Zamora» aunque digas nombres de puntos o «ahora mismo», te dice la hora y el día, y no repite el saludo. En «¿Qué le puedo decir?» está «🔊 Probar sonido».",
    paths: ["/dashboard"],
    demo: [
      { icon: "📱", text: "Toca REM: ya suena en iPhone" },
      { icon: "📈", text: "«Abre la rentabilidad de Zamora»" },
      { icon: "🕒", text: "«¿Qué hora es?»" },
    ],
  },
  {
    id: 99, date: "2026-11-13", title: "🔮 La esfera de REM ya no se pierde en el celular",
    summary: "En el celular la esfera queda a la vista, lejos de las esquinas y de la barra del iPhone, y guarda su propio lugar (arrastrarla en el computador no la mueve en el celular). «Abre productos» ya abre Productos y no «Productos sin movimiento».",
    paths: ["/dashboard"],
    demo: [
      { icon: "📱", text: "La esfera siempre a la vista" },
      { icon: "✋", text: "Arrástrala: recuerda su lugar en cada equipo" },
      { icon: "📦", text: "«Abre productos» → Productos" },
    ],
  },
  {
    id: 100, date: "2026-11-13", title: "🙈 Inactiva productos desde el Radar",
    summary: "Cada producto del Radar trae el botón «Inactivar»: si ya no hay, tócalo y deja de venderse y de salir en los catálogos. Si te equivocas, toca «Deshacer». Los inactivos se ven quitando «Solo activos» y se reactivan con «Activar».",
    paths: ["/dashboard/products/radar"],
    demo: [
      { icon: "📡", text: "Revisa tus productos en el Radar" },
      { icon: "🙈", text: "«Inactivar» el que ya no hay" },
      { icon: "↩️", text: "«Deshacer» si te equivocas" },
    ],
  },
  {
    id: 101, date: "2026-11-13", title: "📣 «¡Publícame!» en la lista de Productos",
    summary: "Cada producto de la lista trae «¡Publícame!» en vez del botón de campaña, y se ve de un vistazo si ya está publicado: verde «Publicado hoy» o «hace X días», naranja o rojo «¡Publícame!» cuando ya toca, y morado si nunca se ha publicado. Tócalo para marcarlo publicado o cambiar cada cuánto te lo recuerda.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "🟢", text: "Publicado hoy" },
      { icon: "🟠", text: "¡Publícame! (ya toca)" },
      { icon: "🟣", text: "Publícame (nunca publicado)" },
    ],
  },
  {
    id: 102, date: "2026-11-13", title: "🗣️ REM dice su nombre en español",
    summary: "REM ahora dice «rem» como en español, no «Raiem»: además usa siempre una voz en español (prefiere Colombia) aunque el teléfono tarde en cargarlas. Si en tu teléfono aún no suena bien, en «¿Qué le puedo decir?» → «Cómo dice su nombre» oyes las opciones y eliges. En la lista de Productos, «¡Publícame!» queda solo como ícono: el color dice si ya está publicado.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🗣️", text: "«Hola, soy REM» con /rem/" },
      { icon: "🔈", text: "Elige cómo suena en tu teléfono" },
      { icon: "📣", text: "Publícame: solo el ícono, por color" },
    ],
  },
  {
    id: 103, date: "2026-11-13", title: "🗣️ REM ya no deletrea su nombre",
    summary: "REM se presenta diciendo «ren», de corrido y sin deletrear; en pantalla sigue apareciendo «REM». Si en tu teléfono prefieres otra forma, en «¿Qué le puedo decir?» → «Cómo dice su nombre» la eliges.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🗣️", text: "«Hola, soy REM» de corrido" },
      { icon: "🔈", text: "Prueba las opciones en tu teléfono" },
      { icon: "✅", text: "Queda la que elijas" },
    ],
  },
  {
    id: 104, date: "2026-11-13", title: "🗣️ Llama a REM diciendo «ren»",
    summary: "Como REM se pronuncia «ren», ahora también lo llamas así: «Ren, quiero ir a productos» o «Ren, abre los gastos». En pantalla sigue apareciendo «REM». Y si lo dices en medio de una conversación, entiende el resto de la frase.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🗣️", text: "«Ren, quiero ir a productos»" },
      { icon: "📦", text: "Abre Productos" },
      { icon: "🔮", text: "En pantalla sigue «REM»" },
    ],
  },
  {
    id: 105, date: "2026-11-13", title: "🔎 REM busca productos y te sigue ayudando",
    summary: "Di «Ren, búscame en los productos la cámara SC30A»: abre Productos, lo escribe en el buscador, te dice qué encontró y te pregunta qué quieres hacer. Después le sigues diciendo: «abre el primero», «inactívalo», «léemelos», «solo los agotados», «ordénalos por precio» o «busca otra cosa».",
    paths: ["/dashboard", "/dashboard/products"],
    demo: [
      { icon: "🗣️", text: "«Ren, búscame la cámara SC30A»" },
      { icon: "🔎", text: "La escribe en el buscador" },
      { icon: "💬", text: "«¿Qué quieres que haga por ti?»" },
    ],
  },
  {
    id: 106, date: "2026-11-13", title: "🧠 REM explica, responde y te dice cuánto vendiste",
    summary: "Pregúntale «¿para qué sirve la rentabilidad?» o «¿cómo registro un producto?» y te explica, con la opción de abrirlo. «¿Cuánto vendimos hoy?», «¿y ayer?», «¿cuánto he vendido yo?» o «lo más vendido» te lo dice con los datos de tus puntos. En Productos, «crea uno nuevo» abre el formulario. Y lo que aprende ahora es solo tuyo: en la conversación, «Lo que REM sabe de ti» te deja verlo, enseñarle lo que no entendió o borrarlo.",
    paths: ["/dashboard"],
    demo: [
      { icon: "❓", text: "«¿Para qué sirve la nómina?»" },
      { icon: "💰", text: "«¿Cuánto vendimos hoy? ¿Y ayer?»" },
      { icon: "✨", text: "«Crea uno nuevo» según la página" },
    ],
  },
  {
    id: 107, date: "2026-11-13", title: "📦 REM te dice existencias, gastos y cartera",
    summary: "Pregúntale «¿cuántas hay de la cámara SC30A?», «¿cuánto hemos gastado este mes?» o «¿cuánto nos debe Juan?». Dile «registra un gasto de 50 mil en arriendo» y te abre el gasto lleno para que lo revises y guardes. Si REM no te entiende, el dueño o el administrador le puede enseñar la frase para toda la tienda, sin ver quién la dijo.",
    paths: ["/dashboard"],
    demo: [
      { icon: "📦", text: "«¿Cuántas hay de la cámara?»" },
      { icon: "💸", text: "«Registra un gasto de 50 mil»" },
      { icon: "👑", text: "Enseñarle a REM para todos" },
    ],
  },
  {
    id: 108, date: "2026-11-13", title: "🧠 REM responde de todo el negocio",
    summary: "Pregúntale «¿qué tengo pendiente?», «¿cuánto vendimos este mes?», «¿cuánto ganamos?», «¿cuánto le debemos a los proveedores?», «¿cómo va la caja?» o «¿cómo van las metas?». Y dile «crea un cliente que se llama Juan Pérez con cédula…» o «crea un producto que se llama…»: te abre el formulario lleno para que lo revises y guardes. También explica cómo hacer apartados, cotizaciones, promociones y garantías.",
    paths: ["/dashboard"],
    demo: [
      { icon: "✅", text: "«¿Qué tengo pendiente?»" },
      { icon: "📈", text: "«¿Cuánto ganamos este mes?»" },
      { icon: "👤", text: "«Crea un cliente Juan Pérez»" },
    ],
  },
  {
    id: 109, date: "2026-11-13", title: "🤔 REM te pregunta «¿Quisiste decir…?»",
    summary: "Si REM oye mal o te equivocas al decirlo («cuanto bendimos oy», «el cuadre de caja», «cuánto debe juan peres»), ya no se queda en «no te entendí»: te propone lo más parecido y tú dices «sí», «la dos» o «no». Lo que elijas lo aprende: la próxima vez te entiende directo. Solo te sugiere lo que puedes usar.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🗣️", text: "«Cuanto bendimos oy»" },
      { icon: "🤔", text: "«¿Quisiste decir…?»" },
      { icon: "🧠", text: "La próxima vez entiende" },
    ],
  },
  {
    id: 110, date: "2026-11-17", title: "✅ «Por debajo del costo» con el costo correcto",
    summary: "El POS avisaba «precio por debajo del costo» comparando siempre con el costo promedio, aunque el precio se calcula con el último costo. Ahora el aviso, la alerta al administrador y la lista de Rentabilidad usan el mismo costo con que se calcula la ganancia del punto: si el punto usa el último costo, el aviso sale solo cuando de verdad se pierde plata.",
    paths: ["/dashboard/pos", "/dashboard/rentabilidad"],
    demo: [
      { icon: "🏷️", text: "Último costo $30.000" },
      { icon: "🛒", text: "Vendido a $36.512" },
      { icon: "✅", text: "Sin aviso falso" },
    ],
  },
  {
    id: 111, date: "2026-11-18", title: "🙈 Activa o inactiva desde el editor rápido",
    summary: "En el editor rápido del Radar, arriba, ahora se ve si el producto está activo o inactivo, con un botón para cambiarlo de una vez (sin esperar a «Guardar cambios») y «Deshacer» por unos segundos.",
    paths: ["/dashboard/products/radar"],
    demo: [
      { icon: "⚡", text: "Editor rápido" },
      { icon: "🟢", text: "Activo" },
      { icon: "🙈", text: "Inactivar al instante" },
    ],
  },
  {
    id: 112, date: "2026-11-18", title: "📦 Ingresa mercancía de productos inactivos",
    summary: "Si un producto inactivo vuelve a llegar, ahora sale en el buscador del ingreso (también por foto, por voz y al asociar un XML) marcado «🙈 Inactivo». Lo agregas a la factura y lo activas ahí mismo, uno por uno o todos con un toque. Si al registrar sigue inactivo, RemHub te pregunta si lo activas. Los que se apagaron solos por quedarse sin unidades se activan solos al registrar.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🔎", text: "Sale aunque esté inactivo" },
      { icon: "✅", text: "Activar aquí mismo" },
      { icon: "📦", text: "Registrar el ingreso" },
    ],
  },
  {
    id: 113, date: "2026-11-18", title: "⚡ Editor rápido en el ingreso de mercancía",
    summary: "Cada producto de la factura de compra tiene «⚡ Editar rápido» (debajo del nombre): el mismo editor del Radar para cambiar la foto, el nombre, el código de barras, las categorías, la descripción o activarlo/inactivarlo, sin salir del ingreso. Lo que cambies se ve de una vez en la línea.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "📦", text: "Factura de compra" },
      { icon: "⚡", text: "Editar rápido" },
      { icon: "📸", text: "Foto, nombre, categorías" },
    ],
  },
  {
    id: 114, date: "2026-11-18", title: "🏷️ Códigos del proveedor y aviso de costo",
    summary: "En el ingreso, cada producto tiene «+ cód. proveedor»: anotas cómo lo llama el proveedor (ej. 88130 para tu 529) y desde ahí el buscador lo encuentra también con ese código, en ingresos, POS y traslados. Los ves y quitas en la ficha del producto. Además, debajo de cada costo sale cuánto cambió frente a la última compra; si pasa del 20 % se marca en rojo y al registrar se pide confirmar.",
    paths: ["/dashboard/inventario", "/dashboard/products"],
    demo: [
      { icon: "🏷️", text: "88130 = producto 529" },
      { icon: "▲", text: "Costo +18 % vs última compra" },
      { icon: "⚠️", text: "Confirmar si pasa del 20 %" },
    ],
  },
  {
    id: 115, date: "2026-11-19", title: "📊 Carga la factura desde Excel o CSV",
    summary: "En el ingreso de mercancía, «📊 Cargar Excel o CSV»: subes la factura o remisión del proveedor, RemHub encuentra solo la fila de encabezados y las columnas (puedes cambiarlas) y reconoce cada producto por el código aprendido, el código, el código de barras, el código dentro del nombre (88130 → «CLOSET … 88130») o el mismo nombre. Los que no existen se crean de una vez, con su código si está libre. Antes de pasar a la factura ves qué se reutiliza, qué se crea, si cuadra con el total y si esa factura ya se ingresó.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "📊", text: "Excel o CSV del proveedor" },
      { icon: "🔎", text: "Reconoce los productos" },
      { icon: "✅", text: "Revisas y registras" },
    ],
  },
  {
    id: 116, date: "2026-11-19", title: "📋 Órdenes de compra",
    summary: "Nueva pestaña en Inventario → Compras y pagos: arma lo que le pides al proveedor (productos, cantidades, costo esperado y fecha) y mándaselo por WhatsApp. No mueve el inventario. Cuando llegue, «📥 Recibir con factura» llena el ingreso con lo pendiente; al registrarlo, la orden te muestra qué faltó, qué sobró, qué llegó con otro costo y qué llegó sin pedirlo.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "📋", text: "Pides al proveedor" },
      { icon: "📥", text: "Recibes con la factura" },
      { icon: "⚖️", text: "Faltó, sobró, otro costo" },
    ],
  },
  {
    id: 117, date: "2026-11-19", title: "📈 Flujo de caja de 30 días",
    summary: "En Gastos y nómina → Flujo de caja (solo el dueño o el administrador): día por día de los próximos 30 días, lo que entra (ventas promedio de las últimas 4 semanas según el día de la semana, y la cartera que vence) frente a lo que sale (proveedores, gastos y gastos fijos, nómina). Escribe la plata que tienes hoy y te dice si alcanza o desde qué día te faltaría. Lo vencido sale aparte.",
    paths: ["/dashboard/gastos"],
    demo: [
      { icon: "💵", text: "Plata de hoy" },
      { icon: "📅", text: "30 días: entra y sale" },
      { icon: "⚠️", text: "Desde qué día falta" },
    ],
  },
  {
    id: 118, date: "2026-11-19", title: "🏷️ Etiquetas en el catálogo: Nuevo, Bajó de precio, Promoción, Destacado",
    summary: "En cada producto (Precios, y también en el editor rápido) eliges qué etiqueta se ve en el catálogo y desde/hasta cuándo: 🆕 Llegó nuevo, ⬇️ Bajó de precio (escribes el precio de antes y sale tachado, solo si es mayor que el de hoy), 🔥 En promoción (con un texto corto como «2x1») y ⭐ Destacado (sale primero). Se apagan solas al vencer y no cambian lo que se cobra.",
    paths: ["/dashboard/products", "/dashboard/products/radar"],
    demo: [
      { icon: "🆕", text: "Llegó nuevo" },
      { icon: "⬇️", text: "Antes $45.000" },
      { icon: "📅", text: "Desde / hasta" },
    ],
  },
  {
    id: 119, date: "2026-11-19", title: "📦 ¡Volvió! y lo que llegó",
    summary: "Al registrar un ingreso, RemHub te dice qué productos volvieron a tener unidades (o llegaron por primera vez), cuántos clientes los esperaban en «Avísame» y cuáles llegaron sin foto o sin categoría. Desde ahí avisas a esos clientes, les pones «🆕 Nuevo» por 15 días o los abres en el Radar para publicarlos. El Radar también muestra lo que llegó en 7 días y marca los productos con un código metido en el nombre (ej. «CLOSET … 88130»).",
    paths: ["/dashboard/inventario", "/dashboard/products/radar"],
    demo: [
      { icon: "🔁", text: "¡Volvió!" },
      { icon: "🔔", text: "3 clientes lo esperaban" },
      { icon: "🔖", text: "Código en el nombre" },
    ],
  },
  {
    id: 120, date: "2026-11-19", title: "🆕 Comparte las novedades de un ingreso",
    summary: "Lo que llegó o volvió con un ingreso (y lo de los últimos 7 días en el Radar) se comparte de una vez: «💬 Novedades por WhatsApp» arma el mensaje con el nombre, el precio y el enlace de cada producto del catálogo que elijas, y «📄 Novedades en PDF» abre el catálogo en PDF solo con esos productos y el título «Novedades».",
    paths: ["/dashboard/inventario", "/dashboard/products/radar"],
    demo: [
      { icon: "📦", text: "Llegó mercancía" },
      { icon: "💬", text: "Mensaje con precios y enlaces" },
      { icon: "📄", text: "PDF de novedades" },
    ],
  },
  {
    id: 121, date: "2026-11-19", title: "💡 «También llevan» en el POS",
    summary: "Debajo del carrito, el POS sugiere lo que más se ha vendido junto con lo que el cliente lleva (últimos 120 días), por ejemplo «＋ FUNDA · 5 de cada 10». Solo sugiere lo que hay en ese punto y se agrega con un toque, con su precio de siempre. Se puede ocultar en cada venta.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "📱", text: "Llevan un celular" },
      { icon: "💡", text: "También llevan funda" },
      { icon: "＋", text: "Un toque y queda" },
    ],
  },
  {
    id: 122, date: "2026-11-19", title: "🚚 Traslados: precio por mayor y del punto al buscar",
    summary: "Al buscar un producto para armar o corregir un traslado ya no sale el costo: sale el precio por mayor y a cómo queda en el punto que recibe (con su regla de precio, igual que en su POS).",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🔎", text: "Buscas el producto" },
      { icon: "🏷️", text: "Precio por mayor" },
      { icon: "📍", text: "A cómo queda en el punto" },
    ],
  },
  {
    id: 123, date: "2026-11-19", title: "🖨️ Sin RawBT ya no te manda a Play Store",
    summary: "Si un celular quedó puesto para imprimir con la app RawBT y no la tiene instalada, al crear una venta o remisión ya no se abre Play Store: te quedas en RemHub y sale un aviso para ver el comprobante, imprimir con el navegador desde ahora o instalar RawBT.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "🧾", text: "Creas la remisión" },
      { icon: "⚠️", text: "Falta RawBT: te avisa" },
      { icon: "👀", text: "Ves el comprobante" },
    ],
  },
  {
    id: 124, date: "2026-11-20", title: "🏷️ Etiquetas con sugerencias",
    summary: "Al poner una etiqueta en el producto ahora hay atajos: cuánto dura (3, 7, 15 o 30 días, fin de mes o sin fin), empezar hoy o mañana, precios de antes sugeridos según el precio de hoy (con el % que se verá) y textos listos para la promoción (2x1, Lleva 3 paga 2, Últimas unidades…).",
    paths: ["/dashboard/products", "/dashboard/products/radar"],
    demo: [
      { icon: "⏱️", text: "Dura 7 días" },
      { icon: "⬇️", text: "Antes $50.000 · −10 %" },
      { icon: "🔥", text: "2x1 con un toque" },
    ],
  },
  {
    id: 125, date: "2026-11-20", title: "⬇️ «Bajó de precio» con el precio que de verdad tenía",
    summary: "RemHub ahora guarda cada cambio de precio. Al poner «Bajó de precio», te sugiere el precio que tenía antes (y hasta qué día) y a cómo se vendió en el catálogo en los últimos 6 meses, con el % de descuento que se verá. Los productos que cambien de precio desde hoy ya tendrán su historial.",
    paths: ["/dashboard/products", "/dashboard/products/radar"],
    demo: [
      { icon: "🕒", text: "Guarda el precio anterior" },
      { icon: "⬇️", text: "$9.000 hasta el 15/11" },
      { icon: "✅", text: "Un toque y queda" },
    ],
  },
  {
    id: 126, date: "2026-11-20", title: "📍 Ciudad y departamento con opciones",
    summary: "Al escribir la ciudad o el departamento salen los 1.122 municipios y los 33 departamentos de Colombia (lista oficial del DANE), sin importar tildes. Al elegir la ciudad se llena solo el departamento. Si la ciudad no está en la lista, puedes dejarla escrita como antes.",
    paths: ["/dashboard/clientes", "/dashboard/fiscal", "/dashboard/puntos"],
    demo: [
      { icon: "⌨️", text: "Escribe «villav»" },
      { icon: "📍", text: "VILLAVICENCIO · META" },
      { icon: "✅", text: "El departamento se llena solo" },
    ],
  },
  {
    id: 127, date: "2026-11-20", title: "💳 Crédito completo: notas, estado de cuenta y comprobante",
    summary: "La remisión o factura a crédito ahora dice «A crédito», con plazo, vencimiento, abonado, saldo y la firma del cliente. En el POS los documentos a crédito se marcan con su saldo. En Cartera cada cliente tiene «Estado de cuenta» para mandarlo por WhatsApp o guardarlo en PDF, y cada documento tiene «Nota crédito» (baja la deuda) y «Nota débito» (la sube), con número, motivo y auditoría. Consumidor final ya no puede comprar a crédito.",
    paths: ["/dashboard/clientes", "/dashboard/pos"],
    demo: [
      { icon: "🧾", text: "REMISIÓN · A CRÉDITO" },
      { icon: "➖", text: "NC-00001: −$20.000" },
      { icon: "📤", text: "Estado de cuenta por WhatsApp" },
    ],
  },
  {
    id: 128, date: "2026-11-20", title: "📦 Nota crédito devolviendo productos",
    summary: "En Cartera → Estado de cuenta, cada venta a crédito tiene «Devolver productos»: eliges cuántas unidades de cada producto devuelve el cliente, vuelven a la bodega de donde salieron, se quitan del documento (así ventas, ganancia y liquidaciones no las cuentan) y la deuda baja al precio al que se vendieron, con su nota crédito. El comprobante muestra la nota y lo devuelto.",
    paths: ["/dashboard/clientes"],
    demo: [
      { icon: "📦", text: "1 × CASTILLO devuelto" },
      { icon: "➖", text: "NC-00002: −$95.000" },
      { icon: "🏬", text: "Vuelve a la bodega" },
    ],
  },
  {
    id: 129, date: "2026-11-20", title: "🎨 El comprobante se pinta según cómo se pagó",
    summary: "Cada forma de pago tiene su color en el comprobante: crédito naranja (rojo si está vencido, verde cuando se paga), efectivo verde, transferencia azul, Nequi/Daviplata fucsia, tarjeta cian, pago mixto violeta y otras formas en gris. Arriba sale una etiqueta grande («💳 Venta a crédito · vence el 30/11/2026») y el total dice «Total a crédito» con el saldo.",
    paths: ["/pedido"],
    demo: [
      { icon: "🟧", text: "Venta a crédito" },
      { icon: "🟩", text: "Pagado en efectivo" },
      { icon: "🟦", text: "Pagado en transferencia" },
    ],
  },
  {
    id: 130, date: "2026-11-21", title: "📍 Lista general con el precio de tu punto",
    summary: "La lista general de productos ya no muestra el precio de la bodega principal a todos: cada usuario ve el precio de su punto, con la regla de ese punto (por ejemplo +15 %). El dueño ve el precio del punto que esté mirando y, debajo, el de la madre cuando cambia.",
    paths: ["/dashboard/lista-productos"],
    demo: [
      { icon: "🏬", text: "Bodega: $52.000" },
      { icon: "📍", text: "Cisneros: $59.800" },
      { icon: "✅", text: "Igual que en el POS" },
    ],
  },
  {
    id: 131, date: "2026-11-21", title: "👤 El POS empieza siempre con Consumidor final",
    summary: "Al abrir el POS y después de cada venta queda elegido el cliente Consumidor final (con su documento 222222222222), a precio de mostrador (lista 3). Si buscas otro cliente lo cambias; si escribes otro nombre o documento, la venta queda a ese cliente sin registrar y la ficha de Consumidor final no se modifica.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "👤", text: "CONSUMIDOR FINAL" },
      { icon: "🏷️", text: "Lista P3" },
      { icon: "🔁", text: "Vuelve solo tras cada venta" },
    ],
  },
  {
    id: 132, date: "2026-11-21", title: "📱 Lista general legible en el celular",
    summary: "En el celular cada producto de la lista general se ve completo: el nombre en hasta 3 líneas, el código y el precio en su propia línea (más grande), las existencias del punto a lo ancho debajo y los otros puntos bajando de línea en vez de cortarse.",
    paths: ["/dashboard/lista-productos"],
    demo: [
      { icon: "📝", text: "Nombre completo" },
      { icon: "💲", text: "Precio grande" },
      { icon: "📦", text: "Existencias debajo" },
    ],
  },
  {
    id: 133, date: "2026-11-21", title: "↩️ Reabrir una liquidación descartada por error",
    summary: "Si descartaste o rechazaste una liquidación por error, ábrela en el historial y toca «Reabrir (la descarté por error)»: vuelve exactamente como estaba (mismas ventas, anticipos, reparto y valores, sin recalcular) para enviarla a revisión y aprobarla. Solo se puede si después no se hizo otra liquidación de ese punto que ya tomó lo mismo. Pide el permiso de aprobar liquidaciones y queda en auditoría.",
    paths: ["/dashboard/rentabilidad"],
    demo: [
      { icon: "🗂️", text: "Liquidación #12 descartada" },
      { icon: "↩️", text: "Reabrir" },
      { icon: "✅", text: "Igual que antes, lista para aprobar" },
    ],
  },
  {
    id: 134, date: "2026-11-23", title: "🔢 Contar en desorden en los ajustes",
    summary: "En un ajuste de inventario, si buscas un producto que ya contaste, sale en verde con «Ya está en la lista» y lo que llevas. Al elegirlo te pregunta cuántas más encontraste y las suma a lo contado. Así cuentas por donde vayas, sin unir cantidades a mano. Si prefieres, «Cambiar el total» te lleva a la cantidad para escribirla.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🔎", text: "Buscas «philip» otra vez" },
      { icon: "✓", text: "Ya está en la lista: 7" },
      { icon: "➕", text: "Sumar 3 → ahora 10" },
    ],
  },
  {
    id: 135, date: "2026-11-23", title: "💾 El conteo de ajustes se guarda como borrador",
    summary: "Lo que vas contando en un ajuste de inventario se guarda solo en este equipo: si recargas, cierras la pestaña o se va el internet, al volver sigues donde ibas. Se borra al aplicar el ajuste o con «Descartar borrador». Si hubo ventas o traslados mientras tanto, al aplicar te avisa como siempre. Además, F2 abre la búsqueda para agregar otro producto.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🔢", text: "Cuentas 8 productos" },
      { icon: "🔄", text: "Recargas la página" },
      { icon: "💾", text: "Siguen ahí · F2 agrega otro" },
    ],
  },
  {
    id: 136, date: "2026-11-23", title: "🏬 Un conteo guardado por cada bodega",
    summary: "En los ajustes de inventario, si cambias de bodega ya no se pierde lo contado: el conteo de la anterior queda guardado y, al volver a elegirla, sigue ahí. En la lista de bodegas se ve cuáles tienen un conteo sin aplicar.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🔢", text: "Cuentas en SEDE ZAMORA" },
      { icon: "🏬", text: "Cambias a Bodega principal" },
      { icon: "📝", text: "ZAMORA · conteo sin aplicar (8)" },
    ],
  },
  {
    id: 137, date: "2026-11-23", title: "📋 Pedidos internos más fáciles en el celular",
    summary: "La lista de pedidos internos pone primero lo que te toca (revisar o confirmar que llegó), después lo urgente y lo que tiene mensajes sin leer. En el celular se ve en lista compacta, una fila por pedido, y caben muchos más; con el botón de al lado de actualizar cambias entre lista y tarjetas. Arriba hay filtros rápidos por estado (Enviados, Preparando, En camino, Urgentes, Sin leer) y por punto, para quien atiende a todos.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "👉", text: "Lo que te toca, arriba" },
      { icon: "📋", text: "Una fila por pedido" },
      { icon: "📍", text: "Filtra por estado o por punto" },
    ],
  },
  {
    id: 138, date: "2026-11-23", title: "🙈 Contar productos inactivos y activarlos ahí mismo",
    summary: "En los ajustes de inventario, el buscador ahora también muestra los productos inactivos, marcados «🙈 Inactivo». Al elegir uno te avisa y te pregunta si quieres activarlo: «Activar y contar» o «Contar sin activar». En la lista del conteo siguen marcados, con su botón «Activar». Activar pide el permiso de Productos.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🔎", text: "Buscas un producto inactivo" },
      { icon: "🙈", text: "«Este producto está inactivo»" },
      { icon: "✅", text: "Activar y contar" },
    ],
  },
  {
    id: 139, date: "2026-11-23", title: "👉 El siguiente paso del pedido, siempre a la mano",
    summary: "Dentro de cada pedido interno hay un botón grande con lo que te toca: «Firmar Preparó» (con cuántos llevas empacados), «Firmar Revisó», «Enviar», «Confirmar lo que llegó» o «Firmar y confirmar recibido». Está siempre abajo en Productos y, en el celular, también arriba del chat: ya no hay que bajar hasta las firmas. Si falta chulear algo, te avisa y te deja ver los que faltan.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📦", text: "12/14 empacados" },
      { icon: "👉", text: "Te toca: Firmar «Preparó»" },
      { icon: "🚚", text: "Luego: Enviar" },
    ],
  },
  {
    id: 140, date: "2026-11-23", title: "🧺 Sacar varios pedidos a la vez (opcional)",
    summary: "En «Por atender», si tienes dos o más pedidos por preparar, toca «Sacar varios pedidos a la vez», elige los que salen del mismo lugar y «Armar lista»: ves una sola lista con el total de cada producto y cuánto va para cada punto. Al chulear un producto se marca empacado en todos esos pedidos. Después firmas y envías cada pedido como siempre, desde los botones de abajo. Es solo una opción: si no la usas, todo sigue igual.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "🧺", text: "Eliges #54 y #56" },
      { icon: "📋", text: "VGR V172 · 6 → VITRINA 2 · SAN ROQUE 4" },
      { icon: "✅", text: "Chuleas una vez, queda en los dos" },
    ],
  },
  {
    id: 141, date: "2026-11-23", title: "🔴 Número en el ícono de RemHub",
    summary: "Si tienes RemHub instalado en el celular o el computador, el ícono de la app muestra cuántos pedidos internos te tocan (revisar o confirmar que llegó), como WhatsApp. Se actualiza solo mientras RemHub está abierto o en segundo plano.",
    paths: ["/dashboard"],
    demo: [
      { icon: "📱", text: "RemHub instalado" },
      { icon: "🔴", text: "Ícono con un 3" },
      { icon: "👉", text: "3 pedidos te tocan" },
    ],
  },
  {
    id: 142, date: "2026-11-24", title: "💰 Cobrar en una sola hoja (celular)",
    summary: "En el celular, «💰 Cobrar» abre una hoja con solo lo necesario: el total, el cliente, Remisión o Factura, de contado o a crédito y cómo paga, con el vuelto. El vendedor, la impresión y la nota quedan en «Más opciones».",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "🛒", text: "Toca «💰 Cobrar»" },
      { icon: "🧾", text: "Remisión o Factura" },
      { icon: "💵", text: "Efectivo · vuelto $15.000" },
    ],
  },
  {
    id: 143, date: "2026-11-24", title: "📋 El POS te dice qué va a pasar",
    summary: "Encima del botón de cobrar sale una frase con lo que hace la venta: qué documento se crea y con qué número, a quién, de qué punto se descuenta y si va a la DIAN. Si algo falla, sale en rojo con qué hacer. El «?» muestra el detalle.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "🧾", text: "Factura electrónica FE1234" },
      { icon: "📍", text: "Se descuentan 3 und. de tu punto" },
      { icon: "🏛️", text: "Se envía a la DIAN" },
    ],
  },
  {
    id: 144, date: "2026-11-24", title: "✅ Pantalla de «Listo» al vender",
    summary: "Al terminar la venta ves el número grande, el vuelto grande y si la DIAN la aceptó, en palabras. Tres botones: imprimir, mandarla por WhatsApp y nueva venta.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "✅", text: "REM-00045 creada" },
      { icon: "💵", text: "Vuelto $15.000" },
      { icon: "💬", text: "Mandar por WhatsApp" },
    ],
  },
  {
    id: 145, date: "2026-11-24", title: "🔎 Auditoría del conteo físico",
    summary: "En Ajustes, con el motivo «Conteo físico», ves cuántos llevas contados y qué falta de lo que el sistema dice que hay. Antes de aplicar sale el resumen: cuadran, sobran, faltan y sin contar. Lo que no cuentes no se toca y queda en «Pendientes por contar». El informe queda guardado, con Excel e Imprimir.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "📋", text: "111 contados · faltan 229" },
      { icon: "➖", text: "Faltan 19 (−40 und.)" },
      { icon: "⏳", text: "Pendientes por contar" },
    ],
  },
  {
    id: 146, date: "2026-11-24", title: "📦 Buscar pedidos por producto",
    summary: "En Pedidos de clientes escribe el nombre o el código de un producto y salen los pedidos que lo llevan, con el producto debajo. No importan las tildes ni el orden de las palabras. Si no aparece, puedes verlo en Todos o en todo el historial.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "🔎", text: "bolso pequeño" },
      { icon: "📦", text: "BOLSO PEQUEÑO CUERO" },
      { icon: "🧾", text: "#335 · SEDE ZAMORA" },
    ],
  },
  {
    id: 147, date: "2026-11-24", title: "✏️ Editar productos más rápido",
    summary: "En la lista de productos toca el nombre y se abre la edición rápida: foto, nombre, código de barras, categorías y descripción. Mientras editas un producto, «🔎 Otro producto» o F2 te deja buscar el siguiente; si tienes cambios sin guardar te pregunta si guardas y cambias, cambias sin guardar o sigues editando.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "👆", text: "Toca el nombre → edición rápida" },
      { icon: "⌨️", text: "F2 · Otro producto" },
      { icon: "💾", text: "Guardar y cambiar" },
    ],
  },
  {
    id: 148, date: "2026-11-24", title: "✏️ Editar rápido en ajustes y conteos",
    summary: "En Ajustes de inventario (y en el ingreso de factura) toca el nombre de un producto y se abre la edición rápida al lado: foto, nombre, código de barras, categorías y descripción, sin perder lo que llevas contado.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "👆", text: "Toca el nombre del producto" },
      { icon: "📸", text: "Foto · nombre · código de barras" },
      { icon: "📋", text: "El conteo sigue igual" },
    ],
  },
  {
    id: 149, date: "2026-11-24", title: "🤝 Los ajustes mueven la deuda del punto",
    summary: "En un punto con crédito, cada ajuste o conteo actualiza su deuda con la bodega: lo que falta la baja (la pérdida la asume la bodega) y lo que sobra la sube, a precio de bodega. Antes de aplicar ves cuánto baja o sube y cómo queda; la nota queda en Cuenta con puntos.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "➖", text: "Faltan 3 und.: baja $30.000" },
      { icon: "➕", text: "Sobran 2 und.: sube $20.000" },
      { icon: "🤝", text: "Debe $100.000 → queda $90.000" },
    ],
  },
  {
    id: 150, date: "2026-11-24", title: "🏪 Precio en los puntos",
    summary: "Al editar un producto, en Precios abre «Precio en los puntos» y ves lo que cobra el POS de cada punto en los 5 precios, con la regla que lo cambia (por ejemplo +15 % en todo el punto) y la diferencia con el precio de la tienda.",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "🏬", text: "Tienda · P3 $80.000" },
      { icon: "📍", text: "SEDE ZAMORA · +15 % · $92.000" },
      { icon: "📍", text: "P. LA VITRINA 514 · igual" },
    ],
  },
  {
    id: 151, date: "2026-11-25", title: "📦 Llegó algo que no venía",
    summary: "Al recibir un pedido interno, si llegó un producto que no estaba en el envío, toca «📦 Llegó algo más», búscalo y escribe cuántas llegaron y qué pasó. Se suma al traslado (sale de la bodega y entra a tu punto al confirmar) y queda en el chat para revisarlo.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📦", text: "Llegó algo más" },
      { icon: "🔎", text: "1 × MÁQUINA (no venía)" },
      { icon: "💬", text: "Queda en el chat: ⚠️ Revisen" },
    ],
  },
  {
    id: 152, date: "2026-11-25", title: "🚩 Inventario inicial y diferencias en plata",
    summary: "En Ajustes → Conteo físico ahora eliges «📋 Conteo normal» (lo que no cuentes no se toca) o «🚩 Inventario inicial» (la lista es todo lo que hay: lo demás queda en 0, en rojo y con confirmación). Antes de aplicar ves cuánto sobra, falta y se saca en unidades y en plata, y desde el informe puedes «↩️ Revertir» si te arrepientes.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🚩", text: "Elige «Inventario inicial»" },
      { icon: "🧹", text: "En rojo: lo que se va a sacar" },
      { icon: "💰", text: "Informe: sobran +$ · faltan −$ · neta" },
      { icon: "↩️", text: "¿Te arrepentiste? Revertir" },
    ],
  },
  {
    id: 153, date: "2026-11-26", title: "🗂️ Categorías más fáciles de ver",
    summary: "Las categorías ahora se ven en tarjetas con su imagen, cuántos productos tienen, su orden y si se ven en el catálogo. Arriba ves cuántas hay visibles, ocultas y sin imagen (toca un número para filtrar), y al tocar una categoría se abre una ventana para editarla o ver sus productos. También hay vista en lista.",
    paths: ["/dashboard/categories"],
    demo: [
      { icon: "🖼️", text: "Tarjetas con la imagen" },
      { icon: "🔢", text: "Visibles · Ocultas · Sin imagen" },
      { icon: "✏️", text: "Toca una para editarla" },
      { icon: "📦", text: "Ver sus productos" },
    ],
  },
  {
    id: 154, date: "2026-11-26", title: "🧺 Lotes de pedidos y cantidades que no se pierden",
    summary: "Lo que escribes en «Enviar» se guarda solo: si pidieron 5 y pones 8, al preparar, recargar o salir y volver sigue en 8, y los demás lo ven al instante (queda en el chat). En «Por atender», «Sacar varios pedidos a la vez» ahora junta los que elijas en un lote que ven todos: una sola lista con el total, tocas la cantidad de cada punto para repartir, o «Repartir lo que hay» si no alcanza. «Deshacer lote» los vuelve a separar sin perder nada. Cada pedido se firma y se envía por aparte, como siempre.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "✏️", text: "Pidió 5 · pones 8 · se guarda solo" },
      { icon: "🧺", text: "Juntas #64 y #66 en el lote #1" },
      { icon: "⚖️", text: "Hay 6: VITRINA 4 · MIRA PUES 2" },
      { icon: "↩️", text: "Deshacer lote: nada se pierde" },
    ],
  },
  {
    id: 155, date: "2026-11-26", title: "✍️ Firmas en una sola línea",
    summary: "En el pedido interno las firmas ya no ocupan un recuadro grande: se ve en una línea quién firmó cada paso y el botón «Compartir pedido» por si alguien tiene que firmar desde su celular. Para firmar, enviar o confirmar lo recibido se usa el botón «👉 Te toca» de abajo. Las firmas hechas se ven en «Ver firmas».",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "👉", text: "Te toca: Firmar «Preparó»" },
      { icon: "✅", text: "Preparó · JAVIER  ·  Revisó" },
      { icon: "🔗", text: "Compartir pedido (si hace falta)" },
    ],
  },
  {
    id: 156, date: "2026-11-26", title: "🔢 Cantidad al elegir productos para pedir",
    summary: "En la Lista general, al tocar un producto para pedirlo aparece «Pedir − 1 +» en la tarjeta, listo para escribir cuántas (por ejemplo 5). Eliges el siguiente y le pones 3, y así. La barra de abajo muestra cuántas unidades llevas y todo queda guardado; al tocar «Crear pedido» ya van con esas cantidades.",
    paths: ["/dashboard/lista-productos"],
    demo: [
      { icon: "☑️", text: "Tocas ADAPTADOR CAR PLAY → escribes 5" },
      { icon: "☑️", text: "Tocas CACEROLA 20 CM → escribes 3" },
      { icon: "🧺", text: "2 productos · 8 und. para pedir" },
      { icon: "📨", text: "Crear pedido con 5 y 3" },
    ],
  },
  {
    id: 157, date: "2026-11-27", title: "🏷️ Etiquetas: QR, código de barras y tus plantillas",
    summary: "Nueva sección «Etiquetas» (en Productos): eliges productos y cuántas de cada uno, la plantilla y la impresora, y ves cada fila antes de imprimir (por ejemplo 3 etiquetas de 31×25 mm). Los QR y códigos de barras son reales y nunca se cortan: si una referencia no cabe, te dice qué hacer. Diseña tus plantillas moviendo textos de varias líneas, QR, códigos, logo e imágenes en milímetros, y guárdalas para usarlas con cualquier producto. Llegas también desde un producto, un ingreso, un traslado o la Lista general con sus cantidades.",
    paths: ["/dashboard/etiquetas", "/dashboard/lista-productos", "/dashboard/products", "/dashboard/inventario"],
    demo: [
      { icon: "🔎", text: "MALUMETA ×10 · W 0806 ×5" },
      { icon: "🏷️", text: "Plantilla: Nombre, QR, referencia y precio" },
      { icon: "🖨️", text: "STARPOS · 3 × 31×25 mm · 5 filas" },
      { icon: "✏️", text: "Diseña y guarda tu plantilla" },
    ],
  },
  {
    id: 158, date: "2026-11-27", title: "🏷️ Todas las etiquetas de un ingreso, de una vez",
    summary: "Al registrar una factura de compra sale «🏷️ Imprimir todas»: se imprime una etiqueta por cada unidad que llegó, con tu plantilla y tu impresora de etiquetas, sin tocar nada más. En el historial de ingresos, el botón «🏷️ Etiquetas» de cada factura hace lo mismo para las que ya estaban ingresadas. Si quieres revisar antes la plantilla o las cantidades, toca «Elegir antes».",
    paths: ["/dashboard/inventario", "/dashboard/etiquetas"],
    demo: [
      { icon: "🧾", text: "Registras el ingreso #48" },
      { icon: "🏷️", text: "Imprimir todas · 110 etiquetas" },
      { icon: "🖨️", text: "Sale con tu plantilla, fila por fila" },
    ],
  },
  {
    id: 159, date: "2026-11-27", title: "▬ Separador entre productos en las etiquetas",
    summary: "Al imprimir etiquetas de varios productos, entre uno y otro sale una etiqueta en blanco con una franja negra gruesa: así se ve de un vistazo dónde terminan las de un producto y empiezan las del siguiente. Se activa o se quita en Etiquetas con «Separar productos» y se recuerda en cada equipo.",
    paths: ["/dashboard/etiquetas"],
    demo: [
      { icon: "🏷️", text: "YP 807 · YP 807 · YP 807" },
      { icon: "▬", text: "Separador" },
      { icon: "🏷️", text: "YP 805 · YP 805…" },
    ],
  },
  {
    id: 160, date: "2026-11-27", title: "🔫 El lector solo escribe: tú eliges el producto",
    summary: "En todos los buscadores de productos (POS, ingresos, traslados, pedidos internos, etiquetas, XML, foto) pistolear el código o dar Enter ya no agrega nada solo: Enter busca lo escrito y el producto se elige tocándolo, o bajando con ↓ y dando Enter. En alistamiento y recibido, Enter tampoco chulea solo.",
    paths: ["/dashboard"],
    demo: [
      { icon: "🔫", text: "Pistoleas: 7701234567890" },
      { icon: "🔎", text: "Se busca y muestra los resultados" },
      { icon: "⬇️", text: "↓ y Enter, o tocas el correcto" },
      { icon: "✅", text: "Se agrega el que elegiste" },
    ],
  },
  {
    id: 161, date: "2026-11-27", title: "▬ Separadores de etiquetas por filas, a tu gusto",
    summary: "Cuando termina un producto, lo que queda de su fila sale marcado y después una fila entera marcada: el siguiente producto siempre empieza en fila nueva. En Etiquetas → «Separar productos» eliges cómo separa (fila completa, solo completar o una etiqueta), cuántas filas, la marca (franja, doble, cortada, recuadro, equis o llena), el grosor y si lleva «FIN» y «SIGUE» con el nombre.",
    paths: ["/dashboard/etiquetas"],
    demo: [
      { icon: "🏷️", text: "K41 · ▬ · ▬  (completa la fila)" },
      { icon: "▬", text: "▬ · ▬ · ▬  (fila entera)" },
      { icon: "🏷️", text: "WB 999 empieza en fila nueva" },
    ],
  },
  {
    id: 162, date: "2026-11-27", title: "📦 Cajas en los pedidos internos",
    summary: "Quien despacha guarda los productos del pedido en cajas: elige los productos (y cuántas unidades), toca «Guardar en caja» y se arma la Caja 1, la Caja 2… Un producto se puede repartir entre varias cajas; cada caja tiene color, nombre, notas, peso, sello y se cierra cuando está lista. Se imprime la lista por cajas en carta o tirilla y las etiquetas de caja con QR. Las cajas no mueven inventario.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "☑️", text: "Eliges 5 productos" },
      { icon: "📦", text: "Guardar en caja → Caja 1" },
      { icon: "🔒", text: "La cierras con sello" },
      { icon: "🖨️", text: "Imprimes la etiqueta con QR" },
    ],
  },
  {
    id: 163, date: "2026-11-27", title: "🚚 Traslados como pedidos, recibir por caja y escáner",
    summary: "Cada traslado que guardas en Inventario aparece también como pedido interno en camino (saliente para quien envía, entrante para quien recibe), con chat, cajas y recibido; el inventario se mueve una sola vez. Mientras va en camino se pueden armar las cajas; quien recibe marca «Llegó esta caja». Nuevo: empacar escaneando a la caja activa, icono de escáner con cámara en los buscadores (aparte de la foto), F2 para ir al buscador en cualquier pantalla y el filtro «⏰ Atrasados». El enlace del traslado muestra sus cajas.",
    paths: ["/dashboard/pedidos", "/dashboard/inventario", "/dashboard/pos", "/dashboard/products", "/dashboard/lista-productos", "/dashboard/etiquetas"],
    demo: [
      { icon: "🚚", text: "Guardas un traslado en Inventario" },
      { icon: "📝", text: "Sale como Pedido #N en camino" },
      { icon: "🔫", text: "Empacas escaneando a la Caja 1" },
      { icon: "📥", text: "En destino: «Llegó esta caja»" },
    ],
  },
  {
    id: 164, date: "2026-11-27", title: "⚡ La lista de traslados carga más rápido",
    summary: "Inventario → Traslados ya no se queda «Buscando…»: la lista llega en una sola consulta que revisa tus permisos una vez (antes se revisaban traslado por traslado y producto por producto). Ves exactamente los mismos traslados que antes.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🚚", text: "Abres Inventario → Traslados" },
      { icon: "⚡", text: "La lista llega de una vez" },
      { icon: "🔎", text: "Buscar por número, producto o persona, igual que antes" },
    ],
  },
  {
    id: 165, date: "2026-11-27", title: "👥 Conteo en grupo para los ajustes",
    summary: "En Inventario → Ajustes ahora pueden contar entre varios: abre un «Conteo en grupo», comparte el enlace y cada persona anota desde su celular lo que cuenta (buscando o escaneando). Se suma lo de todos y se ve en vivo quién contó cuánto. Puede ser «a ciegas». Contar no mueve inventario: al terminar, quien tiene «Ajustes de inventario» lo pasa al ajuste y lo aplica como siempre. «Contar escaneando» ahora lee QR también en iPhone y tiene linterna.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "👥", text: "Abres un conteo en grupo en Zamora" },
      { icon: "📲", text: "Ana y Luis entran por el enlace" },
      { icon: "🔫", text: "Cada uno escanea lo suyo: se suma" },
      { icon: "✅", text: "Terminar y pasar al ajuste" },
    ],
  },
  {
    id: 166, date: "2026-11-27", title: "🔑 Conteo en grupo con contraseña",
    summary: "Al conteo en grupo se le puede poner una contraseña de 4 a 8 números: cualquiera con el enlace y la contraseña entra a contar, aunque no tenga cuenta en RemHub. Los invitados solo anotan lo que cuentan (no ven lo que dice el sistema ni precios). Solo el anfitrión necesita cuenta para terminarlo y aplicarlo. 10 contraseñas equivocadas bloquean el enlace 15 minutos.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🔑", text: "Pones la contraseña 0482" },
      { icon: "📲", text: "Compartes el enlace por WhatsApp" },
      { icon: "👤", text: "Pedro entra con su nombre y la contraseña" },
      { icon: "✅", text: "Tú terminas y aplicas el ajuste" },
    ],
  },
  {
    id: 167, date: "2026-11-27", title: "🔑 Arreglo: la contraseña del conteo en grupo ya se guarda",
    summary: "Al poner la contraseña del conteo en grupo salía «Escribe de 4 a 8 números» aunque estuviera bien escrita. Ya acepta de 4 a 8 números (también con ceros al inicio, como 0482).",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🔑", text: "Contraseña: 859241" },
      { icon: "✅", text: "Se guarda" },
      { icon: "📲", text: "Compartes el enlace" },
    ],
  },
  {
    id: 168, date: "2026-11-27", title: "🔫 Escanear por «Coincidencia exacta» o «Por código»",
    summary: "En los modos de escaneo (conteo en grupo, invitados, «Contar escaneando» y empacar en cajas) eliges cómo reconocer lo leído: «Coincidencia exacta» acepta el nombre completo, la referencia o el código de barras (sirve para QR que llevan el nombre, como «MAQUINA 5 EN 1 DE DAMA VGR V 759»); «Por código» solo la referencia o el código de barras. Siempre tiene que ser igual completo y, si coincide con dos productos, no cuenta nada. Se recuerda en cada equipo.",
    paths: ["/dashboard/inventario", "/dashboard/pedidos", "/conteo"],
    demo: [
      { icon: "🔫", text: "Lees el QR: MAQUINA 5 EN 1 DE DAMA VGR V 759" },
      { icon: "🎯", text: "Coincidencia exacta → +1 MAQUINA…" },
      { icon: "🔢", text: "Por código → solo MV-759 o el código de barras" },
    ],
  },
  {
    id: 169, date: "2026-11-27", title: "📊 Excel profesionales en todo RemHub",
    summary: "Los Excel que descargas ahora son tablas de Excel de verdad: encabezado con color, filtros, filas alternadas, totales que se recalculan, plata con formato y que se puede sumar, fechas reales, y referencias y códigos de barras que no pierden sus ceros. «Importar y exportar» trae además una portada con la tienda, la fecha, el rango y el índice de hojas, y lo exportado se puede volver a subir igual que antes.",
    paths: ["/dashboard/datos", "/dashboard/inventario", "/dashboard/products", "/dashboard/contador", "/dashboard/gastos"],
    demo: [
      { icon: "📥", text: "Exportas productos" },
      { icon: "📊", text: "Tabla con filtros y totales" },
      { icon: "0️⃣", text: "00001234 sigue siendo 00001234" },
      { icon: "🔁", text: "Lo editas y lo vuelves a subir" },
    ],
  },
  {
    id: 170, date: "2026-11-28", title: "✏️ Cambia precios de muchos productos con Excel, viendo antes y después",
    summary: "Exporta tus productos, cambia en Excel los precios o datos que quieras y vuelve a subir el archivo en «Importar Excel». Antes de aplicar ves, producto por producto, el valor de antes y el nuevo; eliges qué campos se actualizan y si una celda vacía conserva el valor (lo normal) o lo borra. El producto se reconoce por su ID de RemHub, la referencia o el código de barras, nunca por el nombre. Si alguien cambia un producto mientras revisas, ese no se toca y te avisa. Todo queda en la auditoría y en el historial de precios.",
    paths: ["/dashboard/products/importar", "/dashboard/products", "/dashboard/datos"],
    demo: [
      { icon: "📤", text: "Exportas productos" },
      { icon: "✏️", text: "P3: $ 99.000 → $ 95.000" },
      { icon: "👀", text: "Ves antes y después" },
      { icon: "✅", text: "Aplicas solo lo que elegiste" },
    ],
  },
  {
    id: 171, date: "2026-11-28", title: "⚙️ Exporta a Excel a tu manera y guárdalo como plantilla",
    summary: "En «Importar y exportar», el botón ⚙️ de cada tema abre un asistente: filtras (en productos por categoría, estado, existencias o nombre), eliges qué columnas salen, en qué orden y con qué nombre, el color y si lleva portada, y ves las primeras filas antes de descargar. Productos puede salir con fotos, valor del inventario y margen con fórmulas, resumen por categoría con gráfico e indicadores. El diseño se guarda como plantilla tuya o compartida con la tienda.",
    paths: ["/dashboard/datos"],
    demo: [
      { icon: "⚙️", text: "Personalizar productos" },
      { icon: "☑️", text: "Eliges y ordenas columnas" },
      { icon: "🖼️", text: "Con fotos y gráfico" },
      { icon: "📐", text: "Guardas la plantilla" },
    ],
  },
  {
    id: 172, date: "2026-11-28", title: "👀 Antes y después al importar terceros, proveedores y categorías",
    summary: "Al subir un Excel en «Importar y exportar» con «Actualizar los que ya existen», ahora ves campo por campo lo que hay y lo que queda (por ejemplo Celular: 300… → 301…); los que no cambian nada se omiten y solo se guarda lo que cambia. Si alguien cambia uno de esos datos mientras revisas, te avisa antes de guardar. Si dos terceros o proveedores se llaman igual y no hay documento o NIT, RemHub no adivina cuál es: te pide el documento. Las plantillas traen una hoja de instrucciones.",
    paths: ["/dashboard/datos"],
    demo: [
      { icon: "📥", text: "Subes terceros" },
      { icon: "👀", text: "Celular: 300… → 301…" },
      { icon: "⚪", text: "Sin cambios: se omite" },
      { icon: "✅", text: "Guardas solo lo que cambia" },
    ],
  },
  {
    id: 173, date: "2026-11-28", title: "📊 Más descargas en Excel profesional (y CSV más seguros)",
    summary: "Existencias, traslados, ingresos de factura, productos quietos, mercancía del punto, margen por producto, los informes de rentabilidad y la cartera ahora bajan en Excel: tabla con filtros, plata que se puede sumar, totales al pie, fechas reales y alertas de color (mora, faltantes, margen bajo). El informe de ventas sale como un libro con portada, comparación con el periodo anterior y gráficos por fecha, punto y producto. Los CSV que quedan (facturación electrónica, auditoría) ya no dejan que un nombre que empiece con «=» se vuelva una fórmula al abrirlo.",
    paths: ["/dashboard/inventario", "/dashboard/rentabilidad", "/dashboard/clientes", "/dashboard/reports", "/dashboard/fiscal", "/dashboard/auditoria"],
    demo: [
      { icon: "⬇️", text: "Descargas existencias" },
      { icon: "📊", text: "Tabla con totales" },
      { icon: "📈", text: "Informe con gráficos" },
      { icon: "🛡️", text: "Sin fórmulas escondidas" },
    ],
  },
  {
    id: 174, date: "2026-11-28", title: "🕘 Historial de cambios de productos por Excel",
    summary: "En «Importar y exportar» → «🕘 Historial» ves cada vez que alguien actualizó productos con Excel: quién, cuándo, con qué archivo, cuántos cambiaron y qué campos. De cada una bajas en Excel el antes y el después, campo por campo, por si hay que revisar o deshacer algo.",
    paths: ["/dashboard/datos"],
    demo: [
      { icon: "🕘", text: "Historial" },
      { icon: "👤", text: "Quién y cuándo" },
      { icon: "⬇️", text: "Antes y después en Excel" },
    ],
  },
  {
    id: 175, date: "2026-11-29", title: "🏷️ Data Matrix, PDF417 y GS1-128 en las etiquetas",
    summary: "En el diseño de etiquetas, el QR ahora puede ser también Data Matrix (cuadrado y muy pequeño, para piezas y frascos) o PDF417 (rectangular, para etiquetas bajitas). En códigos de barras está GS1-128 con lote, vencimiento o serial: RemHub revisa los identificadores, fechas y dígitos de control antes de imprimir.",
    paths: ["/dashboard/etiquetas"],
    demo: [
      { icon: "🔳", text: "Data Matrix" },
      { icon: "▤", text: "PDF417" },
      { icon: "📦", text: "GS1-128 con lote y vence" },
    ],
  },
  {
    id: 176, date: "2026-11-29", title: "🔢 Códigos automáticos y búsqueda exacta por código",
    summary: "En Productos → «🔢 Códigos» el código de cada producto puede armarse solo: PREFIJO + su N.º interno (ej. RV1359), con prefijo de la tienda, por categoría o propio. Nadie lo edita; otro código va en «Código de barras». Y en los buscadores (POS, Productos, Inventario, Pedidos, Lista general, Etiquetas) la casilla «# Código» busca SOLO el código exacto: 1598 ya no trae 15980.",
    paths: ["/dashboard/products", "/dashboard/pos", "/dashboard/inventario", "/dashboard/lista-productos", "/dashboard/etiquetas", "/dashboard/pedidos"],
    demo: [
      { icon: "🔢", text: "RV + N.º interno" },
      { icon: "#️⃣", text: "Casilla «Código» exacta" },
      { icon: "🏷️", text: "Las etiquetas viejas se siguen encontrando" },
    ],
  },
  {
    id: 177, date: "2026-11-29", title: "#️⃣ La casilla «Código» en todos los buscadores de productos",
    summary: "La búsqueda exacta por código llegó también a: buscar dentro de un traslado, una factura de ingreso o un pedido interno, alistar y empacar en cajas, recibir, la auditoría del conteo, existencias, valorización, mercancía quieta, promociones, garantías, vales, rentabilidad, redes, catálogos, landing, radar y el conteo por enlace. Se enciende una vez y queda igual en todas.",
    paths: ["/dashboard/inventario", "/dashboard/pedidos", "/dashboard/promociones", "/dashboard/garantias", "/dashboard/gastos", "/dashboard/rentabilidad", "/dashboard/social", "/dashboard/products/radar"],
    demo: [
      { icon: "#️⃣", text: "Código exacto" },
      { icon: "📦", text: "Dentro de traslados y pedidos" },
      { icon: "🔁", text: "Igual en todas las pantallas" },
    ],
  },
  {
    id: 178, date: "2026-11-29", title: "📱 QR inteligente: el cliente ve el producto y RemHub lee el código",
    summary: "Nueva plantilla de etiqueta con un QR que sirve para dos cosas. Si el cliente lo escanea con su celular, ve el producto con el precio y las existencias del punto (Zamora, Cisneros…) y su WhatsApp; si está agotado o ya no se vende, ve productos parecidos. Si lo lee el lector de RemHub, queda solo el código para vender, contar o trasladar. En «Escaneos» ves cuántas veces lo escanean, por producto y punto.",
    paths: ["/dashboard/etiquetas"],
    demo: [
      { icon: "📱", text: "El cliente ve el precio de su punto" },
      { icon: "🔫", text: "El lector toma solo el código" },
      { icon: "📊", text: "Cuántas veces lo escanean" },
    ],
  },
  {
    id: 179, date: "2026-11-29", title: "📦 Cajas desde la misma lista de empaque",
    summary: "En un pedido interno, quien despacha toca el botón naranja, elige los productos en la misma lista y toca «Crear caja». La caja queda arriba como un cuadrito (Caja 1, Caja 2…) y se imprime en carta o en adhesivo de guía. El adhesivo es de la medida que uses (10×15, 10×10 o la que escribas), eliges qué lleva y la letra se ajusta sola.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "☑️", text: "Elige en la misma lista" },
      { icon: "📦", text: "«Crear caja» y queda arriba" },
      { icon: "🏷️", text: "Adhesivo de tu medida" },
    ],
  },
  {
    id: 180, date: "2026-11-29", title: "📦 Productos y cajas en un solo lugar",
    summary: "En el pedido interno ya no hay dos pestañas («Lista de empaque» y «Cajas»): en «Productos» están las cajas arriba, como cuadritos de colores, y la lista debajo. Con «Crear caja» eliges en la misma lista los productos y cuántas unidades, y tocando una caja ves su contenido, la editas, la cierras o la imprimes. Todo lo de antes sigue: mover entre cajas, sello, peso, escanear a caja y «Llegó esta caja».",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📋", text: "Una sola vista: Productos" },
      { icon: "📦", text: "Cajas arriba, lista abajo" },
      { icon: "👆", text: "Toca una caja para todo lo demás" },
    ],
  },
  {
    id: 181, date: "2026-11-29", title: "🏷️ El adhesivo de la caja lleva toda la lista",
    summary: "Si el contenido de una caja no cabe en un adhesivo, sigue en el siguiente: ese solo dice «CAJA 1 · 2/2» y el resto de los productos. Nunca se corta la lista, con la medida de adhesivo que uses.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "🏷️", text: "Toda la lista de la caja" },
      { icon: "➡️", text: "Sigue en otro adhesivo" },
      { icon: "📦", text: "«CAJA 1 · 2/2»" },
    ],
  },
  {
    id: 182, date: "2026-11-29", title: "🏷️ Adhesivo de caja más claro",
    summary: "El adhesivo de cada caja tiene un diseño de guía: arriba, en grande, para quién va (con el QR al lado); «CAJA 1» en un cuadro negro y, en pequeño, «hoja 1 de 2» y el pedido. Los productos llevan la cantidad a la derecha. Si la lista sigue, el siguiente adhesivo lleva solo la franja «CAJA 1 · sigue · hoja 2 de 2».",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📍", text: "Para quién va, en grande" },
      { icon: "⬛", text: "«CAJA 1» en un cuadro" },
      { icon: "➡️", text: "«sigue en la hoja 2»" },
    ],
  },
  {
    id: 183, date: "2026-11-30", title: "🏷️ Etiquetas de un pedido interno de una vez",
    summary: "Al final de la lista del pedido interno está «🏷️ Imprimir etiquetas»: abre Etiquetas con todos los productos, sus unidades y los precios del punto que lo recibe (por ejemplo, la mercancía que va a Zamora sale con los precios de Zamora). Lo puede hacer cualquiera que vea el pedido, también quien despacha en la Bodega. En cada caja está «Etiquetas de sus productos».",
    paths: ["/dashboard/pedidos", "/dashboard/etiquetas"],
    demo: [
      { icon: "🏷️", text: "Todas las etiquetas del pedido" },
      { icon: "📍", text: "Con los precios del punto que recibe" },
      { icon: "📦", text: "O solo las de una caja" },
    ],
  },
  {
    id: 184, date: "2026-11-30", title: "🏷️ Etiquetas: tu última lista se guarda sola",
    summary: "En Etiquetas la lista de productos y cantidades se guarda sola en este equipo: si sales, recargas o se cierra la ventana, al volver sigue ahí (con los precios del punto, también si vino de un pedido interno). «Vaciar» o «Empezar de cero» la borran. Además, al elegir un producto en el buscador el cursor salta a su cantidad: escribes cuántas y con Enter vuelves al buscador. Abajo a la derecha está el botón «Imprimir» flotante para no bajar hasta el final.",
    paths: ["/dashboard/etiquetas"],
    demo: [
      { icon: "📝", text: "La última lista vuelve sola" },
      { icon: "🔢", text: "Eliges un producto y escribes la cantidad" },
      { icon: "🖨️", text: "Botón «Imprimir» siempre a la mano" },
    ],
  },
  {
    id: 185, date: "2026-11-30", title: "📟 Pedidos internos: escanear pase y pase",
    summary: "Con la casilla «Código» encendida, en los pedidos internos se escanea como en una caja registradora. En «Nuevo pedido» cada código (lector o cámara) agrega el producto solo, o le suma 1 si ya estaba, y el cursor se queda listo para el siguiente; la cantidad se cambia en la lista. En «Agregar al pedido» y en «📦 Llegó algo más» lo escaneado se junta en una tanda con sus cantidades y se guarda todo con un botón: si uno no se puede, no se guarda ninguno. Un pitido dice si entró.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📟", text: "Pasa el lector: se agrega solo" },
      { icon: "➕", text: "El mismo otra vez: suma 1" },
      { icon: "🔢", text: "La cantidad se cambia cuando quieras" },
    ],
  },
  {
    id: 186, date: "2026-12-01", title: "🧾 Ingresos: el % de venta guardado se ve al volver a abrir",
    summary: "En el ingreso de factura, después de guardar, el «% venta» y el precio de cada producto se vuelven a leer de la base. Antes, al volver a abrir el ingreso sin recargar la página, se veían el % y el precio de antes (por ejemplo 15 % y $22.000) aunque ya hubieran quedado en 22 % y $23.000. Si un % no se guarda, ahora lo dice en vez de decir «Precios actualizados».",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "✍️", text: "Escribe el % de venta" },
      { icon: "💾", text: "Guarda el ingreso" },
      { icon: "🔁", text: "Al abrirlo otra vez, se ve lo que quedó" },
    ],
  },
  {
    id: 187, date: "2026-12-01", title: "✏️ Pedidos internos: cambiar los datos del envío",
    summary: "El dueño y los administradores pueden cambiar de dónde sale, para dónde va, quién lo pidió, la prioridad, para cuándo y la nota de un pedido interno, con «✏️ Cambiar datos» junto a «Pidió». Los lugares se cambian mientras no ha salido. Si cambia de dónde sale, vuelve a «Enviado» para que lo tome el lugar nuevo y, si ya habían chuleado el empaque, primero pregunta. No se puede si ya hay unidades en cajas, firmas o si está en un lote: dice qué falta. Todo queda en el chat y en la auditoría.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "✏️", text: "Toca «Cambiar datos» en el pedido" },
      { icon: "📤", text: "Cambia de dónde sale, para dónde va o quién pidió" },
      { icon: "💬", text: "Queda en el chat y les llega el aviso" },
    ],
  },
  {
    id: 188, date: "2026-12-01", title: "⇅ Cambiar datos del pedido: más claro hacia dónde va la mercancía",
    summary: "En «✏️ Cambiar datos» ahora dice «La mercancía sale de» (quien despacha) y «Llega a» (el punto que pide), con la ruta en colores como en el pedido y un botón «⇅ Invertir». Si quien pidió es de otro punto y no verá el pedido en su lista, lo avisa antes de guardar; si parece que quedó al revés, ofrece invertirlo con un toque.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📤", text: "La mercancía sale de la bodega" },
      { icon: "📥", text: "Llega al punto que la pide" },
      { icon: "⇅", text: "¿Quedó al revés? Invertir" },
    ],
  },
  {
    id: 189, date: "2026-12-01", title: "📥 Productos: ver lo último que llegó",
    summary: "En Productos, en el orden (donde dice «Más nuevos»), elige «📥 Lo último que llegó»: primero salen los productos del ingreso de mercancía más reciente. Cada uno dice cuándo llegó, cuántas unidades y el N.º de ingreso (tócalo para ver el comprobante). Arriba eliges Todo, Hoy, 7 días o 30 días, y los demás filtros siguen funcionando. Con REM en Productos también puedes decir «muéstrame lo último que llegó».",
    paths: ["/dashboard/products"],
    demo: [
      { icon: "📥", text: "Lo último que llegó, primero" },
      { icon: "🧾", text: "Llegó hoy · 40 und. · Ingreso #345" },
      { icon: "📅", text: "Hoy, 7 días o 30 días" },
    ],
  },
  {
    id: 190, date: "2026-12-02", title: "🧾 Ingreso de factura: los productos se ven mucho mejor",
    summary: "La lista de productos del ingreso (y del conteo) se acomoda al espacio que tiene: en pantalla ancha va en una fila con encabezado; en pantallas medianas o con el menú abierto, arriba el producto con su total y abajo bodega, cantidad, costo, IVA y % venta, cada uno con su título; en el celular, en tarjeta con los campos de a dos. Ya no se montan las columnas. Los filtros del historial de ingresos tampoco se cortan.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🧾", text: "Producto y total arriba" },
      { icon: "✏️", text: "Cantidad, costo, IVA y % abajo" },
      { icon: "📱", text: "En el celular, de a dos" },
    ],
  },
  {
    id: 191, date: "2026-12-02", title: "📐 Todo el panel se acomoda mejor al tamaño de tu pantalla",
    summary: "Las tablas ya no se aprietan: si en el espacio que tienen no caben (tableta, ventana angosta, celular), cada fila se vuelve una tarjeta con los datos en las columnas que quepan y los botones en una fila abajo; con espacio de sobra siguen siendo tabla. El historial de ingresos ya no hace filas gigantes. En el celular y la tableta se aprovecha mejor el ancho, el editor de productos no aprieta el formulario entre el menú y la vista previa, y los totales de caja, gastos y estados de cuenta no se salen de su cuadro.",
    paths: ["/dashboard/inventario", "/dashboard/products", "/dashboard/caja", "/dashboard/clientes", "/dashboard/gastos", "/dashboard/rentabilidad"],
    demo: [
      { icon: "🧾", text: "Tablas que no caben → tarjetas" },
      { icon: "🔘", text: "Botones en una fila abajo" },
      { icon: "📱", text: "Más ancho útil en celular y tableta" },
    ],
  },
  {
    id: 192, date: "2026-12-02", title: "🛒 POS: la cantidad y el carrito se abren en tu pantalla",
    summary: "En ventanas de menos de 1.024 px (tableta, computador con la ventana a medias), al tocar un producto la ventanita de la cantidad salía al fondo de la página y la sombra solo tapaba la tarjeta. Ahora se abre abajo en tu pantalla, igual que el carrito, «Cobrar» y «Venta lista». También se arreglan las ventanas de otras pantallas que tenían el mismo problema.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "🔢", text: "La cantidad sale a la vista" },
      { icon: "🛒", text: "Carrito y cobrar en tu pantalla" },
    ],
  },
  {
    id: 193, date: "2026-12-02", title: "📥 Historial de ingresos: los botones debajo de cada ingreso",
    summary: "«✏️ Editar», «📦 Productos», «🧾 Comprobante» y los demás botones ya no van en una columna a la derecha (se apilaban, hacían filas gigantes y Editar se perdía): ahora van en una fila debajo de cada ingreso. La tabla cabe desde ~720 px de ancho; con menos, cada ingreso se ve como tarjeta.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "✏️", text: "Editar siempre a la vista" },
      { icon: "📏", text: "Filas bajitas, sin correr a la derecha" },
    ],
  },
  {
    id: 194, date: "2026-12-07", title: "📦 Cajas de pedidos internos: chulea, toca la cajita y listo",
    summary: "Chulea los productos y toca la cajita naranja: se crea de una vez una caja nueva con ellos y salen de la lista; quedan solo en su caja, sin mezclarse con lo que falta. El aviso trae «Adhesivo» para imprimirlo y «Deshacer» por si fue sin querer. Cada toque es una caja nueva. Ya no hay que chulear dos veces. Dentro de cada caja: «Meter aquí los chuleados», «Elegir productos para esta caja», sacar unidades (vuelven a la lista) y «Borrar caja», que la borra con todo.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "✅", text: "Chulea los productos de la caja" },
      { icon: "📦", text: "Toca la cajita naranja" },
      { icon: "👋", text: "Salen de la lista: están en la caja" },
      { icon: "🏷️", text: "Imprime el adhesivo desde el aviso" },
      { icon: "🗑️", text: "Dentro de la caja: meter más, sacar o borrarla" },
    ],
  },
  {
    id: 195, date: "2026-12-07", title: "🖨️ Pedidos internos: imprimir la lista con los precios de cada punto",
    summary: "Abajo del todo en cada pedido interno está «Imprimir lista». Eliges de qué punto son los precios (el que recibe, el que despacha u otro al que tengas acceso, como Cisneros, Zamora o San Roque), el precio 1 a 5 y, si quieres, un segundo precio. También qué columnas salen (referencia, pidió/recibido, firmas, fotos). Se imprime en carta o tirilla, o se descarga en Excel.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "🖨️", text: "Abajo del todo: «Imprimir lista»" },
      { icon: "📍", text: "Elige el punto: Cisneros, Zamora…" },
      { icon: "💲", text: "Elige el precio (1 a 5)" },
      { icon: "⬇️", text: "Imprime o descarga en Excel" },
    ],
  },
  {
    id: 196, date: "2026-12-07", title: "↩️ Pedidos internos: revertir paso a paso",
    summary: "El dueño o un administrador puede devolver un pedido interno un paso atrás: de Recibido a En camino, de En camino a Preparando y de Preparando a Enviado. Pide el motivo y todo queda en el chat. Al devolver lo recibido se deshace exacto el inventario y la deuda del punto, para volver a recibir bien.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📦", text: "Abre el pedido y baja hasta el final" },
      { icon: "↩️", text: "Toca «Revertir a…»" },
      { icon: "✍️", text: "Escribe el motivo" },
      { icon: "💬", text: "Queda en el chat del pedido" },
    ],
  },
  {
    id: 197, date: "2026-12-07", title: "🖨️ Imprimir lista: un solo botón",
    summary: "En el pedido interno ya hay un solo botón para imprimir, grande y abajo del todo. Al tocarlo eliges si la lista lleva los precios del punto que recibe o los de donde sale; el nombre del punto aparece en la hoja.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "🖨️", text: "Toca «Imprimir lista»" },
      { icon: "📍", text: "Elige: el que recibe o de donde sale" },
      { icon: "📄", text: "Sale con el nombre del punto" },
    ],
  },
  {
    id: 198, date: "2026-12-08", title: "📋 Pega una imagen en el buscador",
    summary: "En los buscadores de productos que tienen el botón 📷 (Productos, POS, Inventario, pedidos, etiquetas…) ya puedes copiar una foto o una captura y pegarla con Ctrl+V directo en la casilla de buscar: se abre la búsqueda por foto con esa imagen.",
    paths: ["/dashboard"],
    demo: [
      { icon: "📋", text: "Copia una foto o captura" },
      { icon: "⌨️", text: "Ctrl+V en el buscador" },
      { icon: "🔎", text: "Aparecen los productos parecidos" },
    ],
  },
  {
    id: 199, date: "2026-12-08", title: "⚡ Pedidos internos: «Llegó» en vivo para todos",
    summary: "Lo que se escribe en «Llegó» al recibir un pedido interno ya se guarda solo y lo ven todos al instante, con quién lo anotó. No se pierde al recargar ni al cambiar de celular. Al volver a la ventana del pedido se actualiza de una vez.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "✍️", text: "Escribe en «Llegó»" },
      { icon: "💾", text: "Se guarda solo" },
      { icon: "👥", text: "Todos lo ven igual, al instante" },
    ],
  },
  {
    id: 200, date: "2026-12-10", title: "🏷️ Descuentos en la factura de compra",
    summary: "En el ingreso de factura ya puedes poner el descuento del proveedor: un % en cada producto y otro a toda la factura (en % o en pesos, antes del IVA). El costo que entra al inventario, a la cuenta por pagar y al precio por % es el que queda con descuento. El comprobante muestra el costo de lista y el descuento, y el XML que trae descuento general lo pone solo.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "🏷️", text: "Marca «Por producto» y escribe el %" },
      { icon: "🧾", text: "O un descuento a toda la factura" },
      { icon: "📦", text: "Entra el costo con descuento" },
    ],
  },
  {
    id: 201, date: "2026-12-18", title: "✏️ Corregir el traslado desde el pedido, y deshacer una anulación",
    summary: "Un traslado en camino se corrige igual desde Traslados o desde su pedido interno («✏️ Corregir productos»), y el pedido queda igual con el cambio en su chat; el dueño y los administradores lo pueden hacer aunque ya esté revisado. «↩️ Revertir a Preparando» ya sirve también para los traslados hechos en Inventario. Y si alguien anula por error un traslado o un pedido, el dueño o un administrador lo deshace con «↩️ Deshacer anulación»: vuelve a como estaba.",
    paths: ["/dashboard/pedidos", "/dashboard/inventario"],
    demo: [
      { icon: "🚚", text: "Abre el pedido en camino" },
      { icon: "✏️", text: "Toca «Corregir productos» y cambia lo que sea" },
      { icon: "🚫", text: "¿Lo anularon por error?" },
      { icon: "↩️", text: "«Deshacer anulación»: vuelve a «En camino»" },
    ],
  },
  {
    id: 202, date: "2026-12-18", title: "🖨️ La lista de cajas ya no deja hojas en blanco",
    summary: "Al imprimir la lista de empaque por cajas (o lo que va sin caja, o el consolidado), una caja larga empieza justo debajo del encabezado y sigue en la hoja siguiente, con los títulos de columna repetidos. Antes la mandaba entera a la otra hoja y la primera salía casi en blanco. Las cajas cortas siguen sin partirse, y el título de una caja nunca queda solo al final de una hoja.",
    paths: ["/dashboard/pedidos"],
    demo: [
      { icon: "📦", text: "Abre el pedido y toca imprimir cajas" },
      { icon: "🖨️", text: "La primera caja sale en la hoja 1" },
      { icon: "📄", text: "Si no cabe, sigue en la hoja 2" },
    ],
  },
  {
    id: 203, date: "2026-12-20", title: "💸 Descuento con tu propio porcentaje, en un producto o en toda la venta",
    summary: "En cada producto del carrito, junto a −5 %, −10 % y −15 %, ahora está la casilla «Otro»: escribe el porcentaje que quieras (también con un decimal, como 12,5) y el precio cambia al momento, redondeado a $100 como los demás. Y en «⚙️ Detalles de la venta», «🏷️ Descuento a toda la venta» pone el mismo porcentaje a todos los productos de esa venta, también a los que agregues después; se ve junto a «Lista de precios», muestra cuánto ahorra el cliente y se quita solo al terminar la venta. Si un precio baja de tu límite sale con 🔒 y pide autorización, igual que siempre.",
    paths: ["/dashboard/pos"],
    demo: [
      { icon: "🛒", text: "En un producto: «Otro» y escribe 12 %" },
      { icon: "⚙️", text: "O en «Detalles de la venta»" },
      { icon: "🏷️", text: "«Descuento a toda la venta»: −10 %" },
      { icon: "💸", text: "Todos los precios bajan al momento" },
    ],
  },
  {
    id: 204, date: "2026-12-30", title: "🖨️ El inventario de un punto en PDF, para verificarlo",
    summary: "En Inventario → Existencias, elige el punto o la bodega y toca «Imprimir / PDF»: sale una hoja con cada producto que tiene unidades ahí (foto, nombre, referencia y cuántas dice RemHub), una casilla «Contado» y un ✓ para revisar que esté completo. No lleva precios ni costos, respeta la búsqueda y la categoría que tengas, y en la ventana de impresión la guardas como PDF o la imprimes.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "📦", text: "Inventario → Existencias" },
      { icon: "📍", text: "Elige el punto" },
      { icon: "🖨️", text: "«Imprimir / PDF» → Guardar como PDF" },
      { icon: "✅", text: "Revisan y marcan ✓ o escriben lo contado" },
    ],
  },
  {
    id: 205, date: "2026-12-30", title: "💲 La hoja del inventario, también con los precios del punto",
    summary: "En Inventario → Existencias, junto a «Imprimir / PDF», el selector «sin precios / precios P1…P5» hace que la hoja salga con el precio de venta del punto en esa lista (el de su regla, como lo cobra su POS, sin promociones), el total de cada producto y el valor de todo lo que hay a ese precio. Los que no tienen precio se marcan. Nunca lleva costos.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "📍", text: "Existencias → elige el punto" },
      { icon: "💲", text: "Al lado de imprimir: «precios P1»" },
      { icon: "🖨️", text: "«Imprimir / PDF»" },
      { icon: "🧾", text: "Sale con precio, total y valor de todo" },
    ],
  },
  {
    id: 206, date: "2026-12-30", title: "🖼️ La hoja del inventario: tú eliges el tamaño de las fotos",
    summary: "En Inventario → Existencias, junto a «Imprimir / PDF», el selector de fotos ahora tiene «sin fotos», «fotos pequeñas», «fotos medianas» y «fotos grandes». Con fotos grandes se reconoce mejor cada producto al contar (caben menos por hoja); con pequeñas o sin fotos sale más compacta. Se queda guardado para la próxima vez.",
    paths: ["/dashboard/inventario"],
    demo: [
      { icon: "📍", text: "Existencias → elige el punto" },
      { icon: "🖼️", text: "Al lado de imprimir: «fotos grandes»" },
      { icon: "🖨️", text: "«Imprimir / PDF»" },
    ],
  },
];

/** La novedad más reciente que trae este código (la versión que corre en la pestaña). */
export const BUILD_RELEASE = RELEASES.reduce((m, r) => Math.max(m, r.id), 0);
