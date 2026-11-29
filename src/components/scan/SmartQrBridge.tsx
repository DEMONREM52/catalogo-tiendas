"use client";

import { useEffect } from "react";
import { parseSmartQr } from "@/lib/scan/smart-qr";
import { loadQrKeys, qrKeyAllowed } from "@/lib/scan/qr-keys";

/**
 * El lector USB «escribe» lo que lee en la casilla que tenga el cursor. Si es un QR inteligente de la
 * tienda (remhub.co/q/LLAVE/CÓDIGO), la casilla queda solo con el CÓDIGO: así sirve igual para vender,
 * anotar, contar, trasladar o buscar, en cualquier pantalla, sin tocar cada buscador.
 *
 * Cómo: escucha «input» antes que React y cambia el valor con el setter nativo; React ve el código como
 * si se hubiera escrito. El lector escribe letra por letra: apenas llega la primera letra del código, la
 * casilla queda con esa letra y las siguientes se siguen sumando (RV1359).
 * No toca áreas de texto ni casillas marcadas con data-qr-raw (para pegar el enlace tal cual).
 */
export function SmartQrBridge({ storeId }: { storeId?: string | null }) {
  useEffect(() => {
    if (storeId) void loadQrKeys(storeId);
  }, [storeId]);

  useEffect(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!setter) return;
    const onInput = (e: Event) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement)) return;
      if (el.type && !["text", "search"].includes(el.type)) return;
      if (el.closest("[data-qr-raw]")) return;
      const v = el.value;
      if (v.length < 15 || !/remhub/i.test(v)) return;
      const m = parseSmartQr(v);
      if (!m || !qrKeyAllowed(m.key)) return;
      setter.call(el, m.code);
    };
    document.addEventListener("input", onInput, true);
    return () => document.removeEventListener("input", onInput, true);
  }, []);

  return null;
}
