"use client";

/**
 * Códigos automáticos de producto (20261355): PREFIJO + N.º interno, por tienda. Si la tienda los
 * tiene activos, el código no se edita (lo arma el sistema) y quien quiera otro usa «Código de barras».
 */
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export type AutoCodes = { enabled: boolean; prefix: string | null };
const OFF: AutoCodes = { enabled: false, prefix: null };
const cache = new Map<string, AutoCodes>();

/** Prefijo válido: solo letras, de 1 a 5 (vacío = sin prefijo). */
export const PREFIX_RE = /^[A-Z]{1,5}$/;
export const cleanPrefix = (v: string) => v.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 5);

export async function loadAutoCodes(storeId: string, fresh = false): Promise<AutoCodes> {
  if (!fresh && cache.has(storeId)) return cache.get(storeId)!;
  const { data, error } = await supabaseBrowser().from("erp_product_code_settings").select("enabled,prefix").eq("store_id", storeId).maybeSingle();
  // Sin la migración (o sin permiso de leerla): como hoy, sin códigos automáticos.
  const v: AutoCodes = error || !data ? OFF : { enabled: Boolean((data as AutoCodes).enabled), prefix: (data as AutoCodes).prefix ?? null };
  cache.set(storeId, v);
  return v;
}

export function forgetAutoCodes(storeId: string) {
  cache.delete(storeId);
}

/** ¿La tienda tiene códigos automáticos? (null mientras carga). */
export function useAutoCodes(storeId: string | null | undefined): AutoCodes | null {
  const [v, setV] = useState<AutoCodes | null>(storeId && cache.has(storeId) ? cache.get(storeId)! : null);
  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    void loadAutoCodes(storeId).then((r) => { if (alive) setV(r); }, () => { if (alive) setV(OFF); });
    return () => { alive = false; };
  }, [storeId]);
  return v;
}

export type CodesPreview = {
  ok: boolean; code?: string; message?: string; enabled?: boolean; prefix?: string | null;
  total?: number; change?: number; same?: number; to_barcode?: number; to_legacy?: number; applied?: boolean; repeated?: boolean;
  samples?: Array<{ name: string; no: number; before: string | null; after: string; kept: "barcode" | "legacy" | null }>;
};

export async function codesSetup(storeId: string, args: { enabled: boolean; prefix: string; categories: Array<{ id: string; prefix: string }>; apply: boolean; key?: string }): Promise<CodesPreview> {
  const { data, error } = await supabaseBrowser().rpc("erp_product_codes_setup", {
    p_store: storeId, p_enabled: args.enabled, p_prefix: args.prefix || null, p_categories: args.categories, p_apply: args.apply, p_key: args.key ?? null,
  });
  if (error) {
    if (/Could not find the function|schema cache/i.test(error.message)) {
      return { ok: false, message: "Falta correr la migración 20261355_codigos_automaticos.sql en Supabase." };
    }
    return { ok: false, message: error.message };
  }
  return (data ?? { ok: false, message: "Sin respuesta." }) as CodesPreview;
}
