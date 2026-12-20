/** Descuentos por porcentaje del POS: en un producto («Otro %») o a toda la venta («Detalles de la venta»). */

/** Precio de lista menos un porcentaje, redondeado a $100 (igual que los descuentos rápidos −5/−10/−15 %). */
export const withDiscount = (list: number, d: number) => Math.round(list * (1 - d / 100) / 100) * 100;

/**
 * Lo que se deja escribir en la casilla del porcentaje: números y una coma, como «7» o «12,5»
 * (dos cifras y un decimal). `n` es el porcentaje si vale (más de 0 y menos de 100); si no, null.
 */
export function cleanPct(raw: string): { t: string; n: number | null } {
  const [a = "", ...b] = raw.replace(/[^\d.,]/g, "").replace(/\./g, ",").split(",");
  const t = b.length ? `${a.slice(0, 2)},${b.join("").slice(0, 1)}` : a.slice(0, 2);
  const n = Number(t.replace(",", "."));
  return { t, n: n > 0 && n < 100 ? n : null };
}
