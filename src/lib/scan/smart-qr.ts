/**
 * QR inteligente de las etiquetas (20261357): https://remhub.co/q/LLAVE/CÓDIGO
 *  · Con la cámara del celular (cualquier app) abre el producto con el precio del punto.
 *  · Con el lector de RemHub se convierte en el CÓDIGO (RV1359) y se busca exacto.
 *
 * Sin dependencias (lo usan el lector, las etiquetas y las pruebas). Probado en tests/scan/smart-qr.test.ts.
 */

/** Llave del punto: 5 letras/números sin los que se confunden (0/O, 1/I/L). */
export const QR_KEY_RE = /^[A-HJ-NP-Z2-9]{5}$/;

/** Enlace del QR inteligente. Sin código (ni referencia ni N.º) no hay enlace. */
export function smartQrUrl(origin: string, key: string, code: string | number | null | undefined): string {
  const c = String(code ?? "").trim();
  if (!c || !QR_KEY_RE.test(key)) return "";
  return `${origin.replace(/\/+$/, "")}/q/${key}/${encodeURIComponent(c)}`;
}

/**
 * Lo que leyó el lector → { key, code } si es un QR inteligente de RemHub.
 *
 * Tolerante al idioma del teclado: un lector configurado en inglés sobre un computador en español escribe
 * «httpsÑ--remhub.co-q-ZM4K7-RV1359» (la «/» sale «-» y los «:» salen «Ñ»). También acepta el enlace sin
 * «https://», en mayúsculas o con un salto de línea al final.
 */
export function parseSmartQr(input: string): { key: string; code: string } | null {
  const text = String(input ?? "").replace(/^[\s\u0000-\u001f]+|[\s\u0000-\u001f]+$/g, "");
  if (text.length < 15 || text.length > 200) return null;
  const m = /^(?:https?[^a-z0-9]{1,4})?(?:[a-z0-9-]+\.)?remhub\.(?:co|store)[/-]q[/-]([a-z0-9]{5})[/-](.+)$/i.exec(text);
  if (!m) return null;
  const key = m[1].toUpperCase();
  if (!QR_KEY_RE.test(key)) return null;
  let code = m[2].replace(/[?#].*$/, "").replace(/\/+$/, "");
  try { code = decodeURIComponent(code); } catch { /* se deja como vino */ }
  code = code.trim();
  return code ? { key, code } : null;
}
