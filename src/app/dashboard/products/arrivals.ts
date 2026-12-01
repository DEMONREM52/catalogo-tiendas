/**
 * «📥 Lo último que llegó» en Productos: la lista sale de los ingresos de mercancía (compras recibidas), del más
 * reciente al más viejo, y cada producto queda en el puesto de su último ingreso.
 *
 * Solo lee erp_purchases y erp_purchase_items con la sesión de la persona: si no tiene el permiso de ver las compras
 * (o de su punto), la base no le devuelve nada y la pantalla lo dice. No cambia nada en la base.
 */

export type Arrival = {
  /** Cuándo se registró el ingreso (la mercancía entró). */
  at: string;
  /** Unidades de ese producto en ese ingreso (si vino en varias líneas, sumadas). */
  qty: number;
  number: number;
  purchaseId: string;
  invoiceRef: string | null;
  /** Puesto en la lista: 0 = lo último que llegó. */
  rank: number;
};

export type ArrivalCursor = { created_at: string; id: string } | null;

export type PurchaseRow = { id: string; number: number; created_at: string; invoice_ref: string | null };
export type PurchaseItemRow = { purchase_id: string; product_id: string; qty: number };

/**
 * Recorre los ingresos (ya ordenados del más nuevo al más viejo) y saca los productos en ese orden. Un producto que ya
 * salió (en esta tanda o en una anterior, `seen`) no se repite: queda con su ingreso más reciente. No parte un
 * ingreso a la mitad: se detiene después del ingreso con el que ya hay `want` productos nuevos.
 */
export function collectArrivals(
  purchases: PurchaseRow[],
  items: PurchaseItemRow[],
  seen: Set<string>,
  want: number,
): { order: string[]; arrivals: Record<string, Arrival>; used: number } {
  const byPurchase = new Map<string, PurchaseItemRow[]>();
  for (const it of items) {
    const list = byPurchase.get(it.purchase_id);
    if (list) list.push(it);
    else byPurchase.set(it.purchase_id, [it]);
  }
  const order: string[] = [];
  const arrivals: Record<string, Arrival> = {};
  let used = 0;
  for (const pu of purchases) {
    if (order.length >= want) break;
    used++;
    for (const it of byPurchase.get(pu.id) ?? []) {
      const qty = Number(it.qty) || 0;
      const mine = arrivals[it.product_id];
      if (mine) {
        if (mine.purchaseId === pu.id) mine.qty += qty;
        continue;
      }
      if (seen.has(it.product_id)) continue;
      seen.add(it.product_id);
      order.push(it.product_id);
      arrivals[it.product_id] = { at: pu.created_at, qty, number: Number(pu.number), purchaseId: pu.id, invoiceRef: pu.invoice_ref, rank: seen.size - 1 };
    }
  }
  return { order, arrivals, used };
}

/** Desde cuándo, según el rango elegido: 0 = sin límite, 1 = hoy, 7 = los últimos 7 días (hoy incluido)… */
export function arrivedSince(days: number, now = new Date()): string | null {
  if (!days) return null;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - (days - 1));
  return d.toISOString();
}

/** «hoy», «ayer» o la fecha DD/MM/AAAA (hora de este equipo). */
export function arrivedLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return "hoy";
  if (diff === 1) return "ayer";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `el ${dd}/${mm}/${d.getFullYear()}`;
}

const BATCH = 8; // ingresos por consulta
const ITEMS_PAGE = 1000; // PostgREST corta en 1.000 filas
const MAX_ROUNDS = 6;

type Sb = ReturnType<typeof import("@/lib/supabase/client").supabaseBrowser>;

/**
 * Trae la siguiente tanda: ingresos desde `cursor` hacia atrás hasta juntar `want` productos que no estén en `seen`.
 * `any` dice si se vio al menos un ingreso (para distinguir «no hay» de «no hay más»).
 */
export async function fetchArrivals(
  sb: Sb,
  storeId: string,
  opts: { cursor: ArrivalCursor; since: string | null; seen: Set<string>; want: number },
): Promise<{ order: string[]; arrivals: Record<string, Arrival>; cursor: ArrivalCursor; more: boolean; any: boolean }> {
  let cursor = opts.cursor;
  let more = true;
  let any = false;
  const order: string[] = [];
  const arrivals: Record<string, Arrival> = {};
  for (let round = 0; round < MAX_ROUNDS && more && order.length < opts.want; round++) {
    let q = sb.from("erp_purchases").select("id,number,created_at,invoice_ref").eq("store_id", storeId).neq("status", "cancelled");
    if (opts.since) q = q.gte("created_at", opts.since);
    if (cursor) q = q.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
    const { data, error } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(BATCH);
    if (error) throw error;
    const purchases = (data ?? []) as PurchaseRow[];
    if (!purchases.length) { more = false; break; }
    any = true;

    const ids = purchases.map((p) => p.id);
    const items: PurchaseItemRow[] = [];
    for (let from = 0; ; from += ITEMS_PAGE) {
      const res = await sb.from("erp_purchase_items").select("purchase_id,product_id,qty").in("purchase_id", ids).order("id").range(from, from + ITEMS_PAGE - 1);
      if (res.error) throw res.error;
      const rows = (res.data ?? []) as PurchaseItemRow[];
      items.push(...rows);
      if (rows.length < ITEMS_PAGE) break;
    }

    const got = collectArrivals(purchases, items, opts.seen, opts.want - order.length);
    order.push(...got.order);
    Object.assign(arrivals, got.arrivals);
    const last = purchases[got.used - 1];
    cursor = { created_at: last.created_at, id: last.id };
    more = got.used < purchases.length || purchases.length === BATCH;
  }
  return { order, arrivals, cursor, more, any };
}
