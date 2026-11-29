"use client";

import { useEffect, useSyncExternalStore } from "react";
import { bwipNow, loadBwip, needsBwip, subscribeBwip } from "./bwip";
import type { LabelDesign } from "./types";

/**
 * Si alguno de estos diseños lleva Data Matrix, PDF417 o GS1-128, carga el generador (solo esa vez)
 * y devuelve true cuando ya está. Úsalo como dependencia de lo que dibuja la etiqueta.
 */
export function useBwipReady(...designs: Array<LabelDesign | null | undefined>): boolean {
  const ready = useSyncExternalStore(subscribeBwip, () => bwipNow() !== null, () => false);
  const need = designs.some((d) => needsBwip(d));
  useEffect(() => {
    if (need && !ready) void loadBwip().catch(() => undefined);
  }, [need, ready]);
  return ready;
}
