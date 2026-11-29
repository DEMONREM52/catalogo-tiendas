"use client";

import { Check, Hash } from "lucide-react";
import { useCodeSearch } from "@/lib/products/code-match";

/**
 * Casilla «Código» de los buscadores de productos: busca SOLO el código exacto (1598 no trae 15980).
 * Es la misma en todos los buscadores de este equipo. Es un botón (no un <label>), así que se puede
 * poner también dentro de la etiqueta de un buscador.
 */
export function CodeToggle({ className = "", compact = false, onChange }: { className?: string; compact?: boolean; onChange?: (on: boolean) => void }) {
  const [on, setOn] = useCodeSearch();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Buscar solo el código exacto"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => { setOn(!on); onChange?.(!on); }}
      className={`inline-flex shrink-0 select-none items-center gap-1 rounded-xl border px-2 text-xs font-bold ${compact ? "h-8" : "h-10"} ${className}`}
      style={{
        borderColor: on ? "var(--t-accent)" : "var(--t-card-border)",
        background: on ? "color-mix(in oklab, var(--t-accent) 14%, transparent)" : "transparent",
        color: on ? "var(--t-accent)" : "var(--t-muted)",
      }}
      title="Código exacto: busca solo el código, el N.º interno, el código de barras o un código anterior idéntico a lo que escribes o escaneas. 1598 no trae 15980."
    >
      <span className="grid h-3.5 w-3.5 place-items-center rounded-[4px] border" style={{ borderColor: "currentColor", background: on ? "currentColor" : "transparent" }} aria-hidden>
        {on ? <Check size={10} strokeWidth={3.5} color="var(--t-bg-base)" /> : null}
      </span>
      <Hash size={13} aria-hidden />
      {/* En el celular solo ☑ #: la palabra le quitaba el espacio a la barra de búsqueda. */}
      <span className="hidden sm:inline">Código</span>
    </button>
  );
}
