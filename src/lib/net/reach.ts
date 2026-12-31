/**
 * ¿Hay internet y contesta la base? (lo usa status.ts; aparte para poder probarlo).
 *
 * La base responde → hay internet: no se prueba nada más. Si la base falla, o lleva `waitMs` sin contestar, se prueba
 * también RemHub para distinguir «sin internet» de «la base no responde».
 *   ok · hay internet     ms · lo que tardó la base, o null si no contestó
 */
export async function reach(
  probeDb: () => Promise<number | null>,
  probeSite: () => Promise<boolean>,
  waitMs = 3000,
): Promise<{ ok: boolean; ms: number | null }> {
  const db = probeDb();
  let t: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<"slow">((resolve) => { t = setTimeout(() => resolve("slow"), waitMs); });
  const first = await Promise.race([db, slow]);
  clearTimeout(t);
  if (typeof first === "number") return { ok: true, ms: first };
  if (first === null) return { ok: await probeSite(), ms: null };
  // Va lenta: si RemHub tampoco contesta y la base termina fallando, es el internet.
  const [site, ms] = await Promise.all([probeSite(), db]);
  return { ok: site || ms !== null, ms };
}
