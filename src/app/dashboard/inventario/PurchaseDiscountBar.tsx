"use client";

import { useState } from "react";
import { MoneyInput } from "../MoneyInput";
import { PctInput } from "./PctInput";
import { inputClass, inputStyle, money } from "./shared";
import type { Line } from "./LineEditor";
import { generalDiscountProblem, hasLineDiscounts, purchaseTotals, type GeneralDiscount } from "./purchase-discount";

/**
 * Descuentos del ingreso de factura: la casilla «Desc. %» en cada producto y un descuento a toda la factura
 * (en % o en pesos, antes del IVA). El costo que entra al inventario es el que queda después de los dos.
 */
export function PurchaseDiscountBar({ lines, discount, showLines, onDiscount, onShowLines }: {
  lines: Line[];
  discount: GeneralDiscount | null;
  showLines: boolean;
  onDiscount: (d: GeneralDiscount | null) => void;
  /** Encender o apagar «Desc. %» por producto. Apagar borra los % escritos. */
  onShowLines: (on: boolean) => void;
}) {
  const kind = discount?.kind ?? "pct";
  // Lo que se escribe en el % (con coma) se guarda aparte para no saltar mientras se escribe «2,5».
  const [pctDraft, setPctDraft] = useState<string | null>(null);
  const t = purchaseTotals(lines, discount);
  const problem = generalDiscountProblem(lines, discount);
  const lineOn = showLines || hasLineDiscounts(lines);
  const pctShown = pctDraft ?? (discount?.kind === "pct" && discount.value ? String(discount.value).replace(".", ",") : "");

  function setKind(next: "pct" | "amount") {
    if (next === kind) return;
    setPctDraft(null);
    // Al cambiar de % a pesos (o al revés) se conserva el mismo descuento en plata.
    if (!discount?.value) return onDiscount({ kind: next, value: 0 });
    const base = t.gross - t.lineDisc;
    if (next === "amount") return onDiscount({ kind: "amount", value: Math.round(t.generalDisc) });
    return onDiscount({ kind: "pct", value: base > 0 ? Math.min(99.99, Math.round((discount.value / base) * 10000) / 100) : 0 });
  }

  const seg = (on: boolean) => ({
    background: on ? "var(--t-accent)" : "transparent",
    color: on ? "#fff" : "var(--t-text)",
  });

  return (
    <div className="mt-3 rounded-2xl border p-3 text-sm" style={{ borderColor: t.discount >= 0.5 ? "color-mix(in oklab, #10b981 45%, var(--t-card-border))" : "var(--t-card-border)", background: t.discount >= 0.5 ? "color-mix(in oklab, #10b981 6%, transparent)" : "transparent" }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-bold">🏷️ Descuentos</span>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold" style={{ borderColor: lineOn ? "color-mix(in oklab, var(--t-accent) 55%, var(--t-card-border))" : "var(--t-card-border)" }}
          title="Muestra la casilla «Desc. %» en cada producto">
          <input type="checkbox" checked={lineOn} onChange={(e) => onShowLines(e.target.checked)} />
          Por producto
        </label>
        <span className="text-xs font-bold" style={{ color: "var(--t-muted)" }}>A toda la factura:</span>
        <span className="inline-flex overflow-hidden rounded-xl border text-xs font-bold" style={{ borderColor: "var(--t-card-border)" }} role="group" aria-label="Descuento en % o en pesos">
          <button type="button" className="px-3 py-1.5" style={seg(kind === "pct")} onClick={() => setKind("pct")}>%</button>
          <button type="button" className="px-3 py-1.5" style={seg(kind === "amount")} onClick={() => setKind("amount")}>$</button>
        </span>
        {kind === "pct" ? (
          <PctInput
            size="sm"
            className="w-24"
            value={pctShown}
            placeholder="0"
            ariaLabel="% de descuento a toda la factura"
            highlight={Boolean(discount?.value)}
            onChange={(raw) => {
              setPctDraft(raw);
              const v = Number(raw.replace(",", "."));
              onDiscount({ kind: "pct", value: raw.trim() === "" || !Number.isFinite(v) ? 0 : Math.min(100, Math.max(0, Math.round(v * 100) / 100)) });
            }}
            onBlur={() => setPctDraft(null)}
          />
        ) : (
          <MoneyInput
            className={`${inputClass} h-9 w-36 text-right`}
            style={{ ...inputStyle, minHeight: 0 }}
            ariaLabel="Descuento en pesos a toda la factura"
            allowEmpty
            placeholder="$ 0"
            value={discount?.kind === "amount" && discount.value ? discount.value : null}
            // Borrar el valor no cambia a %: queda en pesos con 0 (sin descuento).
            onValueChange={(v) => onDiscount({ kind: "amount", value: v ?? 0 })}
          />
        )}
        {discount?.value ? (
          <button type="button" className="text-xs font-bold" style={{ color: "#ef4444" }} onClick={() => { setPctDraft(null); onDiscount(null); }}>Quitar</button>
        ) : null}
        {t.discount >= 0.5 && !problem ? (
          <span className="ml-auto text-xs tabular-nums" style={{ color: "var(--t-muted)" }}>
            {t.lineDisc >= 0.5 ? <>Por producto −{money(t.lineDisc)} · </> : null}
            {t.generalDisc >= 0.5 ? <>A la factura −{money(t.generalDisc)} · </> : null}
            <b style={{ color: "#10b981" }}>Ahorro −{money(t.discount)}</b>
          </span>
        ) : null}
      </div>
      {problem ? <p className="mt-2 text-xs font-bold" style={{ color: "#ef4444" }}>⚠️ {problem}</p> : (
        <p className="mt-1.5 text-[11px]" style={{ color: "var(--t-muted)" }}>
          Los descuentos van antes del IVA. El costo que entra al inventario, al costo promedio, a la cuenta por pagar y al precio por % es el que queda con descuento.
        </p>
      )}
    </div>
  );
}
