/**
 * Fotos para Excel (solo en el navegador): cada foto se baja (la miniatura de 480 px si está encendida), se reduce a
 * ~160 px en JPEG y se pone dentro de la celda. Así un Excel con 500 fotos pesa ~3 MB y no 100 MB.
 * Una foto que no carga (sin internet, dirección rota) queda vacía: nunca detiene la exportación.
 */
import { mapLimit } from "@/lib/net/map-limit";
import { thumbUrl } from "@/lib/images/thumb";
import type { XImageCell } from "./xlsx";

/** Máximo de fotos por archivo (más que eso, el Excel queda pesado para abrir en un celular). */
export const MAX_EXCEL_PHOTOS = 1500;

async function shrink(blob: Blob, side: number): Promise<XImageCell | null> {
  const bmp = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff"; // fondo blanco: el JPEG no tiene transparencia
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    const out = canvas instanceof HTMLCanvasElement
      ? await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.82))
      : await (canvas as OffscreenCanvas).convertToBlob({ type: "image/jpeg", quality: 0.82 });
    if (!out) return null;
    return { image: new Uint8Array(await out.arrayBuffer()), ext: "jpeg", w, h };
  } finally {
    bmp.close();
  }
}

async function one(url: string, side: number, alt: string): Promise<XImageCell | null> {
  for (const src of [thumbUrl(url), url]) {
    if (!src) continue;
    try {
      const res = await fetch(src, { mode: "cors", credentials: "omit" });
      if (!res.ok) continue;
      const img = await shrink(await res.blob(), side);
      if (img) return { ...img, alt };
    } catch {
      // la siguiente opción (la foto grande) o nada
    }
  }
  return null;
}

/** Las fotos de una lista de direcciones (en el mismo orden), de a 6 a la vez. */
export async function excelPhotos(items: Array<{ url: string | null | undefined; alt?: string }>, onProgress?: (done: number, total: number) => void, side = 160): Promise<Array<XImageCell | null>> {
  let done = 0;
  const todo = items.slice(0, MAX_EXCEL_PHOTOS);
  const res = await mapLimit(todo, 6, async (it) => {
    const img = it.url && /^https:\/\//i.test(it.url) ? await one(it.url, side, it.alt ?? "") : null;
    done++;
    if (done % 10 === 0 || done === todo.length) onProgress?.(done, todo.length);
    return img;
  });
  return [...res.map((r) => (r.ok ? r.value : null)), ...items.slice(MAX_EXCEL_PHOTOS).map(() => null)];
}
