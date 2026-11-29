"use client";

import { useMemo } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { isPermissionOrMissing, searchProductsDirect } from "@/lib/products/safe-search";
import { codeSearchOn, exactCodeSearch } from "@/lib/products/code-search";
import { IMAGE_MODEL } from "@/lib/image-search/embed";
import type { FinderHit, FinderSource } from "@/components/product-finder/ProductFinder";

type Row = { id: string; name: string; sku: string | null; barcode?: string | null; product_no?: number | null; image_url: string | null; active: boolean | null; price_1?: number | null; price_3?: number | null; stock?: number | null; score?: number; match?: FinderHit["match"] };

const toHit = (r: Row, priceLevel: 1 | 3): FinderHit => ({
  id: r.id,
  name: r.name,
  image_url: r.image_url,
  code: r.sku ?? (r.product_no ? String(r.product_no) : null),
  sku: r.sku,
  price: Number((priceLevel === 1 ? r.price_1 : r.price_3) ?? 0),
  meta: [r.product_no ? `N.º ${r.product_no}` : null, r.active === false ? "Inactivo" : null].filter(Boolean).join(" · ") || null,
  score: r.score ?? null,
  match: r.match ?? null,
});

/** Buscador del panel: todos los productos de la tienda por nombre, código o foto. */
export function useErpFinderSource(storeId: string | null | undefined, opts: { activeOnly?: boolean; priceLevel?: 1 | 3 } = {}): FinderSource {
  const { activeOnly = false, priceLevel = 3 } = opts;
  return useMemo<FinderSource>(() => ({
    supportsCode: true,
    async searchText(q) {
      if (!storeId) return [];
      const run = async (term: string): Promise<Row[]> => {
        const { data, error } = await supabaseBrowser().rpc("erp_product_finder", { p_store: storeId, p_q: term, p_active_only: activeOnly, p_limit: 30 });
        // Respaldo si el buscador falla por el costo protegido.
        if (isPermissionOrMissing(error)) return (await searchProductsDirect(storeId, term, { limit: 30, activeOnly })) as unknown as Row[];
        if (error) throw error;
        return ((data ?? {}) as { items?: Row[] }).items ?? [];
      };
      // Casilla «Código»: solo el código exacto (1598 no trae 15980).
      const rows = codeSearchOn() ? await exactCodeSearch(storeId, q, run, { activeOnly }) : await run(q);
      return rows.map((r) => toHit(r, priceLevel));
    },
    async searchPhoto(embedding, terms) {
      if (!storeId) return { items: [], indexed: 0 };
      const { data, error } = await supabaseBrowser().rpc("erp_product_image_search", {
        p_store: storeId, p_embedding: embedding, p_model: IMAGE_MODEL, p_limit: 24, p_active_only: activeOnly, p_terms: terms,
      });
      if (error) {
        // Sin permiso para el buscador interno (p. ej. el administrador de la plataforma en otra tienda):
        // se usa la búsqueda por foto pública de la tienda (solo productos visibles).
        const pub = await supabaseBrowser().rpc("store_public_image_search", { p_store: storeId, p_embedding: embedding, p_model: IMAGE_MODEL, p_limit: 24, p_terms: terms });
        if (pub.error) throw error;
        const found = ((pub.data ?? {}) as { indexed?: number; items?: Array<{ id: string; score: number; match?: FinderHit["match"] }> });
        const ids = (found.items ?? []).map((i) => i.id);
        const { data: rows } = ids.length
          ? await supabaseBrowser().from("products").select("id,name,sku,product_no,image_url,active,price_1,price_3").in("id", ids)
          : { data: [] as Row[] };
        const byId = new Map(((rows ?? []) as Row[]).map((r) => [r.id, r]));
        return {
          indexed: Number(found.indexed ?? 0),
          items: (found.items ?? []).flatMap((i) => (byId.get(i.id) ? [toHit({ ...byId.get(i.id)!, score: Number(i.score), match: i.match ?? null }, priceLevel)] : [])),
        };
      }
      const res = (data ?? {}) as { indexed?: number; items?: Row[] };
      return { indexed: Number(res.indexed ?? 0), items: (res.items ?? []).map((r) => toHit(r, priceLevel)) };
    },
  }), [storeId, activeOnly, priceLevel]);
}
