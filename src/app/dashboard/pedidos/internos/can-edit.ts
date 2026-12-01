"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/**
 * ¿Puedo cambiar los datos de los pedidos internos de esta tienda? (20261360: dueño o administrador).
 * Una sola pregunta por tienda mientras la página está abierta; la ventana «Cambiar datos» se carga aparte.
 */
const canCache = new Map<string, Promise<boolean>>();

export function useCanEditRequests(storeId: string | null | undefined) {
  const [can, setCan] = useState<{ store: string; can: boolean } | null>(null);
  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    let p = canCache.get(storeId);
    if (!p) {
      p = Promise.resolve(supabaseBrowser().rpc("erp_sr_can_edit", { p_store: storeId })).then(({ data, error }) => {
        if (error) canCache.delete(storeId); // sin la migración o sin conexión: se vuelve a preguntar después
        return !error && data === true;
      });
      canCache.set(storeId, p);
    }
    void p.then((v) => { if (alive) setCan({ store: storeId, can: v }); });
    return () => { alive = false; };
  }, [storeId]);
  return Boolean(storeId && can?.store === storeId && can.can);
}
