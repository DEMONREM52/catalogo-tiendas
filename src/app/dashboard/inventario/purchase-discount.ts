/**
 * Descuentos del ingreso de factura (20261365).
 *
 *   · Por producto: un % sobre el costo de esa línea.
 *   · A toda la factura: un % o un valor en pesos, después de los descuentos por producto y antes del IVA
 *     (así lo trae la factura del proveedor: baja la base del IVA). El valor en pesos se reparte entre los
 *     productos según lo que vale cada línea.
 *
 * El costo que entra al inventario, al costo promedio, a la cuenta por pagar y a los precios por % es el que
 * queda después de los dos descuentos (el costo real). El costo de lista y los % solo se guardan para mostrarlos.
 */

export type GeneralDiscount = { kind: "pct" | "amount"; value: number };

type DiscLine = { qty: number; unit_cost: number; tax_rate: number; disc?: number | null };

const round2 = (n: number) => Math.round(n * 100) / 100;
export const clampPct = (n: unknown) => Math.min(100, Math.max(0, Number(n) || 0));

/** Costo unitario después del descuento del producto (sin el general). */
export const afterLineDisc = (l: Pick<DiscLine, "unit_cost" | "disc">) => Math.max(0, Number(l.unit_cost) || 0) * (1 - clampPct(l.disc) / 100);

/** Lo que vale la factura después de los descuentos por producto (base del descuento general). */
export const baseAfterLines = (lines: DiscLine[]) => lines.reduce((s, l) => s + (l.qty > 0 ? l.qty * afterLineDisc(l) : 0), 0);

/** Factor del descuento general: 1 = sin descuento. Nunca menor que 0. */
export function generalFactor(lines: DiscLine[], general?: GeneralDiscount | null) {
  const value = Number(general?.value) || 0;
  if (!general || !(value > 0)) return 1;
  if (general.kind === "pct") return 1 - clampPct(value) / 100;
  const base = baseAfterLines(lines);
  return base > 0 ? Math.max(0, 1 - value / base) : 1;
}

/** Costo unitario real (inventario y cuenta por pagar), con 2 decimales como lo guarda la base. */
export const netUnitCost = (l: Pick<DiscLine, "unit_cost" | "disc">, factor: number) => round2(afterLineDisc(l) * factor);

export const hasLineDiscounts = (lines: Array<Pick<DiscLine, "disc">>) => lines.some((l) => clampPct(l.disc) > 0);
export const hasGeneralDiscount = (general?: GeneralDiscount | null) => Boolean(general && Number(general.value) > 0);

/**
 * Totales de la factura con descuentos. Subtotal − descuentos + IVA = total, igual que los suma la base
 * (con el costo real de cada línea).
 */
export function purchaseTotals(lines: DiscLine[], general?: GeneralDiscount | null) {
  const factor = generalFactor(lines, general);
  let gross = 0;
  let afterLine = 0;
  let sub = 0;
  let tax = 0;
  for (const l of lines) {
    if (!(l.qty > 0)) continue;
    gross += l.qty * (Number(l.unit_cost) || 0);
    afterLine += l.qty * afterLineDisc(l);
    const net = l.qty * netUnitCost(l, factor);
    sub += net;
    tax += (net * (Number(l.tax_rate) || 0)) / 100;
  }
  return {
    factor,
    /** Antes de descuentos. */
    gross,
    lineDisc: gross - afterLine,
    generalDisc: afterLine - sub,
    discount: gross - sub,
    /** Después de descuentos, antes de IVA (lo que la base guarda como subtotal). */
    sub,
    tax,
    total: sub + tax,
  };
}

/**
 * Si el descuento general no se puede usar: deja la factura en 0 o es más grande que lo que vale.
 * Devuelve el motivo (para mostrarlo) o null si está bien.
 */
export function generalDiscountProblem(lines: DiscLine[], general?: GeneralDiscount | null) {
  if (!hasGeneralDiscount(general)) return null;
  const value = Number(general!.value);
  if (general!.kind === "pct") return value >= 100 ? "El descuento a toda la factura no puede ser del 100 % o más." : null;
  const base = baseAfterLines(lines);
  return value >= base ? "El descuento a toda la factura es igual o mayor que lo que vale la factura." : null;
}

/** Texto corto del descuento general: «10 %» o «$ 50.000». */
export const generalLabel = (g: GeneralDiscount) =>
  g.kind === "pct" ? `${String(g.value).replace(".", ",")} %` : `$ ${Math.round(g.value).toLocaleString("es-CO")}`;
