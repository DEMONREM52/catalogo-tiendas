/**
 * Llaves de QR inteligente de ESTA tienda (20261357). El lector solo convierte en código los QR de la
 * tienda: uno de otra tienda de RemHub con el mismo número no se confunde con un producto de aquí.
 * Se guardan en el equipo para que funcione sin internet. Si todavía no se conocen, se acepta (mejor
 * buscar el código que no encontrar nada); la búsqueda es exacta y se hace en esta tienda.
 */
let known: { store: string; keys: Set<string> } | null = null;

const cacheKey = (store: string) => `rh.qrKeys:${store}`;

function save(store: string, keys: Set<string>) {
  known = { store, keys };
  try { localStorage.setItem(cacheKey(store), JSON.stringify([...keys])); } catch { /* sin almacenamiento */ }
}

/** ¿Este QR es de la tienda abierta? */
export function qrKeyAllowed(key: string): boolean {
  return !known || known.keys.size === 0 || known.keys.has(key.toUpperCase());
}

/** Al imprimir con una llave nueva: el lector la reconoce de una vez. */
export function rememberQrKey(store: string, key: string) {
  const keys = new Set(known?.store === store ? known.keys : []);
  keys.add(key.toUpperCase());
  save(store, keys);
}

/** Carga las llaves (primero las del equipo, luego las de la base). Si falla, quedan las del equipo. */
export async function loadQrKeys(store: string): Promise<void> {
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey(store)) ?? "[]") as unknown;
    if (Array.isArray(cached)) known = { store, keys: new Set(cached.map(String)) };
  } catch { /* sin almacenamiento */ }
  if (known?.store !== store) known = null;
  try {
    const { supabaseBrowser } = await import("@/lib/supabase/client");
    const { data, error } = await supabaseBrowser().rpc("erp_qr_store_keys", { p_store: store });
    if (!error && Array.isArray(data)) save(store, new Set((data as unknown[]).map((x) => String(x).toUpperCase())));
  } catch { /* sin conexión o sin la migración: se queda lo del equipo */ }
}
