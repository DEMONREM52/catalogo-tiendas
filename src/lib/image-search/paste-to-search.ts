/**
 * Pegar una imagen (Ctrl+V) directo en un buscador del panel: abre la búsqueda por foto con esa imagen.
 * Pedido del usuario (08/12/2026): «en todos los buscadores se pueda pegar directamente la imagen».
 *
 * Cada botón 📷 (PhotoSearchButton) se registra aquí. Al pegar una imagen en una casilla de texto, gana el botón
 * más cercano a esa casilla (el que comparte el contenedor más próximo); si no hay ninguno cerca, el pegado
 * sigue normal. Mientras la ventana de búsqueda está abierta, ella misma atiende el pegado.
 */
import { imageFileFrom } from "@/lib/image-drop";

type Entry = { el: HTMLElement; open: (file: File) => void };

const entries = new Set<Entry>();
let finders = 0;
/** Niveles que se sube desde el botón buscando la casilla (fila del buscador y su tarjeta). */
const MAX_DEPTH = 4;

function isSearchBox(el: Element | null): el is HTMLInputElement {
  return el instanceof HTMLInputElement && ["text", "search", ""].includes(el.type) && !el.readOnly && !el.disabled;
}

/** El botón más cercano a la casilla, o null. Exportado para las pruebas. */
export function nearestEntry<T extends { el: HTMLElement }>(list: Iterable<T>, target: Element, maxDepth = MAX_DEPTH): T | null {
  let best: T | null = null;
  let bestDepth = Infinity;
  for (const en of list) {
    if (!en.el.isConnected) continue;
    let a: HTMLElement | null = en.el.parentElement;
    for (let d = 0; a && d < maxDepth && d < bestDepth; d++, a = a.parentElement) {
      if (a.contains(target)) {
        best = en;
        bestDepth = d;
        break;
      }
    }
  }
  return best;
}

function onPaste(e: ClipboardEvent) {
  if (finders > 0 || e.defaultPrevented) return;
  const target = e.target instanceof Element ? e.target : document.activeElement;
  if (!isSearchBox(target)) return;
  const file = imageFileFrom(e.clipboardData);
  if (!file) return;
  const hit = nearestEntry(entries, target);
  if (!hit) return;
  e.preventDefault();
  hit.open(file);
}

/** Registra un botón 📷; devuelve la función para quitarlo (va en el return del efecto). */
export function registerPasteSearch(el: HTMLElement, open: (file: File) => void): () => void {
  const entry: Entry = { el, open };
  if (!entries.size) window.addEventListener("paste", onPaste);
  entries.add(entry);
  return () => {
    entries.delete(entry);
    if (!entries.size) window.removeEventListener("paste", onPaste);
  };
}

/** La ventana de búsqueda está abierta (ella atiende el pegado). Devuelve la función para cerrarla. */
export function finderOpened(): () => void {
  finders++;
  return () => {
    finders = Math.max(0, finders - 1);
  };
}
