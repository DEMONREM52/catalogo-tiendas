# QR inteligente por punto

Pedido del 29/11/2026. Migración `20261357_qr_inteligente.sql`, con su prueba en `tests/sql/qr_inteligente.test.mjs` (35 pruebas). Las pruebas del lector están en `tests/scan/smart-qr.test.ts`.

## Qué hace

Un mismo QR en la etiqueta sirve para el cliente y para RemHub:

```
https://remhub.co/q/LLAVE/CÓDIGO      ej.: https://remhub.co/q/ZM4K7/RV1359
```

- **LLAVE:** tienda + punto, 5 letras o números sin 0, O, 1, I ni L. Se crea sola la primera vez que se imprime con ese punto, y hay una llave para «sin punto» (precio general).
- **CÓDIGO:** el código del producto. Si el producto no tiene código, va su N.º interno.

### El cliente (cualquier app de cámara)

`src/app/q/[key]/[code]/page.tsx` muestra el producto según cómo esté en el punto:

| Cómo está el producto | Qué ve el cliente |
|---|---|
| Disponible | Lo lleva a la ficha del producto con `?catalogo=` del catálogo público del punto: el precio de ese punto (reglas de precio), sus existencias, su carrito y su WhatsApp. |
| Agotado en el punto | El precio del punto, «Agotado en ZAMORA», el botón de WhatsApp con el mensaje listo y productos parecidos con existencias en ese punto (misma categoría, hasta 8). |
| Inactivo o eliminado | Lo dice, y muestra WhatsApp y parecidos. |
| Código desconocido | «No encontramos este producto» y WhatsApp. |

El catálogo de cada punto es el primero activo y público (sin clave de acceso) que tenga asignado ese punto. Si el punto no tiene catálogo, se usa el catálogo clásico de la tienda con el precio general.

### El lector de RemHub

No abre la página: toma solo el código y lo busca exacto.
- **Cámara del sistema** (`ScanButton`, conteos, cajas): `parseScan` lo devuelve como `{ kind: "code", code, qrKey }`.
- **Lector USB, que escribe en la casilla con el cursor:** `SmartQrBridge` está montado en el panel y en el conteo por enlace. Escucha `input` antes que React y deja solo el código, así sirve en cualquier buscador sin tocar cada pantalla.
  - Las áreas de texto no se tocan, ni las casillas marcadas con `data-qr-raw`.
- **Teclado en otro idioma:** si el lector está en inglés y el computador en español, escribe `httpsÑ--remhub.co-q-…`. También se reconoce.
- **QR de otra tienda:** solo se convierten los QR con llaves de la tienda abierta (`erp_qr_store_keys`, guardadas también en el equipo para trabajar sin internet). Uno de otra tienda no se confunde con un producto de aquí.

### Precio por punto

En Etiquetas, «Precios de» elige el punto. La etiqueta imprime el precio de ese punto y el QR lleva la llave de ese punto, así que el cliente ve el mismo precio. Etiquetas avisa en estos casos:
- el punto no tiene reglas de precio (salen con el precio general);
- el punto no tiene catálogo público (el QR mostraría el catálogo general);
- el catálogo del punto muestra otro nivel de precio (P1-P5) que el que se imprime.

### Escaneos

Etiquetas → «Escaneos» muestra cuántas veces se escaneó en los últimos 7, 30 o 90 días, el total por punto y una lista por producto y punto con el último escaneo.
- Solo se guardan conteos por día (`erp_qr_scans`): nada del cliente (ni IP, ni teléfono, ni navegador).
- No cuentan:
  - los robots ni las vistas previas de enlaces (WhatsApp, Facebook…);
  - las precargas;
  - el lector de RemHub, porque no abre la página;
  - los códigos que no existen, así nadie puede llenar la tabla con códigos inventados.
- Límite: 120 escaneos por minuto por IP en cada servidor. Pasado el límite no se consulta la base.

## Seguridad

- `qr_public_resolve` es la única función pública. Responde solo nombre, foto, precio del punto, existencias si está disponible, WhatsApp del punto y parecidos. Nunca devuelve costos ni la clave de los catálogos privados.
- **Llaves:** `erp_qr_key` las crea solo para quien puede buscar productos en la tienda (`product__can_index`) y solo para puntos de esa tienda.
- **Informe:** pide Productos, Ver productos, Inventario o Ver rentabilidad. Un usuario con solo POS no lo ve.
- Las tablas no se leen directo (RLS, sin permisos).

## Pendiente

- Correr la migración en producción.
- Probar con la pistola de la tienda escaneando una etiqueta impresa, y con el celular de un cliente.
