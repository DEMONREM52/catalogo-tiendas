"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m as motion } from "framer-motion";
import { AlertTriangle, Loader2, Lock, Pencil, X } from "lucide-react";
import Swal from "@/lib/swal";
import { supabaseBrowser } from "@/lib/supabase/client";
import { DateField } from "@/components/forms/Fields";
import { SR_STATUS, type SrStatus } from "./types";

/**
 * «Cambiar datos» de un pedido interno (20261360): de dónde sale, para dónde va, quién lo pidió, prioridad,
 * para cuándo y nota. Solo el dueño y los administradores. Las reglas las revisa la base (erp_sr_edit);
 * aquí se muestran antes de guardar: qué no se puede y qué pasa al guardar.
 */
type Point = { id: string; name: string; kind: string; active: boolean };
type PersonOpt = { user_id: string; name: string; point: string | null; role: string | null };
type Options = {
  ok: boolean; can: boolean; closed?: boolean; status?: SrStatus;
  current?: { source_id: string; dest_id: string; requested_by: string | null; requested_by_name: string | null; handled_by_name: string | null;
    priority: "normal" | "urgent"; needed_by: string | null; note: string | null };
  points_locked?: string | null; source_blockers?: string[]; pack_checks?: number; empty_boxes?: number;
  points?: Point[]; people?: PersonOpt[];
};

const swal = { background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6" };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function editError(error: unknown) {
  const msg = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : String(error);
  if (/Could not find the function|schema cache|does not exist/i.test(msg)) return "Falta correr en Supabase la migración 20261360_pedido_cambiar_datos.sql.";
  return msg;
}

export function EditRequestSheet({ requestId, number, open, onClose, onSaved }: {
  requestId: string | null; number: number | null; open: boolean; onClose: () => void; onSaved: () => void;
}) {
  const [opt, setOpt] = useState<Options | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [source, setSource] = useState("");
  const [dest, setDest] = useState("");
  const [by, setBy] = useState(""); // "" = no cambia
  const [priority, setPriority] = useState<"normal" | "urgent">("normal");
  const [needed, setNeeded] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !requestId) return;
    let alive = true;
    void supabaseBrowser().rpc("erp_sr_edit_options", { p_request: requestId }).then(({ data, error }) => {
      if (!alive) return;
      if (error) return void setFailed(editError(error));
      const o = data as Options;
      setOpt(o);
      setFailed(null);
      const c = o.current;
      if (c) {
        setSource(c.source_id); setDest(c.dest_id); setBy(c.requested_by ?? "");
        setPriority(c.priority === "urgent" ? "urgent" : "normal"); setNeeded(c.needed_by ?? ""); setNote(c.note ?? "");
      }
    });
    return () => { alive = false; setOpt(null); setFailed(null); };
  }, [open, requestId]);

  const cur = opt?.current ?? null;
  const points = opt?.points ?? [];
  const people = opt?.people ?? [];
  const nameOf = (id: string) => points.find((p) => p.id === id)?.name ?? "—";
  const locked = opt?.points_locked ?? null;
  const srcChanged = Boolean(cur && source && source !== cur.source_id);
  const dstChanged = Boolean(cur && dest && dest !== cur.dest_id);
  const byChanged = Boolean(cur && by && by !== (cur.requested_by ?? ""));
  const blockers = srcChanged ? opt?.source_blockers ?? [] : [];
  const dirty = Boolean(cur) && (srcChanged || dstChanged || byChanged || priority !== cur?.priority
    || (needed || null) !== (cur?.needed_by ?? null) || note.trim() !== (cur?.note ?? "").trim());
  const samePlace = Boolean(source && source === dest);
  const tooLong = note.trim().length > 500;
  // Quien pidió ve el pedido si es del punto al que LLEGA (o si ve todos los puntos). Si es del punto de donde sale,
  // casi seguro quedó al revés (01/12/2026: el #82 quedó «sale de SEDE MANHATTAN, llega a Bodega» y María no lo veía).
  const reqPerson = people.find((p) => p.user_id === (by || cur?.requested_by || ""));
  const reqPoint = reqPerson && reqPerson.role !== "owner" && reqPerson.role !== "store_admin" ? reqPerson.point : null;
  const reqMismatch = Boolean(reqPoint && dest && reqPoint !== nameOf(dest));
  const looksInverted = Boolean(reqMismatch && reqPoint === nameOf(source));
  const swap = () => { setSource(dest); setDest(source); };

  const effects: string[] = [];
  if (cur && srcChanged) {
    if (opt?.status === "preparing" || cur.handled_by_name) effects.push(`Vuelve a «Enviado» para que lo tome ${nameOf(source)}.`);
    if (opt?.pack_checks) effects.push(`Se borra el chuleo de empaque de ${plural(opt.pack_checks, "producto", "productos")} (se empacó en ${nameOf(cur.source_id)}).`);
    if (opt?.empty_boxes) effects.push(`Se quitan ${plural(opt.empty_boxes, "caja vacía", "cajas vacías")}.`);
    effects.push("Los productos y las cantidades a enviar quedan como están.");
  }
  if (srcChanged || dstChanged) effects.push("Si ya imprimiste etiquetas de precios o adhesivos de cajas, vuelve a imprimirlos.");
  if (dirty) effects.push("Queda en el chat del pedido (les llega el aviso) y en la auditoría.");

  async function save(reset = false): Promise<void> {
    if (!requestId || !cur || busy || !dirty || samePlace || blockers.length || tooLong) return;
    setBusy(true);
    const { data, error } = await supabaseBrowser().rpc("erp_sr_edit", {
      p_request: requestId, p_source: source, p_dest: dest, p_requested_by: byChanged ? by : null,
      p_priority: priority, p_needed_by: needed || null, p_note: note.trim() || null, p_reset_pack: reset,
    });
    setBusy(false);
    if (error) return void Swal.fire({ ...swal, icon: "error", title: "No se cambió", text: editError(error) });
    const res = data as { ok: boolean; code?: string; message?: string; changed?: number };
    if (!res.ok && res.code === "CONFIRM_PACK") {
      const c = await Swal.fire({ ...swal, icon: "warning", title: "¿Borrar el chuleo de empaque?", text: res.message, showCancelButton: true,
        confirmButtonText: "Sí, cambiar de dónde sale", cancelButtonText: "No" });
      if (c.isConfirmed) return save(true);
      return;
    }
    onSaved();
    onClose();
    void Swal.fire({ ...swal, icon: "success", title: res.changed ? "Pedido actualizado" : "No había nada que cambiar", timer: 1400, showConfirmButton: false });
  }

  if (typeof document === "undefined") return null;
  const field = "mt-1 w-full rounded-xl border px-3 py-2 text-sm font-semibold outline-none disabled:opacity-60";
  const fieldStyle = { borderColor: "var(--t-card-border)", background: "var(--t-card-bg)", color: "var(--t-text)" };
  const label = "text-[11px] font-black uppercase tracking-wide";
  const st = opt?.status ? SR_STATUS[opt.status] : null;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div key="sr-edit" className="fixed inset-0 z-350 grid place-items-end bg-black/55 p-3 backdrop-blur-[2px] sm:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => { if (!busy) onClose(); }}>
          <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} onClick={(e) => e.stopPropagation()}
            role="dialog" aria-modal="true" aria-label="Cambiar datos del pedido"
            className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl border shadow-2xl" style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)", color: "var(--t-text)" }}>
            <div className="flex items-center gap-3 border-b px-4 py-3" style={{ borderColor: "var(--t-card-border)" }}>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white" style={{ background: "var(--t-accent)" }}><Pencil size={17} /></span>
              <div className="min-w-0 flex-1">
                <p className="font-black">Cambiar datos del pedido{number ? ` #${number}` : ""}</p>
                <p className="truncate text-xs" style={{ color: "var(--t-muted)" }}>{st ? `${st.icon} ${st.short} · ` : ""}Solo el dueño y los administradores</p>
              </div>
              <button type="button" onClick={onClose} disabled={busy} className="grid h-9 w-9 place-items-center rounded-full border" style={{ borderColor: "var(--t-card-border)" }} aria-label="Cerrar"><X size={16} /></button>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
              {failed ? (
                <p className="rounded-xl px-3 py-2 text-sm font-semibold" style={{ background: "color-mix(in oklab, #ef4444 14%, transparent)", color: "#ef4444" }}>{failed}</p>
              ) : !opt ? (
                <div className="grid place-items-center py-10" style={{ color: "var(--t-muted)" }}><Loader2 className="animate-spin" size={22} /></div>
              ) : !opt.can || !cur ? (
                <p className="rounded-xl px-3 py-2 text-sm font-semibold" style={{ background: "var(--t-card-bg)" }}>
                  {opt.closed ? "El pedido está cerrado: ya no se cambia." : "Solo el dueño o un administrador pueden cambiar los datos del pedido."}
                </p>
              ) : (
                <>
                  {locked ? (
                    <p className="flex gap-2 rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "color-mix(in oklab, #0ea5e9 12%, transparent)" }}>
                      <Lock size={14} className="mt-0.5 shrink-0" /> <span>{locked}</span>
                    </p>
                  ) : null}
                  {/* La ruta de la mercancía, con los mismos colores del encabezado del pedido. */}
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-black" style={{ borderColor: "var(--t-card-border)", background: "var(--t-card-bg)" }}>
                    <span className="rounded-md px-1.5 py-0.5" style={{ background: "color-mix(in oklab, #f59e0b 14%, transparent)", color: "#fbbf24" }}>📤 {nameOf(source)}</span>
                    <span style={{ color: "var(--t-muted)" }}>→</span>
                    <span className="rounded-md px-1.5 py-0.5" style={{ background: "color-mix(in oklab, #22c55e 14%, transparent)", color: "#4ade80" }}>📥 {nameOf(dest)}</span>
                    <span className="w-full text-[11px] font-semibold" style={{ color: "var(--t-muted)" }}>La mercancía sale de la izquierda y llega al punto que la pide.</span>
                  </div>
                  <label className="block">
                    <span className={label} style={{ color: "#fbbf24" }}>📤 La mercancía sale de</span> <span className="text-[11px]" style={{ color: "var(--t-muted)" }}>(quien despacha)</span>
                    <select className={field} style={fieldStyle} value={source} disabled={Boolean(locked) || busy} onChange={(e) => setSource(e.target.value)}>
                      {points.map((p) => <option key={p.id} value={p.id} disabled={!p.active && p.id !== cur.source_id}>{p.kind === "point" ? "📍" : "🏬"} {p.name}{p.active ? "" : " (inactivo)"}</option>)}
                    </select>
                  </label>
                  {blockers.length ? (
                    <div className="space-y-1 rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "color-mix(in oklab, #ef4444 12%, transparent)", color: "#ef4444" }}>
                      <p className="flex items-center gap-1.5 font-black"><AlertTriangle size={14} /> No se puede cambiar de dónde sale:</p>
                      {blockers.map((b) => <p key={b}>• {b}</p>)}
                    </div>
                  ) : null}
                  {!locked ? (
                    <button type="button" onClick={swap} disabled={busy} className="mx-auto flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold" style={{ borderColor: "var(--t-card-border)" }}
                      title="Cambiar de lado: lo que sale pasa a llegar y al revés">⇅ Invertir</button>
                  ) : null}
                  <label className="block">
                    <span className={label} style={{ color: "#4ade80" }}>📥 Llega a</span> <span className="text-[11px]" style={{ color: "var(--t-muted)" }}>(el punto que pide)</span>
                    <select className={field} style={fieldStyle} value={dest} disabled={Boolean(locked) || busy} onChange={(e) => setDest(e.target.value)}>
                      {points.map((p) => <option key={p.id} value={p.id} disabled={!p.active && p.id !== cur.dest_id}>{p.kind === "point" ? "📍" : "🏬"} {p.name}{p.active ? "" : " (inactivo)"}</option>)}
                    </select>
                  </label>
                  {samePlace ? <p className="text-xs font-semibold" style={{ color: "#ef4444" }}>Sale y llega al mismo lugar: elige lugares distintos.</p> : null}
                  <label className="block">
                    <span className={label} style={{ color: "var(--t-muted)" }}>🙋 Pidió</span>
                    <select className={field} style={fieldStyle} value={by} disabled={busy} onChange={(e) => setBy(e.target.value)}>
                      {!cur.requested_by || !people.some((p) => p.user_id === cur.requested_by) ? <option value="">{cur.requested_by_name ?? "—"} (como está)</option> : null}
                      {people.map((p) => (
                        <option key={p.user_id} value={p.user_id}>
                          {p.name}{p.role === "owner" ? " · Dueño" : p.role === "store_admin" ? " · Administrador" : ""}{p.point ? ` · ${p.point}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  {reqMismatch && reqPerson ? (
                    <div className="space-y-1.5 rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "color-mix(in oklab, #f59e0b 16%, transparent)" }}>
                      <p className="flex gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0" style={{ color: "#f59e0b" }} />
                        <span><b>{reqPerson.name}</b> es de <b>{reqPoint}</b> y el pedido llega a <b>{nameOf(dest)}</b>: no lo verá en su lista.
                          {looksInverted ? " Parece que quedó al revés." : ` Para que lo vea, que llegue a ${reqPoint} o cámbiale el punto en Usuarios.`}</span>
                      </p>
                      {looksInverted && !locked ? (
                        <button type="button" onClick={swap} disabled={busy} className="rounded-full px-3 py-1 text-xs font-black text-white" style={{ background: "#f59e0b" }}>
                          ⇅ Invertir: sale de {nameOf(dest)} y llega a {nameOf(source)}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className={label} style={{ color: "var(--t-muted)" }}>⚡ Prioridad</span>
                      <div className="mt-1 grid grid-cols-2 gap-1 rounded-xl border p-1" style={{ borderColor: "var(--t-card-border)" }}>
                        {(["normal", "urgent"] as const).map((k) => (
                          <button key={k} type="button" disabled={busy} onClick={() => setPriority(k)} aria-pressed={priority === k}
                            className="rounded-lg px-2 py-1.5 text-xs font-bold" style={priority === k ? { background: k === "urgent" ? "#ef4444" : "var(--t-accent)", color: "#fff" } : { color: "var(--t-muted)" }}>
                            {k === "urgent" ? "🔥 Urgente" : "Normal"}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <span className={label} style={{ color: "var(--t-muted)" }}>📅 Para cuándo</span>
                      <DateField value={needed} onChange={setNeeded} disabled={busy} className="mt-1" ariaLabel="Para cuándo" />
                    </div>
                  </div>
                  <label className="block">
                    <span className={label} style={{ color: "var(--t-muted)" }}>📝 Nota</span>
                    <textarea className={`${field} min-h-16 resize-y`} style={fieldStyle} value={note} disabled={busy} maxLength={600} onChange={(e) => setNote(e.target.value)} placeholder="Sin nota" />
                    {tooLong ? <span className="text-xs font-semibold" style={{ color: "#ef4444" }}>Máximo 500 letras.</span> : null}
                  </label>
                  {effects.length ? (
                    <div className="rounded-xl border px-3 py-2 text-xs" style={{ borderColor: "var(--t-card-border)", background: "var(--t-card-bg)" }}>
                      <p className="mb-1 font-black">Al guardar:</p>
                      {effects.map((e) => <p key={e} style={{ color: "var(--t-muted)" }}>• {e}</p>)}
                    </div>
                  ) : null}
                </>
              )}
            </div>

            {opt?.can && cur ? (
              <div className="flex gap-2 border-t px-4 py-3" style={{ borderColor: "var(--t-card-border)" }}>
                <button type="button" onClick={onClose} disabled={busy} className="flex-1 rounded-full border px-4 py-2.5 text-sm font-bold" style={{ borderColor: "var(--t-card-border)" }}>Cancelar</button>
                <button type="button" onClick={() => void save()} disabled={busy || !dirty || samePlace || blockers.length > 0 || tooLong}
                  className="inline-flex flex-2 items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-black text-white disabled:opacity-50" style={{ background: "var(--t-accent)" }}>
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Pencil size={15} />} {busy ? "Guardando…" : dirty ? "Guardar cambios" : "Sin cambios"}
                </button>
              </div>
            ) : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
