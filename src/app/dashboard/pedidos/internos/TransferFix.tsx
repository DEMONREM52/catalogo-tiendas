"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { TransferEditor } from "../../inventario/TransferEditor";

/**
 * «✏️ Corregir productos» desde el pedido interno en camino (20261366): el mismo editor de Traslados, con lo que
 * de verdad lleva el traslado (no la lista del pedido). El pedido sigue al traslado y el cambio queda en su chat.
 * Se carga aparte (next/dynamic) solo cuando alguien lo abre.
 */
type Loaded = {
  number: number;
  from: string;
  to: string;
  packed: boolean;
  items: Array<{ product_id: string; name: string; sku: string | null; qty: number }>;
};
type Row = {
  number: number; from_warehouse_id: string; to_warehouse_id: string;
  erp_transfer_items: Array<{ product_id: string; qty: number; products: { name: string; sku: string | null } | Array<{ name: string; sku: string | null }> | null }>;
  erp_transfer_signatures?: Array<{ step: string }>;
};

export function TransferFix({ transferId, storeId, fromName, toName, reviewed, onClose, onSaved }: {
  transferId: string; storeId: string; fromName: string; toName: string; reviewed: boolean; onClose: () => void; onSaved: () => void;
}) {
  const [state, setState] = useState<{ id: string; data: Loaded | null; error: string | null } | null>(null);

  useEffect(() => {
    let alive = true;
    const sb = supabaseBrowser();
    const cols = "number,from_warehouse_id,to_warehouse_id,erp_transfer_items(product_id,qty,products(name,sku))";
    void (async () => {
      let res = await sb.from("erp_transfers").select(`${cols},erp_transfer_signatures(step)`).eq("id", transferId).maybeSingle();
      if (res.error) res = await sb.from("erp_transfers").select(cols).eq("id", transferId).maybeSingle();
      if (!alive) return;
      if (res.error || !res.data) return setState({ id: transferId, data: null, error: res.error?.message ?? "No se encontró el traslado." });
      const t = res.data as unknown as Row;
      const one = (p: Row["erp_transfer_items"][number]["products"]) => (Array.isArray(p) ? p[0] : p) ?? null;
      setState({
        id: transferId, error: null,
        data: {
          number: t.number, from: t.from_warehouse_id, to: t.to_warehouse_id,
          packed: (t.erp_transfer_signatures ?? []).some((s) => s.step === "packed"),
          items: t.erp_transfer_items
            .map((i) => ({ product_id: i.product_id, name: one(i.products)?.name ?? "Producto", sku: one(i.products)?.sku ?? null, qty: i.qty }))
            .sort((a, b) => a.name.localeCompare(b.name, "es")),
        },
      });
    })();
    return () => { alive = false; };
  }, [transferId]);

  const cur = state && state.id === transferId ? state : null;
  if (!cur) {
    return <p className="flex items-center gap-2 rounded-2xl border p-4 text-sm" style={{ borderColor: "var(--t-card-border)", color: "var(--t-muted)" }}><Loader2 size={15} className="animate-spin" /> Cargando el traslado…</p>;
  }
  if (!cur.data) {
    return (
      <div className="space-y-2 rounded-2xl border p-4 text-sm" style={{ borderColor: "#ef4444" }}>
        <p className="font-bold text-red-400">No se pudo abrir el traslado</p>
        <p style={{ color: "var(--t-muted)" }}>{cur.error}</p>
        <button type="button" onClick={onClose} className="rounded-xl border px-3 py-2 text-xs font-bold" style={{ borderColor: "var(--t-card-border)" }}>Volver al pedido</button>
      </div>
    );
  }
  const d = cur.data;
  return (
    <TransferEditor transferId={transferId} storeId={storeId} fromId={d.from} fromName={fromName} toId={d.to} toName={toName} number={d.number}
      items={d.items} packedSigned={d.packed} reviewed={reviewed} onClose={onClose} onSaved={onSaved} />
  );
}
