"use client";

import { useEffect } from "react";

/**
 * Tablas que se vuelven tarjetas cuando no caben (clase `rt` en el <table>).
 *
 * 1. Copia el título de cada columna a sus celdas (data-label) para que el CSS lo muestre encima de cada dato.
 * 2. Mide el espacio que de verdad tiene cada tabla (no el ancho de la pantalla): si lo que necesita
 *    (su `min-width`, `data-cards-below` o lo que ocupa su contenido) no cabe, le pone `rt-cards` y se
 *    ve como tarjetas. Así una tabla dentro de una tarjeta angosta, al lado de otra o en una tableta,
 *    no se aprieta ni amontona los botones; y en una pantalla ancha sigue siendo tabla.
 *
 * En el celular (menos de 768 px) el CSS ya la muestra como tarjetas aunque esto no haya corrido.
 * Se monta una vez en el panel y vuelve a revisar cuando cambian las tablas o el espacio.
 */
const PHONE = "(max-width: 767px)";

function label(table: HTMLTableElement) {
  const heads: string[] = [];
  table.querySelectorAll<HTMLTableCellElement>("thead tr:last-child th").forEach((th) => {
    const text = (th.textContent ?? "").trim();
    for (let i = 0; i < Math.max(1, th.colSpan); i++) heads.push(text);
  });
  if (!heads.length) return;
  table.querySelectorAll<HTMLTableRowElement>("tbody tr, tfoot tr").forEach((tr) => {
    let col = 0;
    for (const cell of Array.from(tr.cells)) {
      const h = heads[col] ?? "";
      if (h && cell.getAttribute("data-label") !== h) cell.setAttribute("data-label", h);
      col += Math.max(1, cell.colSpan);
    }
  });
}

/** Ancho que necesita la tabla para verse bien como tabla. Solo se mide mientras se ve como tabla. */
function need(table: HTMLTableElement, avail: number, phone: boolean): number {
  if (!phone && !table.classList.contains("rt-cards")) {
    const min = parseFloat(getComputedStyle(table).minWidth) || 0;
    const asked = Number(table.dataset.cardsBelow) || 0;
    // Sin min-width, lo que ocupa su contenido: si se sale del espacio, eso es lo que necesita.
    const natural = table.offsetWidth > avail + 1 ? table.offsetWidth : 0;
    table.dataset.rtNeed = String(Math.max(min, asked, natural));
  }
  return Number(table.dataset.rtNeed) || 0;
}

function fit(table: HTMLTableElement, phone: boolean) {
  const box = table.parentElement;
  if (!box) return;
  const avail = box.clientWidth;
  if (!avail) return; // oculta (pestaña cerrada, etc.): se revisa cuando aparezca
  const cards = phone || need(table, avail, phone) > avail + 1;
  if (table.classList.contains("rt-cards") !== cards) table.classList.toggle("rt-cards", cards);
}

export function ResponsiveTables() {
  useEffect(() => {
    const mq = window.matchMedia(PHONE);
    const watched = new WeakSet<Element>();
    let raf = 0;
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
      const phone = mq.matches;
      for (const e of entries) {
        e.target.querySelectorAll<HTMLTableElement>(":scope > table.rt").forEach((t) => fit(t, phone));
      }
    });
    const run = () => {
      raf = 0;
      const phone = mq.matches;
      document.querySelectorAll<HTMLTableElement>("table.rt").forEach((table) => {
        label(table);
        const box = table.parentElement;
        if (box && ro && !watched.has(box)) { watched.add(box); ro.observe(box); }
        fit(table, phone);
      });
    };
    const later = () => { if (!raf) raf = requestAnimationFrame(run); };
    run();
    // Filas nuevas, o React cambió las clases de una tabla (le quitaría rt-cards): se vuelve a revisar.
    const mo = new MutationObserver((records) => {
      if (records.some((r) => r.type === "childList" || (r.target as Element).tagName === "TABLE")) later();
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    mq.addEventListener("change", later);
    return () => { mo.disconnect(); ro?.disconnect(); mq.removeEventListener("change", later); cancelAnimationFrame(raf); };
  }, []);
  return null;
}
