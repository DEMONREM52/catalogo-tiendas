"use client";

import { Hash } from "lucide-react";
import { useCodeSearch } from "@/lib/products/code-match";

/**
 * Casilla «Código» de los buscadores de productos: busca SOLO el código exacto (1598 no trae 15980).
 * Es la misma en todos los buscadores de este equipo.
 */
export function CodeToggle({ className = "", compact = false, onChange }: { className?: string; compact?: boolean; onChange?: (on: boolean) => void }) {
  const [on, setOn] = useCodeSearch();
  return (
    <label
      className={`inline-flex shrink-0 cursor-pointer select-none items-center gap-1 rounded-xl border px-2 text-xs font-bold ${compact ? "h-8" : "h-10"} ${className}`}
      style={{
        borderColor: on ? "var(--t-accent)" : "var(--t-card-border)",
        background: on ? "color-mix(in oklab, var(--t-accent) 14%, transparent)" : "transparent",
        color: on ? "var(--t-accent)" : "var(--t-muted)",
      }}
      title="Código exacto: busca solo el código, el N.º interno, el código de barras o un código anterior idéntico a lo que escribes o escaneas. 1598 no trae 15980."
    >
      <input
        type="checkbox"
        className="h-3.5 w-3.5 accent-current"
        style={{ minHeight: 0, padding: 0 }}
        checked={on}
        onChange={(e) => { setOn(e.target.checked); onChange?.(e.target.checked); }}
        aria-label="Buscar solo el código exacto"
      />
      <Hash size={13} aria-hidden />
      Código
    </label>
  );
}
