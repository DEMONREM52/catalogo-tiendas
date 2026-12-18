"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m as motion } from "framer-motion";
import { CodeToggle } from "@/components/products/CodeToggle";
import { hasExactCode, useCodeSearch } from "@/lib/products/code-match";
import { ArrowDown, ArrowUp, ArrowRight, Ban, Bell, BellOff, Check, ListChecks, PackagePlus, Trash, Camera, Phone, Search, Video, ExternalLink, Image as ImageIcon, Loader2, Lock, MessageCircle, Mic, Music, Package, Paperclip, Send, Trash2, Truck, X } from "lucide-react";
import Swal from "@/lib/swal";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ProductSearchModal, Thumb, useThumbs, type TandaLine } from "../../inventario/LineEditor";
import { useRunOnChange } from "../../inventario/shared";
import { cop, useListPrices } from "@/lib/print/list-prices";
import { RequestSignatures } from "./RequestSignatures";
import { CommentButton, CommentPreview, ItemCommentsSheet, useItemComments, type ItemComment } from "./ItemComments";
import { ZoomableThumb } from "@/components/ui/ZoomableImage";
import { ProductName } from "@/components/ProductName";
import { startCall } from "./CallManager";
import { CallPicker, type CallCandidate } from "./CallPicker";
import { PeoplePicker, type Person } from "./PeoplePicker";
import { useRouter } from "next/navigation";
import { ChatBubble, ChatSearchBar, ComposerBanner, ForwardDialog, MentionSuggestions, PinnedBar, SystemLine, muteChat, type ChatMsg } from "@/components/chat/ChatParts";
import { useChatKit } from "@/components/chat/useChatKit";
import { EmojiButton } from "@/components/chat/EmojiPicker";
import { MAX_BYTES, clock, kindOf, mediaMeta, prepareImage, uploadChatFile, useRecorder, type Attachment, type Pending } from "./chat-media";
import { markOwnAction, soundFor } from "@/lib/sounds/notify";
import { saveCounts, useQtyAutosave, type QtyLine } from "./qty-save";
import { startPoll } from "@/lib/net/poll";
import { newKey, useRequestBoxes } from "./BoxesBoard";
import { distribution, fullyBoxed } from "./boxes";
import { BoxChips, BoxesPanel, PickBar, PickFab, PickMark, PickQty, BOX_ORANGE, useProductBoxes } from "./ProductBoxes";
import { useCanEditRequests } from "./can-edit";
import dynamic from "next/dynamic";
// «Cambiar datos» solo se descarga cuando el dueño o un administrador la abre.
const EditRequestSheet = dynamic(() => import("./EditRequestSheet").then((m) => m.EditRequestSheet), { ssr: false });
// «✏️ Corregir productos» del traslado en camino (20261366): el editor de Traslados, solo cuando se abre.
const TransferFix = dynamic(() => import("./TransferFix").then((m) => m.TransferFix), { ssr: false });

const NO_ITEMS: SrItem[] = [];
type Counted = Record<string, { qty: number; by: string | null }>;
const NO_COUNTS: Counted = {};
/** Último estado visto de cada pedido: el conteo de «Llegó» solo se pide si va en camino. */
const lastStatusOf = new Map<string, string>();
import { STOCK_REQUESTS_CHANGED_EVENT, SR_STATUS, SR_STEPS, isOpen, srError, timeAgo, type SrDetail, type SrItem, type SrSignStep, type SrStatus } from "./types";
import { ProductPhotoButton, photoFilterText } from "@/app/dashboard/PhotoSearchControls";

const swal = { background: "var(--t-bg-base)", color: "var(--t-text)", confirmButtonColor: "#8b5cf6" };
const QUICK = {
  attend: ["✅ Sí hay, lo preparo ya", "⚠️ Solo hay una parte", "⏳ Lo despacho en un rato", "📦 Ya salió"],
  request: ["🙏 ¡Gracias!", "¿Para cuándo llega?", "Me sirve lo que haya", "📥 Ya llegó, reviso"],
};

const pickSelected = (l: Person[]) => l.filter((p) => p.selected).map((p) => p.user_id);
const pickInvolved = (l: Person[]) => l.filter((p) => p.involved).map((p) => p.user_id);

/** Pedido interno abierto: estado, productos, acciones y chat en vivo. */
export function RequestRoom({ requestId, onClose, onChanged }: { requestId: string | null; onClose: () => void; onChanged: () => void }) {
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const [loaded, setLoaded] = useState<{ id: string; data: SrDetail } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [approved, setApproved] = useState<Record<string, number>>({});
  const [receiving, setReceiving] = useState<Record<string, number> | null>(null);
  const [mobileTab, setMobileTab] = useState<"items" | "chat">("chat");
  // Después de despachar o recibir se abre la firma de ese paso.
  const [autoSign, setAutoSign] = useState<SrSignStep | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  // Archivos del chat (20261267): los que se van a enviar y los de cada mensaje.
  const [pending, setPending] = useState<Pending[]>([]);
  const [media, setMedia] = useState<Record<string, Attachment[]>>({});
  const [attachMenu, setAttachMenu] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [typing, setTyping] = useState<string | null>(null);
  const [productPick, setProductPick] = useState(false);
  // Buscador de productos: «add» agrega al pedido o al envío; «extra» anota algo que llegó sin venir en el envío.
  const [itemPick, setItemPick] = useState<false | "add" | "extra">(false);
  // Lista de chequeo (20261277): lo empacado (quien despacha) y lo contado al recibir (quien recibe).
  const [checks, setChecks] = useState<Array<{ item_id: string; side: "pack" | "receive"; by: string | null; at: string }>>([]);
  const [onlyPending, setOnlyPending] = useState(false);
  // Guardar en caja chulea solo y sacar de la caja quita el chulo (20261361): después de cada cambio de cajas se recargan.
  const checksFor = useRef(requestId);
  useEffect(() => { checksFor.current = requestId; }, [requestId]);
  const reloadChecks = useCallback(() => {
    const id = requestId;
    if (!id) return;
    void supabaseBrowser().rpc("erp_sr_item_checks", { p_request: id }).then(({ data: c, error: e }) => {
      if (!e && Array.isArray(c) && checksFor.current === id) setChecks(c as typeof checks);
    });
  }, [requestId]);
  const packChecked = useMemo(() => checks.filter((c) => c.side === "pack").map((c) => c.item_id), [checks]);
  const [itemQuery, setItemQuery] = useState("");
  const [codeOnly] = useCodeSearch();
  // Celular: el buscador de la lista se abre con 🔍 (así la barra fija ocupa poco).
  const [searchOpen, setSearchOpen] = useState(false);
  // Celular: la ruta y los datos van en una línea; tocándolos se ven completos.
  const [headOpen, setHeadOpen] = useState(false);
  const [srPeople, setSrPeople] = useState<Array<{ user_id: string; name: string }>>([]);
  const galleryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const recorder = useRecorder();
  // Llamar: primero se escoge a quién (solo los del pedido), nunca a todo el mundo.
  const [callPick, setCallPick] = useState<{ video: boolean } | null>(null);
  const loadCandidates = useCallback(async (): Promise<CallCandidate[] | null> => {
    if (!requestId) return null;
    const { data: c, error: e } = await supabaseBrowser().rpc("erp_call_candidates", { p_request: requestId });
    return e ? null : (c as CallCandidate[]);
  }, [requestId]);
  // «🔔 Avisos»: a quién le llegan los mensajes de este pedido. «💬 Chat aparte»: chat o grupo con quien se escoja.
  const [peoplePick, setPeoplePick] = useState<"notify" | "chat" | null>(null);
  const router = useRouter();
  const loadPeople = useCallback(async (): Promise<Person[] | null> => {
    if (!requestId) return null;
    const { data: p, error: e } = await supabaseBrowser().rpc("erp_sr_notify_get", { p_request: requestId });
    return e ? null : ((p as { people: Person[] }).people ?? []);
  }, [requestId]);
  const loadOthers = useCallback(async () => (await loadPeople())?.filter((p) => !p.me) ?? null, [loadPeople]);
  const data = loaded && loaded.id === requestId ? loaded.data : null;
  // «✏️ Cambiar datos» (20261360): de dónde sale, para dónde va, quién lo pidió… solo dueño y administradores.
  const canEditData = useCanEditRequests(data?.request.store_id);
  const [editOpen, setEditOpen] = useState(false);
  // «✏️ Corregir productos» abierto para este pedido (al cambiar de pedido se cierra solo).
  const [fixFor, setFixFor] = useState<string | null>(null);
  const thumbs = useThumbs(data ? data.items.map((i) => i.product_id) : []);
  // Productos y cajas en un solo lugar (29/11/2026): panel de cajas arriba, la lista debajo y «Crear caja»
  // convierte la misma lista en selección. Antes eran dos pestañas («Lista de empaque» y «Cajas»).
  const boxes = useRequestBoxes(requestId);
  const pb = useProductBoxes(data?.request ?? null, data?.items ?? NO_ITEMS, boxes, { packChecked, onChanged: reloadChecks });
  const openBox = pb.openBox;
  // Llegó escaneando el QR de una caja: abre esa caja.
  const [focusBox, setFocusBox] = useState<string | null>(null);
  useEffect(() => {
    const w = window as Window & { __remhubFocusBox?: { request: string; box: string } | null };
    const f = w.__remhubFocusBox;
    if (!requestId || !f || f.request !== requestId) return;
    w.__remhubFocusBox = null;
    const t = window.setTimeout(() => setFocusBox(f.box), 0);
    return () => window.clearTimeout(t);
  }, [requestId]);
  useEffect(() => {
    if (!focusBox || !boxes.data?.boxes.some((b) => b.id === focusBox)) return;
    const t = window.setTimeout(() => { openBox(focusBox); setFocusBox(null); }, 0);
    return () => window.clearTimeout(t);
  }, [focusBox, boxes.data, openBox]);
  // Precio por mayor (precio 2) de cada producto, para ver cuánto vale el pedido.
  const prices = useListPrices(data ? data.items.map((i) => i.product_id) : []);

  // Lo contado en «Llegó» (20261364): guardado en la base, igual para todos. Solo se pide mientras va en camino.
  const [countSt, setCountSt] = useState<{ id: string; map: Counted } | null>(null);
  const load = useCallback(async () => {
    if (!requestId) return;
    const sb = supabaseBrowser();
    const countsOf = async () => {
      const { data: c, error: e } = await sb.rpc("erp_sr_counts", { p_request: requestId });
      return e || !Array.isArray(c) ? null
        : Object.fromEntries((c as Array<{ item_id: string; qty: number; counted_by_name: string | null }>).map((x) => [x.item_id, { qty: x.qty, by: x.counted_by_name }])) as Counted;
    };
    const known = lastStatusOf.get(requestId) ?? null;
    const [{ data: res, error: err }, early] = await Promise.all([
      sb.rpc("erp_stock_request_detail", { p_request: requestId }),
      known === null || known === "dispatched" ? countsOf() : Promise.resolve(null),
    ]);
    if (err) return setError(srError(err));
    setError(null);
    const det = res as SrDetail;
    lastStatusOf.set(requestId, det.request.status);
    const cmap = det.request.status !== "dispatched" ? null : early ?? (await countsOf());
    setCountSt({ id: requestId, map: cmap ?? NO_COUNTS });
    setLoaded({ id: requestId, data: det });
    void supabaseBrowser().rpc("erp_stock_request_read", { p_request: requestId });
    // Sin la migración 20261267 no hay archivos: el chat sigue igual.
    void supabaseBrowser().rpc("erp_stock_request_media", { p_request: requestId }).then(({ data: m, error: e }) => { if (!e && m) setMedia(m as Record<string, Attachment[]>); });
  }, [requestId]);
  useRunOnChange(load);

  // Lo que se va a enviar se guarda solo mientras se escribe: no se pierde al recargar, al salir ni al «Preparar»,
  // y los demás lo ven en vivo. Lo ya guardado se suelta de la pantalla (manda lo de la base).
  const qtySave = useQtyAutosave(async (saved) => {
    await load();
    setApproved((cur) => {
      const next = { ...cur };
      for (const [k, v] of Object.entries(saved)) if (next[k] === v) delete next[k];
      return next;
    });
    onChanged();
  });

  // «Llegó» se guarda solo mientras se escribe (como «Enviar»): todos ven lo mismo y no se pierde al recargar.
  const counted = countSt && countSt.id === requestId ? countSt.map : NO_COUNTS;
  const countSaver = useCallback((lines: QtyLine[]) => (requestId ? saveCounts(requestId, lines) : Promise.resolve({ ok: true as const })), [requestId]);
  const countSave = useQtyAutosave(async (saved) => {
    await load();
    setReceiving((cur) => {
      if (!cur) return cur;
      const next = { ...cur };
      for (const [k, v] of Object.entries(saved)) if (next[k] === v) delete next[k];
      return next;
    });
  }, countSaver);

  // Lo compartido con «Mensajes» (20261273): responder, reacciones, visto, editar, fijar, guardar, @, producto, reenviar y buscar.
  const chatMsgs = (data?.messages ?? []) as ChatMsg[];
  const filesOf = useCallback((id: string) => media[id] ?? [], [media]);
  const kit = useChatKit({ scope: "sr", chatId: requestId, storeId: data?.request.store_id ?? null, msgs: chatMsgs, people: srPeople, filesOf, setText, onChanged: () => void load() });
  const ex = kit.extras;
  useEffect(() => {
    if (!requestId) return;
    let alive = true;
    void supabaseBrowser().rpc("erp_sr_notify_get", { p_request: requestId }).then(({ data: p, error: e }) => {
      if (alive && !e) setSrPeople(((p as { people: Array<{ user_id: string; name: string; me?: boolean }> }).people ?? []).filter((x) => !x.me));
    });
    // Ediciones y borrados de otros: se vuelve a cargar el chat.
    const ch = supabaseBrowser()
      .channel(`sr-edits-${requestId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "erp_stock_request_messages", filter: `request_id=eq.${requestId}` }, () => void load())
      .subscribe();
    const loadChecks = () => void supabaseBrowser().rpc("erp_sr_item_checks", { p_request: requestId }).then(({ data: c, error: e }) => { if (alive && !e && Array.isArray(c)) setChecks(c as typeof checks); });
    loadChecks();
    const chk = supabaseBrowser()
      .channel(`sr-checks-${requestId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "erp_sr_item_checks", filter: `request_id=eq.${requestId}` }, loadChecks)
      .subscribe();
    // Desde la notificación («↩️ Responder»): el cuadro de texto queda listo.
    if (new URLSearchParams(window.location.search).get("responder") === "1") window.setTimeout(() => document.getElementById("composer-sr")?.focus(), 600);
    return () => { alive = false; void supabaseBrowser().removeChannel(ch); void supabaseBrowser().removeChannel(chk); };
  }, [requestId, load]);

  // En vivo: aviso de la conexión única del panel (StockRequestWatcher): cajas, cantidades, «Llegó», firmas y estado.
  useEffect(() => {
    if (!requestId) return;
    const onChange = (e: Event) => {
      const id = (e as CustomEvent<string | null>).detail;
      if (!id || id === requestId) void load();
    };
    window.addEventListener(STOCK_REQUESTS_CHANGED_EVENT, onChange);
    // Respaldo por si se pierde un aviso en vivo: cada 15 s con la pestaña a la vista y, al volver a la ventana, ya.
    const poll = startPoll(() => void load(), { every: 15_000, minGap: 2_000, firstDelay: null });
    (window as Window & { __remhubOpenRequest?: string | null }).__remhubOpenRequest = requestId;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener(STOCK_REQUESTS_CHANGED_EVENT, onChange);
      poll.stop();
      (window as Window & { __remhubOpenRequest?: string | null }).__remhubOpenRequest = null;
      document.body.style.overflow = prev;
    };
  }, [requestId, load]);

  const messageCount = data?.messages.length ?? 0;
  // Suena cuando otra persona escribe mientras el pedido está abierto (no al abrirlo ni con mis mensajes).
  const heard = useRef<{ id: string; last: string | null } | null>(null);
  useEffect(() => {
    if (!data) return;
    const last = [...data.messages].reverse().find((m) => m.kind === "message") ?? null;
    const prev = heard.current;
    heard.current = { id: data.request.id, last: last?.id ?? null };
    if (!prev || prev.id !== data.request.id || !last || last.id === prev.last || last.mine) return;
    void soundFor(data.request.store_id, "message");
  }, [data]);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messageCount, mobileTab]);

  /** Envía texto, o archivos con texto opcional (se suben primero, con progreso). Respuesta rápida = solo texto. */
  async function send(body?: string, files: Pending[] = body ? [] : pending) {
    const msg = (body ?? text).trim();
    if ((!msg && !files.length) || !requestId || sending || !data) return;
    setSending(true);
    try {
      if (files.length) {
        const attachments: Attachment[] = [];
        for (const p of files) {
          const path = await uploadChatFile(data.request.store_id, requestId, p.file, (v) => setPending((cur) => cur.map((x) => (x.id === p.id ? { ...x, progress: v } : x))));
          attachments.push({ type: p.type, path, mime: p.file.type, size: p.file.size, duration: p.duration, width: p.width, height: p.height });
        }
        if ((await kit.submit(msg, attachments)) === false) return;
        files.forEach((p) => URL.revokeObjectURL(p.preview));
        setPending((cur) => cur.filter((x) => !files.some((p) => p.id === x.id)));
      } else if ((await kit.submit(msg)) === false) return;
      if (!body) setText("");
      void load();
    } catch (e) {
      void Swal.fire({ ...swal, icon: "error", title: "No se envió", text: e instanceof Error ? e.message : "Intenta de nuevo." });
    } finally {
      setSending(false);
    }
  }

  /** Fotos (más livianas), videos y audios a la bandeja de envío. Máximo 10 y 50 MB cada uno. */
  async function addFiles(list: FileList | File[] | null) {
    const files = [...(list ?? [])];
    const room = 10 - pending.length;
    const out: Pending[] = [];
    const skipped: string[] = [];
    for (const raw of files.slice(0, Math.max(0, room))) {
      const type = kindOf(raw);
      if (!type) { skipped.push(`${raw.name}: solo fotos, videos o audios`); continue; }
      const prepared = type === "image" ? await prepareImage(raw) : { file: raw };
      if (prepared.file.size > MAX_BYTES) { skipped.push(`${raw.name}: pesa más de 50 MB`); continue; }
      const meta = type === "image" ? {} : await mediaMeta(prepared.file, type);
      out.push({ id: crypto.randomUUID(), file: prepared.file, type, preview: URL.createObjectURL(prepared.file), progress: 0, ...("width" in prepared ? { width: prepared.width, height: prepared.height } : {}), ...meta });
    }
    if (files.length > room) skipped.push("Máximo 10 archivos por mensaje");
    if (out.length) setPending((cur) => [...cur, ...out]);
    if (skipped.length) void Swal.fire({ ...swal, icon: "info", title: "Algunos archivos no se agregaron", html: skipped.map((x) => `• ${x}`).join("<br/>") });
  }

  function removePending(id: string) {
    setPending((cur) => {
      const p = cur.find((x) => x.id === id);
      if (p) URL.revokeObjectURL(p.preview);
      return cur.filter((x) => x.id !== id);
    });
  }

  async function startVoice() {
    try {
      await recorder.start();
    } catch {
      void Swal.fire({ ...swal, icon: "info", title: "Sin micrófono", text: "Permite el micrófono para este sitio (candado junto a la dirección) y vuelve a intentar." });
    }
  }

  /** Termina la nota de voz y la envía de una vez. */
  async function sendVoice() {
    const { file, duration } = await recorder.stop();
    if (!file || duration < 1) return;
    const p: Pending = { id: crypto.randomUUID(), file, type: "audio", preview: URL.createObjectURL(file), progress: 0, duration };
    setPending((cur) => [...cur, p]);
    await send("", [p]);
  }

  // «Está escribiendo…»: aviso efímero entre quienes tienen el pedido abierto (no se guarda).
  const typingChannel = useRef<ReturnType<ReturnType<typeof supabaseBrowser>["channel"]> | null>(null);
  const lastTyping = useRef(0);
  const myName = data?.messages.find((m) => m.mine && m.user_name)?.user_name ?? null;
  useEffect(() => {
    if (!requestId) return;
    const me = crypto.randomUUID();
    let clear = 0;
    const ch = supabaseBrowser().channel(`sr-typing-${requestId}`, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "typing" }, ({ payload }) => {
      const p = payload as { by?: string; name?: string };
      if (p.by === me) return;
      setTyping(p.name || "Alguien");
      window.clearTimeout(clear);
      clear = window.setTimeout(() => setTyping(null), 3500);
    }).subscribe();
    typingChannel.current = ch;
    (ch as unknown as { __me: string }).__me = me;
    return () => { window.clearTimeout(clear); typingChannel.current = null; void supabaseBrowser().removeChannel(ch); };
  }, [requestId]);
  function announceTyping() {
    const ch = typingChannel.current;
    if (!ch || Date.now() - lastTyping.current < 2000) return;
    lastTyping.current = Date.now();
    void ch.send({ type: "broadcast", event: "typing", payload: { by: (ch as unknown as { __me: string }).__me, name: myName } });
  }
  // Un mensaje nuevo del otro borra el «escribiendo…».
  useEffect(() => { setTyping(null); }, [messageCount]);

  // Comentarios por producto (20261283): se recargan con cada mensaje nuevo del chat.
  const comments = useItemComments(requestId, messageCount);
  const [commentItem, setCommentItem] = useState<string | null>(null);
  const [onlyCommented, setOnlyCommented] = useState(false);
  const itemsScrollRef = useRef<HTMLDivElement>(null);

  // Quien tiene permiso de traslados puede anular el traslado en camino (y con él, el pedido).
  const [canVoidTransfer, setCanVoidTransfer] = useState(false);
  const permStore = data?.request.store_id ?? null;
  useEffect(() => {
    if (!permStore) return;
    let alive = true;
    void supabaseBrowser().rpc("erp_can", { p_store: permStore, p_perm: "transfers" }).then(({ data: ok }) => { if (alive) setCanVoidTransfer(ok === true); });
    return () => { alive = false; };
  }, [permStore]);

  async function run(fn: string, args: Record<string, unknown>, ok: string) {
    setBusy(true);
    if (requestId) markOwnAction(requestId);
    const { data: res, error: err } = await supabaseBrowser().rpc(fn, args);
    setBusy(false);
    if (err) {
      void Swal.fire({ ...swal, icon: "error", title: "No se pudo completar", text: srError(err) });
      return null;
    }
    void Swal.fire({ ...swal, icon: "success", title: ok, timer: 1400, showConfirmButton: false });
    await load();
    onChanged();
    return res ?? true;
  }

  // ------------------------------------------------------------ revertir un paso (20261363)
  // Dueño o administrador: Recibido → En camino → Preparando → Enviado, un paso a la vez, con motivo; queda en el chat.
  const REVERT_INFO: Partial<Record<SrStatus, { to: SrStatus; what: string }>> = {
    received: { to: "dispatched", what: "Se deshace lo recibido: sale del inventario de quien recibió, las diferencias vuelven a como estaban en el origen y se anula la deuda de ese traslado. Hay que volver a firmar «Recibió» y confirmar lo que llegó." },
    dispatched: { to: "preparing", what: "Se anula el traslado y las unidades vuelven a quien despacha. Se borran las firmas «Revisó» y «Lo lleva». Cantidades, chulos y cajas se quedan." },
    preparing: { to: "pending", what: "Nadie lo queda atendiendo. Cantidades, chulos y cajas se quedan." },
  };
  const revertKey = useRef<string | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  async function revertStep() {
    const req = data?.request;
    const info = req ? REVERT_INFO[req.status] : undefined;
    if (!req || !info || busy) return;
    const res = await Swal.fire({
      ...swal, icon: "warning", title: `↩️ Volver a «${SR_STATUS[info.to].short}»`,
      html: `Pedido #${req.number} está en «${SR_STATUS[req.status].short}».<br/><br/><span style="font-size:13px">${info.what}</span><br/><br/><b>¿Por qué se revierte?</b>`,
      input: "textarea", inputPlaceholder: "Ej.: no se recibió bien la mercancía, se equivocaron al contar", showCancelButton: true,
      confirmButtonText: "Revertir", cancelButtonText: "No", confirmButtonColor: "#dc2626",
      inputValidator: (v) => (String(v ?? "").trim().length < 3 ? "Escribe el motivo" : null),
    });
    if (!res.isConfirmed) return;
    // Misma llave si se reintenta tras un error de conexión: nunca revierte dos pasos.
    revertKey.current ??= crypto.randomUUID();
    const done = await run("erp_sr_revert_step", { p_request: req.id, p_from: req.status, p_reason: String(res.value).trim(), p_key: revertKey.current },
      `Volvió a «${SR_STATUS[info.to].short}»`);
    if (done) revertKey.current = null;
  }

  // ------------------------------------------------------------ pase y pase (20261359)
  // Con «Código» encendido, lo escaneado en «Agregar» o en «Llegó algo más» se junta en una tanda (con cantidades que
  // se pueden cambiar) y se guarda de una vez: todo o nada, con llave para no repetir si se cae la conexión.
  const tandaMode = itemPick === "add" || itemPick === "extra" ? itemPick : null;
  const [tandaSt, setTandaSt] = useState<{ req: string | null; mode: "add" | "extra"; lines: TandaLine[]; key: string } | null>(null);
  const [tandaBusy, setTandaBusy] = useState(false);
  const tandaLines = tandaSt && tandaSt.req === requestId && tandaSt.mode === tandaMode ? tandaSt.lines : [];
  const editTanda = (fn: (lines: TandaLine[]) => TandaLine[]) =>
    setTandaSt((cur) => (cur && cur.req === requestId && cur.mode === tandaMode ? { ...cur, lines: fn(cur.lines) } : cur));
  function tandaAdd(hit: { id: string; name: string; sku: string | null }): string | null {
    if (!data || !tandaMode) return null;
    if (tandaMode === "extra" && data.items.some((i) => i.product_id === hit.id)) {
      return `«${hit.name}» ya viene en el envío: escribe en «Llegó» cuántas llegaron.`;
    }
    setTandaSt((cur) => {
      const base = cur && cur.req === requestId && cur.mode === tandaMode ? cur : { req: requestId, mode: tandaMode, lines: [] as TandaLine[], key: newKey() };
      const had = base.lines.find((l) => l.id === hit.id);
      // Lo último leído va arriba, para verlo sin buscarlo.
      const line = had ? { ...had, qty: had.qty + 1 } : { id: hit.id, name: hit.name, sku: hit.sku, qty: 1 };
      return { ...base, lines: [line, ...base.lines.filter((l) => l.id !== hit.id)] };
    });
    return null;
  }
  async function tandaConfirm() {
    if (!data || !tandaSt || !tandaLines.length || tandaBusy) return;
    const mode = tandaSt.mode;
    let note: string | null = null;
    if (mode === "extra" || canAttend) {
      const n = await Swal.fire(mode === "extra"
        ? { ...swal, title: "¿Qué pasó? (queda en el chat)", input: "text", inputPlaceholder: "Ej: venía en la misma caja sin anotar", showCancelButton: true, confirmButtonText: "Anotar", cancelButtonText: "Sin nota" }
        : { ...swal, title: "¿Por qué se agregan? (opcional)", input: "text", inputPlaceholder: "Ej: van de regalo, pidieron por chat…", showCancelButton: true, confirmButtonText: "Listo", cancelButtonText: "Sin motivo" });
      if (n.isDismissed && n.dismiss !== Swal.DismissReason.cancel) return;
      note = n.isConfirmed ? String(n.value ?? "").trim() || null : null;
    }
    setTandaBusy(true);
    if (requestId) markOwnAction(requestId);
    const { data: res, error: e } = await supabaseBrowser().rpc(mode === "add" ? "erp_sr_items_add_many" : "erp_sr_receive_extra_many", {
      p_request: data.request.id, p_items: tandaLines.map((l) => ({ product_id: l.id, qty: l.qty })), p_note: note, p_key: tandaSt.key,
    });
    setTandaBusy(false);
    if (e) {
      const missing = /Could not find the function|schema cache/i.test(e.message ?? "");
      void Swal.fire({ ...swal, icon: "error", title: "No se guardó la tanda",
        text: missing ? "Falta correr en Supabase la migración 20261359_pedido_escanear_tanda.sql." : `${srError(e)} No se guardó ninguno: corrige la tanda y vuelve a tocar el botón.` });
      return;
    }
    const out = (res ?? {}) as { products?: number; units?: number; repeated?: boolean };
    setTandaSt(null);
    setItemPick(false);
    const what = `${out.products ?? 0} producto${out.products === 1 ? "" : "s"} (${out.units ?? 0} und.)`;
    void Swal.fire({ ...swal, icon: "success", timer: 2200, showConfirmButton: false,
      title: out.repeated ? "Esa tanda ya estaba guardada" : mode === "add" ? `Listo: ${what} agregados` : `Anotado: ${what} que no venían`,
      text: mode === "extra" ? "Quedó en el chat. Revisa «Llegó» y confirma el recibido." : "Quedó en el chat." });
    if (mode === "extra" && !receiving) setReceiving({});
    await load();
    onChanged();
  }

  /** Agregar un producto (o más unidades): queda en el chat. */
  async function addItem(p: { id: string; name: string; wh_qty?: number }) {
    if (!data) return;
    setItemPick(false);
    const res = await Swal.fire({
      ...swal, title: `➕ ${p.name}`,
      html: `<p style="font-size:13px;opacity:.8">${canAttend ? `Se agrega a lo que se envía desde <b>${data.request.to_name}</b>` : "Se agrega a lo que pides"}${typeof p.wh_qty === "number" ? ` · hay <b>${p.wh_qty}</b> en ${data.request.to_name}` : ""}.</p>`,
      input: "number", inputValue: "1", inputAttributes: { min: "1", step: "1" }, inputLabel: "¿Cuántas unidades?",
      showCancelButton: true, confirmButtonText: "Agregar", cancelButtonText: "Cancelar",
      inputValidator: (v) => (Number(v) >= 1 ? null : "Escribe al menos 1."),
    });
    if (!res.isConfirmed) return;
    const note = canAttend ? await Swal.fire({ ...swal, title: "¿Por qué se agrega? (opcional)", input: "text", inputPlaceholder: "Ej: van de regalo, pidieron por chat…", showCancelButton: true, confirmButtonText: "Listo", cancelButtonText: "Sin motivo" }) : null;
    await run("erp_sr_item_add", { p_request: data.request.id, p_product: p.id, p_qty: Math.floor(Number(res.value)), p_note: note?.isConfirmed ? String(note.value ?? "") : null }, "Producto agregado (quedó en el chat)");
  }

  /** Llegó un producto que no venía en el envío (20261343): entra al traslado, al pedido y al chat para revisarlo. */
  async function receiveExtra(p: { id: string; name: string; wh_qty?: number }) {
    if (!data) return;
    setItemPick(false);
    if (data.items.some((i) => i.product_id === p.id)) {
      void Swal.fire({ ...swal, icon: "info", title: "Ese producto ya viene en el envío", text: "Escribe en «Llegó» cuántas llegaron: pueden ser más de las enviadas." });
      if (!receiving) setReceiving({});
      return;
    }
    const res = await Swal.fire({
      ...swal, title: `📦 ${p.name}`,
      html: `<p style="font-size:13px;opacity:.85">Llegó y <b>no venía en el envío</b>. Se descuenta de <b>${data.request.to_name}</b>${typeof p.wh_qty === "number" ? ` (tiene <b>${p.wh_qty}</b>)` : ""} y entra a tu punto al confirmar el recibido. Queda en el chat para revisarlo.</p>`,
      input: "number", inputValue: "1", inputAttributes: { min: "1", step: "1" }, inputLabel: "¿Cuántas unidades llegaron?",
      showCancelButton: true, confirmButtonText: "Siguiente", cancelButtonText: "Cancelar",
      inputValidator: (v) => (Number(v) >= 1 ? null : "Escribe al menos 1."),
    });
    if (!res.isConfirmed) return;
    const why = await Swal.fire({ ...swal, title: "¿Qué pasó? (queda en el chat)", input: "text", inputPlaceholder: "Ej: venía en la misma caja sin anotar", showCancelButton: true, confirmButtonText: "Anotar", cancelButtonText: "Sin nota" });
    if (why.isDismissed && why.dismiss !== Swal.DismissReason.cancel) return;
    setBusy(true);
    if (requestId) markOwnAction(requestId);
    const { error: err } = await supabaseBrowser().rpc("erp_sr_receive_extra", {
      p_request: data.request.id, p_product: p.id, p_qty: Math.floor(Number(res.value)), p_note: why.isConfirmed ? String(why.value ?? "") || null : null,
    });
    setBusy(false);
    if (err) {
      const missing = /Could not find the function|schema cache/i.test(err.message ?? "");
      void Swal.fire({ ...swal, icon: "error", title: "No se pudo anotar", text: missing ? "Falta correr en Supabase la migración 20261343_pedido_llego_algo_mas.sql." : srError(err) });
      return;
    }
    void Swal.fire({ ...swal, icon: "success", title: "Anotado: quedó en el chat para revisar", text: "Revisa la cantidad en «Llegó» y confirma el recibido.", timer: 2200, showConfirmButton: false });
    if (!receiving) setReceiving({});
    await load();
    onChanged();
  }

  /** «Necesito N más» desde los comentarios: suma esas unidades al pedido (queda en el chat). */
  async function addMoreUnits(productId: string, qty: number) {
    if (!data) return false;
    const res = await run("erp_sr_item_add", { p_request: data.request.id, p_product: productId, p_qty: qty, p_note: "Pedido en los comentarios" }, `Se agregaron ${qty} und. (quedó en el chat)`);
    return res !== null;
  }

  /** Quitar un producto del pedido: queda en el chat. */
  async function removeItem(item: { id: string; name: string }) {
    if (!data) return;
    const res = await Swal.fire({
      ...swal, icon: "warning", title: `¿Quitar ${item.name}?`, text: "Sale del pedido y queda la constancia en el chat.",
      input: "text", inputPlaceholder: "Motivo (opcional): no hay, se pidió por error…",
      showCancelButton: true, confirmButtonText: "Quitar", cancelButtonText: "Cancelar", confirmButtonColor: "#ef4444",
    });
    if (!res.isConfirmed) return;
    setApproved((cur) => { const n = { ...cur }; delete n[item.id]; return n; });
    await run("erp_sr_item_remove", { p_request: data.request.id, p_item: item.id, p_reason: String(res.value ?? "") || null }, "Producto quitado (quedó en el chat)");
  }

  async function saveQuantities(andTake = false) {
    if (!data) return;
    await qtySave.flush();
    // Lo escrito aquí y lo que ya quedó guardado distinto de lo pedido: así «Preparar» nunca vuelve a lo pedido.
    const items = data.items
      .filter((i) => approved[i.id] !== undefined || (i.qty_approved !== null && i.qty_approved !== i.qty_requested))
      .map((i) => ({ item_id: i.id, qty_approved: approved[i.id] ?? i.qty_approved ?? i.qty_requested }));
    const res = await run("erp_stock_request_prepare", { p_request: data.request.id, p_items: items.length ? items : null }, andTake ? "Pedido en preparación" : "Cantidades confirmadas");
    if (res) setApproved({});
  }

  async function dispatch() {
    if (!data) return;
    // Se permite despachar sin existencias: el origen puede quedar en 0 o en negativo.
    const negatives = data.items
      .map((i) => ({ name: i.name, after: i.source_now - (approved[i.id] ?? i.qty_approved ?? i.qty_requested) }))
      .filter((x) => x.after < 0);
    if (Object.keys(approved).length) await saveQuantities();
    // Aviso (no bloquea): con cajas, lo que va sin caja y las cajas abiertas.
    const bx = boxes.data?.boxes ?? [];
    const dist = bx.length ? distribution(data.items.map((i) => ({ id: i.id, toSend: approved[i.id] ?? i.qty_approved ?? i.qty_requested })), bx) : null;
    const openBx = bx.filter((b) => b.status === "open").length;
    const boxWarn = dist && (dist.totals.unitsUnboxed > 0 || openBx > 0 || dist.over.length > 0)
      ? `<div style="border:1px solid rgba(139,92,246,.5);background:rgba(139,92,246,.1);border-radius:12px;padding:8px 10px">📦 ${bx.length} caja${bx.length === 1 ? "" : "s"}${dist.totals.unitsUnboxed ? ` · <b>${dist.totals.unitsUnboxed} und. sin caja</b>` : ""}${openBx ? ` · <b>${openBx} abierta${openBx === 1 ? "" : "s"}</b>` : ""}${dist.over.length ? " · <b>hay más en cajas que lo que se envía</b>" : ""}. Puedes enviar igual.</div>`
      : "";
    const res = await Swal.fire({
      ...swal,
      title: "🚚 Enviar: va en camino",
      html: `<div style="text-align:left;display:grid;gap:10px;font-size:13px">
        <p style="opacity:.8">Se crea el traslado y la mercancía sale del inventario de <b>${data.request.to_name}</b>. Luego quien la lleva firma <b>“En camino”</b>.</p>
        ${boxWarn}
        ${negatives.length ? `<div style="border:1px solid rgba(245,158,11,.5);background:rgba(245,158,11,.1);border-radius:12px;padding:8px 10px">⚠️ Sin existencias suficientes; el inventario de origen quedará así:<br/>${negatives.map((n) => `• ${n.name}: <b>${n.after}</b>`).join("<br/>")}</div>` : ""}
      </div>`,
      showCancelButton: true,
      confirmButtonText: "Enviar",
      cancelButtonText: "Cancelar",
    });
    if (!res.isConfirmed) return;
    // Los nombres del traslado salen de las firmas: "Revisó" ahora y "En camino" al firmar.
    const checked = data.signatures?.find((s) => s.step === "sent")?.signer_name ?? null;
    const done = await run("erp_stock_request_dispatch", { p_request: data.request.id, p_carrier: null, p_checked_by: checked, p_note: null }, "¡Enviado! Ahora firma quien lo lleva");
    if (done) setAutoSign("delivered");
  }

  async function close(action: "reject" | "cancel") {
    if (!data) return;
    const res = await Swal.fire({ ...swal, icon: "warning", title: action === "reject" ? "Rechazar pedido" : "Cancelar pedido", input: "text", inputPlaceholder: "Motivo (se verá en el chat)", showCancelButton: true, confirmButtonText: action === "reject" ? "Rechazar" : "Cancelar pedido", cancelButtonText: "Volver", confirmButtonColor: "#ef4444", inputValidator: (v) => (v.trim() ? null : "Escribe el motivo.") });
    if (!res.isConfirmed) return;
    await run("erp_stock_request_close", { p_request: data.request.id, p_action: action, p_reason: res.value }, action === "reject" ? "Pedido rechazado" : "Pedido cancelado");
  }

  /** Anula el traslado en camino: la mercancía vuelve a quien la envió y el pedido queda cancelado (20261282). */
  async function voidTransfer() {
    if (!data?.transfer) return;
    const res = await Swal.fire({ ...swal, icon: "warning", title: `Anular pedido y traslado #${data.transfer.number}`,
      html: `Las unidades vuelven al inventario de <b>${data.request.to_name ?? "quien las envió"}</b> y el pedido queda cancelado.<br><small>Hazlo solo si la mercancía no salió o ya regresó. Para corregir cantidades o productos, mejor usa «✏️ Corregir productos». Si te equivocas, el dueño o un administrador lo puede deshacer.</small>`,
      input: "text", inputPlaceholder: "Motivo (se verá en el chat)", showCancelButton: true, confirmButtonText: "Anular", cancelButtonText: "Volver", confirmButtonColor: "#ef4444",
      inputValidator: (v) => (v.trim() ? null : "Escribe el motivo.") });
    if (!res.isConfirmed) return;
    // El motivo lo escribe la base en el chat, con quien anuló (20261366).
    await run("erp_cancel_transfer", { p_transfer: data.transfer.id, p_reason: String(res.value).trim() }, "Pedido y traslado anulados");
  }

  // ------------------------------------------------------------ deshacer una anulación (20261366)
  // Dueño o administrador: un pedido cancelado o rechazado vuelve a como estaba; si se canceló porque anularon su
  // traslado, el traslado vuelve a tránsito (las unidades salen otra vez) y el pedido a «En camino».
  const unvoidKey = useRef<string | null>(null);
  async function unvoid() {
    const req = data?.request;
    if (!req || busy) return;
    const byTransfer = Boolean(data?.transfer && data.transfer.status === "cancelled");
    const res = await Swal.fire({
      ...swal, icon: "warning", title: `↩️ Deshacer ${req.status === "rejected" ? "el rechazo" : "la anulación"}`,
      html: `Pedido #${req.number}${byTransfer ? ` y traslado #${data!.transfer!.number}` : ""}.<br/><br/><span style="font-size:13px">${byTransfer
        ? `Las unidades salen otra vez de <b>${req.to_name ?? "quien despacha"}</b>, el traslado vuelve a estar en tránsito y el pedido a «En camino».`
        : "El pedido vuelve a «Enviado» o a «Preparando» (si alguien ya lo había tomado), con sus cantidades, chulos y cajas."}</span><br/><br/><b>¿Por qué se deshace?</b>`,
      input: "textarea", inputPlaceholder: "Ej.: se anuló por error, la mercancía sí salió", showCancelButton: true,
      confirmButtonText: "Deshacer", cancelButtonText: "No", confirmButtonColor: "#dc2626",
      inputValidator: (v) => (String(v ?? "").trim().length < 3 ? "Escribe el motivo" : null),
    });
    if (!res.isConfirmed) return;
    // Misma llave si se reintenta tras un error de conexión: nunca saca las unidades dos veces.
    unvoidKey.current ??= crypto.randomUUID();
    const done = await run("erp_sr_unvoid", { p_request: req.id, p_reason: String(res.value).trim(), p_key: unvoidKey.current },
      byTransfer ? "Otra vez en camino" : "Pedido abierto otra vez");
    if (done) {
      unvoidKey.current = null;
      if ((done as { negative?: boolean }).negative) {
        void Swal.fire({ ...swal, icon: "warning", title: "Ojo: inventario en negativo", text: `${req.to_name ?? "El origen"} quedó en negativo en algún producto (ya se había vendido o movido). Está en el chat.` });
      }
    }
  }

  /** Cerrar el conteo. Si ya hay algo anotado (lo ven todos), se pregunta antes de borrarlo. */
  async function cancelCount() {
    if (!requestId) return;
    await countSave.flush();
    if (Object.keys(counted).length || (receiving && Object.keys(receiving).length)) {
      const res = await Swal.fire({ ...swal, icon: "warning", title: "¿Borrar lo contado?", text: "Se borra para todos lo que se anotó en «Llegó». Lo chuleado se queda.",
        showCancelButton: true, confirmButtonText: "Borrar conteo", cancelButtonText: "No", confirmButtonColor: "#dc2626" });
      if (!res.isConfirmed) return;
      setBusy(true);
      const out = await saveCounts(requestId, [], true);
      setBusy(false);
      if (!out.ok && !out.missing) {
        void Swal.fire({ ...swal, icon: "error", title: "No se borró", text: out.error });
        return;
      }
    }
    setReceiving(null);
    await load();
  }

  // "Recibió" se firma antes de recibir: sin firma no se confirma.
  const pendingReceive = useRef(false);
  async function receive(signedNow = false) {
    if (!data || !counting) return;
    // Lo último que se escribió en «Llegó» se guarda antes de confirmar.
    if (!(await countSave.flush()) && countSave.state !== "missing") {
      void Swal.fire({ ...swal, icon: "error", title: "No se guardó lo contado", text: countSave.error ?? "Revisa la conexión y vuelve a intentar." });
      return;
    }
    if (!signedNow && !data.signatures?.some((s) => s.step === "received")) {
      pendingReceive.current = true;
      setAutoSign("received");
      void Swal.fire({ ...swal, icon: "info", title: "Primero firma “Recibió”", text: "Escribe tu nombre y firma; al terminar se confirma lo recibido.", timer: 1800, showConfirmButton: false });
      return;
    }
    const items = data.items.filter((i) => (i.qty_approved ?? 0) > 0).map((i) => ({ product_id: i.product_id, received_qty: recvQty(i) }));
    const missing = data.items.reduce((s, i) => s + Math.max(0, (i.qty_approved ?? 0) - recvQty(i)), 0);
    const extra = data.items.reduce((s, i) => s + Math.max(0, recvQty(i) - (i.qty_approved ?? 0)), 0);
    let notes: string | null = null;
    if (missing > 0 || extra > 0) {
      const res = await Swal.fire({
        ...swal,
        icon: "warning",
        title: missing && extra ? "Llegó distinto a lo enviado" : missing ? `Faltan ${missing} unidades` : `Llegaron ${extra} unidades de más`,
        html: [
          missing ? `Lo que no llegó (<b>${missing}</b>) vuelve al inventario de <b>${data.request.to_name}</b>.` : "",
          extra ? `Lo que llegó de más (<b>${extra}</b>) se suma a tu punto y se descuenta de <b>${data.request.to_name}</b>.` : "",
          "¿Qué pasó?",
        ].filter(Boolean).join("<br/>"),
        input: "text",
        inputPlaceholder: missing ? "Ej: una caja llegó dañada" : "Ej: el encargado decidió mandar más",
        showCancelButton: true,
        confirmButtonText: "Confirmar recibido",
        cancelButtonText: "Revisar",
      });
      if (!res.isConfirmed) return;
      notes = String(res.value ?? "");
    }
    const ok = await run("erp_stock_request_receive", { p_request: data.request.id, p_items: items, p_notes: notes }, "¡Recibido! El inventario de tu punto quedó actualizado");
    if (ok) setReceiving(null);
  }

  if (!mounted) return null;
  const r = data?.request;
  const st = r ? SR_STATUS[r.status] : null;
  const canAttend = Boolean(data?.access.attend && r && (r.status === "pending" || r.status === "preparing"));
  const canCancel = Boolean(data?.access.request && r && (r.status === "pending" || r.status === "preparing"));
  const canReceive = Boolean(data?.access.request && r?.status === "dispatched");
  // Contando «Llegó»: lo abrió esta persona o alguien ya anotó algo (se ve igual en todos los equipos).
  const counting = canReceive && (receiving !== null || Object.keys(counted).length > 0);
  const recvQty = (i: SrItem) => receiving?.[i.id] ?? counted[i.id]?.qty ?? i.qty_approved ?? 0;
  const edited = Object.keys(approved).length > 0;
  // Para enviar deben estar firmados "Preparó" y "Revisó".
  // Lista de chequeo: quien despacha chulea lo empacado; quien recibe, lo que llegó. Lo chuleado sube en el orden en que se chuleó.
  const checkSide: "pack" | "receive" = r && (r.status === "dispatched" || r.status === "received") ? "receive" : "pack";
  const canCheck = Boolean(r && (checkSide === "pack" ? canAttend : canReceive));
  const showChecklist = Boolean(r && r.status !== "rejected" && r.status !== "cancelled");
  const checkWho = r ? (checkSide === "pack" ? `Chulea quien despacha en ${r.to_name}` : r.status === "dispatched" ? `Chulea quien recibe en ${r.from_name}` : "") : "";
  const checked = new Map(checks.filter((c) => c.side === checkSide).map((c) => [c.item_id, c]));
  const doneCount = data ? data.items.filter((i) => checked.has(i.id)).length : 0;
  const sortedItems = data ? [
    ...data.items.filter((i) => checked.has(i.id)).sort((a, b) => checked.get(a.id)!.at.localeCompare(checked.get(b.id)!.at)),
    ...data.items.filter((i) => !checked.has(i.id)),
  ].filter((i) => !onlyPending || !checked.has(i.id)) : [];
  const commentsBy = new Map<string, ItemComment[]>();
  for (const c of comments.list) commentsBy.set(c.item_id, [...(commentsBy.get(c.item_id) ?? []), c]);
  const openCommentItems = new Set(comments.list.filter((c) => !c.resolved_at && c.tag !== "ok" && c.tag !== "note").map((c) => c.item_id));
  const filteredByComments = onlyCommented ? sortedItems.filter((i) => openCommentItems.has(i.id)) : sortedItems;
  const foldText = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const queryWords = foldText(itemQuery.trim()).split(/\s+/).filter(Boolean);
  // Empaque: lo que ya va completo en cajas no se muestra; queda solo en su caja (07/12/2026: «que no se mezclen»).
  // Solo buscando aparece, con su chip de caja, para saber dónde quedó.
  const boxedCount = checkSide === "pack" && data ? data.items.filter((i) => fullyBoxed(pb.dist, i.id)).length : 0;
  const hideBoxed = boxedCount > 0 && !queryWords.length;
  const listed = hideBoxed ? filteredByComments.filter((i) => !fullyBoxed(pb.dist, i.id)) : filteredByComments;
  const shownItems = !queryWords.length ? listed
    : codeOnly ? listed.filter((i) => hasExactCode(i, itemQuery))
    : listed.filter((i) => { const h = foldText(`${i.name} ${i.sku ?? ""}`); return queryWords.every((w) => h.includes(w)); });
  async function toggleCheck(itemId: string) {
    if (!canCheck || !data) return;
    const on = !checked.has(itemId);
    navigator.vibrate?.(on ? 18 : 8);
    // Al instante en pantalla; si la base no lo acepta, se devuelve.
    setChecks((cur) => (on ? [...cur, { item_id: itemId, side: checkSide, by: data.me ?? "Tú", at: new Date().toISOString() }] : cur.filter((c) => !(c.item_id === itemId && c.side === checkSide))));
    const { error: e } = await supabaseBrowser().rpc("erp_sr_item_check", { p_request: data.request.id, p_item: itemId, p_side: checkSide, p_on: on });
    if (e) {
      setChecks((cur) => (on ? cur.filter((c) => !(c.item_id === itemId && c.side === checkSide)) : cur));
      void Swal.fire({ ...swal, icon: "error", title: "No se pudo chulear", text: /Could not find the function|schema cache/i.test(e.message) ? "Ejecuta en Supabase la migración 20261277_pedido_checklist.sql." : srError(e) });
    }
  }

  // Agregar o quitar: quien atiende, o quien pidió mientras nadie lo toma; nunca después de «Revisó».
  const canEditItems = Boolean(data && r && (r.status === "pending" || r.status === "preparing") && (canAttend || (data.access.request && r.status === "pending"))
    && !data.signatures?.some((x) => x.step === "sent" || x.step === "delivered" || x.step === "received"));
  // En camino (venga de un pedido o de un traslado de Inventario), se corrige el traslado y el pedido lo sigue (20261366):
  // quien tiene permiso de traslados antes de «Revisó»; el dueño o un administrador, siempre.
  const reviewedNow = Boolean(data?.signatures?.some((x) => x.step === "sent" || x.step === "delivered" || x.step === "received"));
  const canFix = Boolean(r && r.status === "dispatched" && data?.transfer?.status === "in_transit" && (canEditData || (canVoidTransfer && !reviewedNow)));
  const fixOpen = canFix && fixFor === requestId;
  // Deshacer una anulación: solo dueño o administrador.
  const canUnvoid = Boolean(canEditData && r && (r.status === "cancelled" || r.status === "rejected"));

  // El siguiente paso que te toca, siempre a la mano (abajo en «Productos» y arriba del chat en el celular).
  type NextKey = "packed" | "sent" | "dispatch" | "delivered" | "receive-open" | "receive";
  const signedSteps = new Set((data?.signatures ?? []).map((s) => s.step));
  const totalItems = data?.items.length ?? 0;
  const nextStep: { key: NextKey; label: string; sub?: string; color: string } | null = !data || !r ? null
    : canAttend
      ? !signedSteps.has("packed")
        ? { key: "packed", label: "✍️ Firmar «Preparó»", sub: showChecklist ? `${doneCount}/${totalItems} empacados` : undefined, color: "var(--t-accent)" }
        : !signedSteps.has("sent")
          ? { key: "sent", label: "🔍 Firmar «Revisó»", sub: showChecklist ? `${doneCount}/${totalItems} empacados` : undefined, color: "#8b5cf6" }
          : { key: "dispatch", label: "🚚 Enviar (va en camino)", color: "#0ea5e9" }
      : canReceive
        ? counting
          ? { key: "receive", label: signedSteps.has("received") ? "✅ Confirmar recibido" : "✅ Firmar y confirmar recibido", sub: showChecklist ? `${doneCount}/${totalItems} contados` : undefined, color: "#16a34a" }
          : { key: "receive-open", label: "📥 Confirmar lo que llegó", sub: showChecklist ? `${doneCount}/${totalItems} contados` : undefined, color: "#16a34a" }
        : r.status === "dispatched" && data.access.attend && !signedSteps.has("delivered")
          ? { key: "delivered", label: "🚚 Firmar «En camino»", sub: "Quien lleva la mercancía", color: "#0ea5e9" }
          : null;

  async function runNext() {
    if (!nextStep || busy) return;
    const k = nextStep.key;
    // Si falta chulear algo, se avisa antes de firmar (se puede firmar igual).
    if ((k === "packed" || k === "receive") && showChecklist && doneCount < totalItems) {
      const missing = totalItems - doneCount;
      const res = await Swal.fire({
        ...swal, icon: "question",
        title: `Faltan ${missing} por ${k === "packed" ? "empacar" : "contar"}`,
        text: `${doneCount} de ${totalItems} productos están chuleados.`,
        showDenyButton: true, showCancelButton: true,
        confirmButtonText: k === "packed" ? "Firmar igual" : "Confirmar igual", denyButtonText: "Ver los que faltan", cancelButtonText: "Volver",
        denyButtonColor: "#f59e0b",
      });
      if (res.isDenied) { setOnlyPending(true); setMobileTab("items"); itemsScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" }); return; }
      if (!res.isConfirmed) return;
    }
    if (k === "packed" || k === "sent" || k === "delivered") return setAutoSign(k);
    if (k === "dispatch") return void dispatch();
    if (k === "receive-open") {
      setReceiving({});
      setMobileTab("items");
      return;
    }
    void receive();
  }

  const nextButton = (slim: boolean) => nextStep ? (
    <button type="button" onClick={() => void runNext()} disabled={busy}
      className={`pointer-events-auto flex w-full items-center justify-between gap-3 text-left font-black text-white shadow-[0_12px_30px_-10px_rgba(0,0,0,.55)] transition active:scale-[.98] disabled:opacity-60 ${slim ? "rounded-xl px-3 py-2 text-sm" : "max-w-md rounded-2xl px-4 py-3 text-base"}`}
      style={{ background: `linear-gradient(135deg, ${nextStep.color}, color-mix(in oklab, ${nextStep.color} 70%, #000))` }}>
      <span className="min-w-0">
        <span className={`block ${slim ? "text-[10px]" : "text-[11px]"} font-bold uppercase tracking-wide opacity-80`}>👉 Te toca</span>
        <span className="block truncate">{nextStep.label}</span>
      </span>
      {nextStep.sub ? <span className="shrink-0 rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold tabular-nums">{nextStep.sub}</span> : <span aria-hidden className="shrink-0 text-lg">→</span>}
    </button>
  ) : null;

  const itemsPanel = data && r ? (fixOpen && data.transfer ? (
    <div className="pb-4">
      <TransferFix transferId={data.transfer.id} storeId={r.store_id} fromName={r.to_name ?? ""} toName={r.from_name ?? ""} reviewed={reviewedNow}
        onClose={() => setFixFor(null)} onSaved={() => { setFixFor(null); void load(); onChanged(); }} />
    </div>
  ) : (
    <div className="space-y-3">
      {showChecklist ? (
        <div className="sticky top-0 z-10 rounded-2xl border p-2.5 backdrop-blur sm:p-3" style={{ borderColor: doneCount === data.items.length ? "#22c55e" : "var(--t-card-border)", background: "color-mix(in oklab, var(--t-bg-base) 96%, transparent)", boxShadow: "0 10px 24px -12px rgba(0,0,0,.6)" }}>
          <div className="flex items-center gap-2">
            <ListChecks size={18} style={{ color: doneCount === data.items.length ? "#22c55e" : "var(--t-accent)" }} />
            <p className="min-w-0 flex-1 truncate text-sm font-bold">
              <span className="sm:hidden">{checkSide === "pack" ? "📦 Empaque" : "📥 Llegó"}</span>
              <span className="hidden sm:inline">{checkSide === "pack" ? "📦 Lista de empaque" : "📥 Lista de lo que llegó"}</span> · <span className="tabular-nums" style={{ color: "#22c55e" }}>{doneCount}</span>/{data.items.length}
            </p>
            <button type="button" onClick={() => setOnlyPending((v) => !v)} className="shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold" style={onlyPending ? { background: "var(--t-accent)", color: "#fff", borderColor: "var(--t-accent)" } : { borderColor: "var(--t-card-border)" }}>
              {onlyPending ? `Ver todos` : <><span className="sm:hidden">Faltan {data.items.length - doneCount}</span><span className="hidden sm:inline">Solo faltantes ({data.items.length - doneCount})</span></>}
            </button>
            {openCommentItems.size || onlyCommented ? (
              <button type="button" onClick={() => setOnlyCommented((v) => !v)} title="Productos con comentarios por atender"
                className="shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold"
                style={onlyCommented ? { background: "#f59e0b", color: "#fff", borderColor: "#f59e0b" } : { borderColor: "#f59e0b", color: "#f59e0b" }}>
                💬 {openCommentItems.size}<span className="hidden sm:inline"> por atender</span>
              </button>
            ) : null}
            <button type="button" onClick={() => setSearchOpen((v) => !v)} aria-label="Buscar en el pedido" aria-expanded={searchOpen || Boolean(itemQuery)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border sm:hidden" style={searchOpen || itemQuery ? { borderColor: "var(--t-accent)", color: "var(--t-accent)" } : { borderColor: "var(--t-card-border)" }}>
              <Search size={14} />
            </button>
          </div>
          <label className={`mt-2 ${searchOpen || itemQuery ? "flex" : "hidden"} items-center gap-2 rounded-xl border px-3 py-2 sm:flex`} style={{ borderColor: itemQuery ? "var(--t-accent)" : "var(--t-card-border)", background: "var(--t-card-bg)" }}>
            <Search size={15} style={{ color: "var(--t-muted)" }} />
            <input value={itemQuery} onChange={(e) => setItemQuery(e.target.value)} type="search" enterKeyHint="done"
              onKeyDown={(e) => {
                // Enter no chulea nada (2026-11-27): escribir o pistolear solo filtra; se marca tocando el producto.
                if (e.key === "Enter") e.preventDefault();
                if (e.key === "Escape") setItemQuery("");
              }}
              placeholder="Buscar en este pedido (nombre o referencia)…" data-product-search className="min-w-0 flex-1 bg-transparent text-sm outline-none" style={{ padding: 0, border: 0, minHeight: 0 }} />
            <CodeToggle compact className="h-7" />
            {itemQuery ? (
              <>
                <span className="shrink-0 text-[11px] font-bold tabular-nums" style={{ color: "var(--t-muted)" }}>{shownItems.length}</span>
                <button type="button" onClick={() => setItemQuery("")} className="grid h-6 w-6 shrink-0 place-items-center rounded-full" aria-label="Limpiar búsqueda"><X size={14} /></button>
              </>
            ) : null}
            {data ? <ProductPhotoButton storeId={data.request.store_id} onlyIds={data.items.map((i) => i.product_id)} pickLabel="Buscar" compact className="-mr-2 border-0 px-1.5" onPick={(h) => setItemQuery(photoFilterText(h))} /> : null}
          </label>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full sm:h-2" style={{ background: "var(--t-card-border)" }}>
            <motion.div className="h-full rounded-full" style={{ background: "linear-gradient(90deg,#22c55e,#4ade80)" }} animate={{ width: `${data.items.length ? (doneCount / data.items.length) * 100 : 0}%` }} transition={{ type: "spring", stiffness: 120, damping: 20 }} />
          </div>
          <p className="mt-1.5 hidden text-[11px] sm:block" style={{ color: "var(--t-muted)" }}>
            {doneCount === data.items.length ? "✅ ¡Todo chuleado! Revisa arriba lo que quedó listo." : canCheck ? (checkSide === "pack" ? "Toca el círculo (o el producto) cuando lo tengas empacado: se pone verde y sube." : "Toca el círculo (o el producto) cuando lo cuentes: se pone verde y sube.") : `👀 Solo ver: ${checkWho || "lo chuleado se ve en verde y en orden"}.`}
          </p>
        </div>
      ) : null}
      {showChecklist ? <BoxesPanel ctl={pb} shown={shownItems} /> : null}
      <div className="space-y-2">
        {hideBoxed && shownItems.length ? (
          <p className="flex items-center gap-2 rounded-2xl border border-dashed px-3 py-2 text-[12px] font-bold"
            style={{ borderColor: `color-mix(in oklab, ${BOX_ORANGE} 55%, var(--t-card-border))` }}>
            <Package size={15} className="shrink-0" style={{ color: BOX_ORANGE }} />
            <span className="min-w-0 flex-1">{boxedCount} producto{boxedCount === 1 ? " está" : "s están"} en cajas: {boxedCount === 1 ? "se ve" : "se ven"} tocando su caja, arriba. Aquí queda lo que falta.</span>
          </p>
        ) : null}
        {hideBoxed && !shownItems.length && !onlyPending && !onlyCommented ? <p className="rounded-2xl border p-4 text-center text-sm" style={{ borderColor: "#22c55e" }}>📦✅ Todo está en cajas. Toca una caja arriba para ver lo que tiene.</p> : null}
        {onlyPending && doneCount === data.items.length ? <p className="rounded-2xl border p-4 text-center text-sm" style={{ borderColor: "#22c55e" }}>🎉 No falta nada por chulear.</p> : null}
        {queryWords.length && !shownItems.length ? <p className="rounded-2xl border p-4 text-center text-sm" style={{ borderColor: "var(--t-card-border)", color: "var(--t-muted)" }}>🔎 Ningún producto del pedido coincide con «{itemQuery.trim()}».</p> : null}
        {shownItems.map((i) => {
          const chk = checked.get(i.id);
          const toSend = approved[i.id] ?? i.qty_approved ?? i.qty_requested;
          const short = i.source_now < toSend && isOpen(r.status) && r.status !== "dispatched";
          return (
            <motion.div key={i.id} layout transition={{ type: "spring", stiffness: 380, damping: 32 }}
              onClick={pb.picking ? () => pb.toggle(i.id) : canCheck ? () => void toggleCheck(i.id) : undefined}
              role={pb.picking || canCheck ? "button" : undefined} aria-pressed={pb.picking ? Boolean(pb.selection[i.id]) : canCheck ? Boolean(chk) : undefined}
              className={`flex touch-manipulation items-center gap-2 rounded-2xl border p-2 transition-colors sm:gap-3 sm:p-2.5 ${canCheck || pb.picking ? "cursor-pointer select-none active:scale-[0.99]" : ""}`}
              style={pb.picking && pb.selection[i.id]
                ? { borderColor: BOX_ORANGE, background: `color-mix(in oklab, ${BOX_ORANGE} 12%, transparent)` }
                : chk
                ? { borderColor: "color-mix(in oklab, #22c55e 65%, transparent)", background: "color-mix(in oklab, #22c55e 14%, transparent)" }
                : { borderColor: short ? "color-mix(in oklab, #f59e0b 50%, transparent)" : "var(--t-card-border)" }}>
              {pb.picking ? <PickMark ctl={pb} itemId={i.id} name={i.name} /> : showChecklist ? (
                <button type="button" disabled={!canCheck} onClick={(e) => { e.stopPropagation(); void toggleCheck(i.id); }}
                  aria-label={chk ? `Quitar chulo de ${i.name}` : `Chulear ${i.name}`}
                  className="-m-1.5 grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-full p-1.5 disabled:cursor-default sm:h-12 sm:w-12">
                  <span className="grid h-8 w-8 place-items-center rounded-full border-2 transition sm:h-9 sm:w-9"
                    style={chk ? { background: "#22c55e", borderColor: "#22c55e", color: "#fff" } : { borderColor: canCheck ? "var(--t-accent)" : "var(--t-card-border)", opacity: canCheck ? 1 : 0.5 }}>
                    {chk ? <Check size={20} strokeWidth={3} /> : null}
                  </span>
                </button>
              ) : null}
              {thumbs[i.product_id] ?? i.image_url ? (
                <ZoomableThumb src={(thumbs[i.product_id] ?? i.image_url)!} alt={i.name} className="block h-12 w-12 shrink-0 overflow-hidden rounded-xl sm:h-14 sm:w-14" imgClassName="h-full w-full object-cover" />
              ) : <Thumb src={null} size={48} />}
              <div className="min-w-0 flex-1">
                <ProductName name={i.name} className="text-[13px] font-bold leading-snug sm:text-sm" />
                {/* Celular: existencias en chips cortos (📤 sale · 📥 llega); el nombre completo del punto, en computador. */}
                <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] sm:text-xs" style={{ color: "var(--t-muted)" }}>
                  <span>Pidió <b style={{ color: "var(--t-text)" }}>{i.qty_requested}</b></span>
                  {r.status !== "dispatched" && r.status !== "received" ? (
                    <span className="rounded-md px-1.5 py-px" style={{ background: "color-mix(in oklab, #f59e0b 12%, transparent)" }} title={`Hay en ${r.to_name}`}>
                      📤 <span className="hidden sm:inline">{r.to_name}: </span><b style={{ color: i.source_now > 0 ? "#22c55e" : "#ef4444" }}>{i.source_now}</b>
                    </span>
                  ) : null}
                  <span className="rounded-md px-1.5 py-px" style={{ background: "color-mix(in oklab, #22c55e 12%, transparent)" }} title={`Hay en ${r.from_name}`}>
                    📥 <span className="hidden sm:inline">{r.from_name}: </span><b style={{ color: "var(--t-text)" }}>{i.dest_now}</b>
                  </span>
                  {/* Valor por mayor en la misma línea (antes ocupaba una línea aparte). */}
                  {prices?.get(i.product_id) ? (
                    <span title={`Precio por mayor ${cop(prices.get(i.product_id)!.price2)} c/u`}>
                      · <span className="hidden sm:inline">{cop(prices.get(i.product_id)!.price2)} → </span><b style={{ color: "var(--t-text)" }}>{cop(toSend * prices.get(i.product_id)!.price2)}</b>
                    </span>
                  ) : null}
                </p>
                {i.note ? <p className="truncate text-[11px] font-semibold sm:whitespace-normal" style={{ color: "#a78bfa" }}>{i.note}</p> : null}
                <BoxChips ctl={pb} itemId={i.id} />
                {pb.picking ? <PickQty ctl={pb} itemId={i.id} name={i.name} /> : null}
                {chk ? <p className="truncate text-[11px] font-bold sm:whitespace-normal" style={{ color: "#22c55e" }}>✓ <span className="hidden sm:inline">{checkSide === "pack" ? "Empacado" : "Contado"} · </span>{chk.by ?? "—"} · {new Date(chk.at).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })}</p> : null}
                {i.qty_received !== null ? <p className="text-xs font-semibold" style={{ color: i.qty_received < (i.qty_approved ?? 0) ? "#f59e0b" : "#22c55e" }}>Recibido {i.qty_received} de {i.qty_approved}</p> : null}
                <CommentPreview comments={commentsBy.get(i.id) ?? []} onOpen={() => setCommentItem(i.id)} />
              </div>
              {canAttend ? (
                <label onClick={(e) => e.stopPropagation()} className="text-center text-[10px] font-semibold uppercase" style={{ color: "var(--t-muted)" }}>
                  Enviar
                  <input
                    type="text"
                    inputMode="numeric"
                    value={toSend}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                      const v = Math.min(100000, Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0));
                      setApproved((cur) => ({ ...cur, [i.id]: v }));
                      qtySave.queue(i.id, v);
                    }}
                    onBlur={() => void qtySave.flush()}
                    className="mt-0.5 block h-9 w-13 rounded-lg border text-center text-sm font-black outline-none sm:w-16"
                    style={{ borderColor: short ? "#f59e0b" : "var(--t-card-border)", background: "var(--t-card-bg)", color: "var(--t-text)" }}
                  />
                </label>
              ) : counting ? (
                <label onClick={(e) => e.stopPropagation()} className="text-center text-[10px] font-semibold uppercase" style={{ color: "var(--t-muted)" }}>
                  Llegó
                  <input
                    type="text"
                    inputMode="numeric"
                    value={recvQty(i)}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => {
                      const v = Math.min(1000000, Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0));
                      setReceiving((cur) => ({ ...(cur ?? {}), [i.id]: v }));
                      countSave.queue(i.id, v);
                    }}
                    onBlur={() => void countSave.flush()}
                    className="mt-0.5 block h-9 w-16 rounded-lg border text-center text-sm font-black outline-none"
                    style={{
                      borderColor: recvQty(i) > (i.qty_approved ?? 0) ? "#0ea5e9" : recvQty(i) < (i.qty_approved ?? 0) ? "#f59e0b" : "var(--t-card-border)",
                      background: "var(--t-card-bg)", color: "var(--t-text)",
                    }}
                  />
                  <span className="text-[10px] normal-case">
                    {recvQty(i) > (i.qty_approved ?? 0)
                      ? `+${recvQty(i) - (i.qty_approved ?? 0)} de más`
                      : recvQty(i) < (i.qty_approved ?? 0)
                        ? `faltan ${(i.qty_approved ?? 0) - recvQty(i)}`
                        : `de ${i.qty_approved ?? 0} enviadas`}
                  </span>
                  {counted[i.id]?.by ? <span className="block max-w-16 truncate text-[9px] normal-case" title={`Lo anotó ${counted[i.id]?.by}`}>✍️ {counted[i.id]?.by}</span> : null}
                </label>
              ) : (
                <span className="text-right text-sm font-black tabular-nums">{i.qty_approved ?? i.qty_requested}<span className="block text-[10px] font-normal" style={{ color: "var(--t-muted)" }}>{i.qty_approved !== null ? "enviar" : "pedido"}</span></span>
              )}
              <div className="flex shrink-0 flex-col items-center gap-1.5">
              <CommentButton comments={commentsBy.get(i.id) ?? []} onOpen={() => setCommentItem(i.id)} name={i.name} />
              {canEditItems && data.items.length > 1 ? (
                <button type="button" onClick={(e) => { e.stopPropagation(); void removeItem(i); }} disabled={busy} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border text-red-400 transition hover:bg-red-500/10 disabled:opacity-40" style={{ borderColor: "color-mix(in oklab, #ef4444 35%, transparent)" }} aria-label={`Quitar ${i.name}`} title="Quitar del pedido">
                  <Trash size={14} />
                </button>
              ) : null}
              </div>
            </motion.div>
          );
        })}
      </div>


      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-sm" style={{ borderColor: "var(--t-card-border)" }}>
        <span>
          {data.items.reduce((s, i) => s + (approved[i.id] ?? i.qty_approved ?? i.qty_requested), 0)} und. · {data.items.length} referencias
          {qtySave.state === "saving" ? <span className="ml-1.5 text-xs font-bold" style={{ color: "var(--t-muted)" }}>· 💾 Guardando…</span>
            : qtySave.state === "saved" && !edited ? <span className="ml-1.5 text-xs font-bold" style={{ color: "#22c55e" }}>· ✓ Cantidades guardadas (todos las ven)</span>
            : qtySave.state === "error" ? <span className="ml-1.5 text-xs font-bold" style={{ color: "#ef4444" }}>· ⚠️ No se guardó: {qtySave.error}</span>
            : qtySave.state === "missing" && edited ? <span className="ml-1.5 text-xs font-bold" style={{ color: "#f59e0b" }}>· Toca «Confirmar cantidades» para guardarlas</span> : null}
          {prices ? <> · Valor por mayor <b>{cop(data.items.reduce((s, i) => s + (approved[i.id] ?? i.qty_approved ?? i.qty_requested) * (prices.get(i.product_id)?.price2 ?? 0), 0))}</b></> : null}
        </span>
        <span className="flex flex-wrap gap-1.5">
          {/* Etiquetas de todo el pedido, con los precios del punto que lo recibe (las cantidades se cambian allá). */}
          <a href={`/dashboard/etiquetas?pedido=${r.id}`} title={`Etiquetas de todos los productos con los precios de ${r.from_name}`}
            className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold text-white" style={{ background: "var(--t-accent)" }}>
            🏷️ Imprimir etiquetas
          </a>
        </span>
      </div>

      <RequestSignatures
        data={data}
        onSigned={(step) => {
          if (step === "packed" && canAttend && r.status === "pending") {
            void saveQuantities(true);
            return;
          }
          if (step === "received" && pendingReceive.current) {
            pendingReceive.current = false;
            void receive(true);
            return;
          }
          void load();
          onChanged();
        }}
        onCancel={() => { pendingReceive.current = false; }}
        autoOpen={autoSign}
        onAutoOpenDone={() => setAutoSign(null)}
      />

      {data.transfer ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-sm" style={{ borderColor: "var(--t-card-border)" }}>
          <span className="inline-flex flex-wrap items-center gap-2">
            <Truck size={15} /> Traslado #{data.transfer.number} · {data.transfer.status === "in_transit" ? "en tránsito" : data.transfer.status === "received" ? "recibido" : "anulado"}
            {data.transfer.carrier_name ? <span className="text-xs" style={{ color: "var(--t-muted)" }}>· Lleva: <b className="uppercase">{data.transfer.carrier_name}</b></span> : null}
            {data.transfer.checked_by_name ? <span className="text-xs" style={{ color: "var(--t-muted)" }}>· Revisó: <b className="uppercase">{data.transfer.checked_by_name}</b></span> : null}
          </span>
          <span className="inline-flex flex-wrap items-center gap-2">
            {canFix ? (
              <button type="button" disabled={busy} onClick={() => { setFixFor(requestId); itemsScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" }); }}
                className="rounded-full border px-3 py-1.5 text-xs font-bold transition hover:-translate-y-0.5 disabled:opacity-60" style={{ borderColor: "var(--t-accent)", color: "var(--t-accent)" }}
                title={reviewedNow ? "Dueño o administrador: cambiar cantidades, quitar o agregar productos aunque ya esté revisado" : "Cambiar cantidades, quitar o agregar productos del traslado"}>
                ✏️ Corregir productos
              </button>
            ) : null}
            {data.transfer.track_token ? (
              <a href={`/traslado/${data.transfer.track_token}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold underline" style={{ color: "var(--t-accent)" }}>
                Seguimiento y firmas <ExternalLink size={12} />
              </a>
            ) : null}
          </span>
        </div>
      ) : null}

      {/* Un solo botón para imprimir (07/12/2026): se elige de una vez de qué punto son los precios (el que recibe o
          de donde sale); su nombre sale en la hoja. Allá se cambia el precio 1 a 5, las columnas o se baja en Excel. */}
      <div className="overflow-hidden rounded-2xl shadow-lg" style={{ background: "var(--t-accent)" }}>
        <button type="button" onClick={() => setPrintOpen((v) => !v)} aria-expanded={printOpen}
          className="flex w-full items-center justify-center gap-2 px-4 py-3.5 text-base font-black text-white">
          🖨️ Imprimir lista <span className="text-xs opacity-80">{printOpen ? "▲" : "▼"}</span>
        </button>
        {printOpen ? (
          <div className="grid gap-1.5 p-2 pt-0 sm:grid-cols-2">
            {[
              { id: r.from_point_id, name: r.from_name, tag: "📥 recibe" },
              { id: r.to_point_id, name: r.to_name, tag: "📤 de donde sale" },
            ].map((p) => (
              <a key={p.id} href={`/documento/pedido-interno/${r.id}?punto=${p.id}&precio=2`} target="_blank" rel="noreferrer" onClick={() => setPrintOpen(false)}
                className="rounded-xl px-3 py-2.5 text-left transition hover:-translate-y-0.5" style={{ background: "var(--t-bg-base)", color: "var(--t-text)" }}>
                <span className="block text-sm font-black">Precios de {p.name}</span>
                <span className="block text-[11px] font-semibold" style={{ color: "var(--t-muted)" }}>{p.tag} · el nombre sale en la hoja</span>
              </a>
            ))}
            <a href={`/documento/pedido-interno/${r.id}`} target="_blank" rel="noreferrer" onClick={() => setPrintOpen(false)}
              className="rounded-xl px-3 py-2 text-center text-xs font-bold text-white underline sm:col-span-2">
              Otro punto o precios generales
            </a>
          </div>
        ) : null}
      </div>

      {canEditData && REVERT_INFO[r.status] ? (
        <button type="button" disabled={busy} onClick={() => void revertStep()}
          className="flex items-center justify-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-bold disabled:opacity-60" style={{ borderColor: "#dc2626", color: "#dc2626" }}
          title="Solo dueño y administradores: deshace el último paso, con motivo, y queda en el chat">
          ↩️ Revertir a «{SR_STATUS[REVERT_INFO[r.status]!.to].short}»
        </button>
      ) : null}
      {canUnvoid ? (
        <button type="button" disabled={busy} onClick={() => void unvoid()}
          className="flex items-center justify-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-bold disabled:opacity-60" style={{ borderColor: "#dc2626", color: "#dc2626" }}
          title="Solo dueño y administradores: el pedido vuelve a como estaba, con motivo, y queda en el chat">
          ↩️ Deshacer {r.status === "rejected" ? "rechazo" : "anulación"}
        </button>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {canAttend && r.status === "pending" ? (
          <button type="button" disabled={busy} onClick={() => void saveQuantities(true)} className="rounded-xl border px-4 py-2.5 text-sm font-semibold disabled:opacity-60" style={{ borderColor: "#f59e0b", color: "#f59e0b" }}
            title="No hace falta: al firmar «Preparó» el pedido queda tomado solo">
            🧑‍🔧 Solo tomar (sin firmar)
          </button>
        ) : null}
        {canAttend && r.status === "preparing" && edited ? (
          <button type="button" disabled={busy} onClick={() => void saveQuantities()} className="rounded-xl border px-4 py-2.5 text-sm font-semibold" style={{ borderColor: "var(--t-card-border)" }}>
            💾 Confirmar cantidades
          </button>
        ) : null}
        {/* Enviar y confirmar lo recibido van en el botón «👉 Te toca» de abajo (antes estaban repetidos aquí). */}
        {counting ? (
          <button type="button" disabled={busy} onClick={() => void cancelCount()} className="rounded-xl border px-4 py-2.5 text-sm font-semibold" style={{ borderColor: "var(--t-card-border)" }}>Cancelar conteo</button>
        ) : null}
        {canAttend ? (
          <button type="button" disabled={busy} onClick={() => void close("reject")} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-semibold text-red-400" style={{ borderColor: "color-mix(in oklab, #ef4444 40%, transparent)" }}>
            <Ban size={14} /> Rechazar
          </button>
        ) : null}
        {r.status === "dispatched" && data.transfer?.status === "in_transit" && canVoidTransfer ? (
          <button type="button" disabled={busy} onClick={() => void voidTransfer()} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-semibold text-red-400" style={{ borderColor: "color-mix(in oklab, #ef4444 40%, transparent)" }}>
            <Ban size={14} /> Anular pedido y traslado
          </button>
        ) : null}
        {canCancel ? (
          <button type="button" disabled={busy} onClick={() => void close("cancel")} className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-semibold text-red-400" style={{ borderColor: "color-mix(in oklab, #ef4444 40%, transparent)" }}>
            <Ban size={14} /> Cancelar pedido
          </button>
        ) : null}
      </div>
      {counting && (countSave.state === "missing" || countSave.state === "error") ? (
        <p className="rounded-xl border px-3 py-2 text-xs font-bold" style={{ borderColor: "#f59e0b", color: "#f59e0b" }}>
          {countSave.state === "missing" ? "⚠️ Falta correr en Supabase la migración 20261364_pedido_conteo_en_vivo.sql: lo que escribes en «Llegó» solo se ve en este equipo." : `⚠️ No se guardó lo contado: ${countSave.error ?? "revisa la conexión"}. Se vuelve a intentar al escribir.`}
        </p>
      ) : null}
      {counting ? <p className="text-xs" style={{ color: "var(--t-muted)" }}>Lo que escribes en «Llegó» se guarda solo y lo ven todos al instante. Escribe lo que realmente llegó (puede ser menos o más de lo enviado). Si falta, vuelve a {r.to_name}; si llegó de más, se descuenta de {r.to_name}. Si llegó un producto que no venía, toca «📦 Llegó algo más». Todo queda en el chat y el kardex.</p> : null}

      {/* Barra flotante: el siguiente paso que te toca y, debajo, subir, agregar otro producto o bajar a las firmas. */}
      <div className="pointer-events-none sticky bottom-0 z-20 -mx-1 pb-1 pt-2">
      {pb.picking ? <PickBar ctl={pb} /> : (<>
      {nextStep ? <div className="mb-2 flex justify-center px-1">{nextButton(false)}</div> : null}
      <div className="flex items-center justify-center gap-2">
        <button type="button" onClick={() => itemsScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })} aria-label="Subir al inicio" title="Subir al inicio"
          className="pointer-events-auto grid h-11 w-11 shrink-0 place-items-center rounded-full border shadow-lg backdrop-blur transition hover:-translate-y-0.5"
          style={{ borderColor: "var(--t-card-border)", background: "color-mix(in oklab, var(--t-bg-base) 88%, transparent)" }}>
          <ArrowUp size={18} />
        </button>
        {canEditItems ? (
          <button type="button" onClick={() => setItemPick("add")} disabled={busy}
            className="pointer-events-auto inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-black text-white shadow-[0_10px_28px_-8px_var(--t-accent)] transition hover:-translate-y-0.5 active:scale-95 disabled:opacity-50"
            style={{ background: "linear-gradient(135deg, var(--t-accent), var(--t-accent2, var(--t-accent)))" }}>
            <PackagePlus size={18} /> <span className="sm:hidden">Agregar</span><span className="hidden sm:inline">{canAttend ? "Agregar producto al envío" : "Agregar producto al pedido"}</span>
          </button>
        ) : canReceive && data.transfer?.status === "in_transit" ? (
          <button type="button" onClick={() => setItemPick("extra")} disabled={busy} title="Anota un producto que llegó y no venía en el envío: queda en el chat para revisarlo"
            className="pointer-events-auto inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-black shadow-lg backdrop-blur transition hover:-translate-y-0.5 active:scale-95 disabled:opacity-50"
            style={{ borderColor: "color-mix(in oklab, #f59e0b 55%, var(--t-card-border))", color: "#d97706", background: "color-mix(in oklab, var(--t-bg-base) 90%, transparent)" }}>
            <PackagePlus size={18} /> Llegó algo más
          </button>
        ) : null}
        <button type="button" onClick={() => { const el = itemsScrollRef.current; el?.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); }} aria-label="Bajar al final (firmas y botones)" title="Bajar al final: firmas y botones"
          className="pointer-events-auto grid h-11 w-11 shrink-0 place-items-center rounded-full border shadow-lg backdrop-blur transition hover:translate-y-0.5"
          style={{ borderColor: "var(--t-card-border)", background: "color-mix(in oklab, var(--t-bg-base) 88%, transparent)" }}>
          <ArrowDown size={18} />
        </button>
        {showChecklist ? <PickFab ctl={pb} /> : null}
      </div>
      </>)}
      </div>
    </div>
  )) : null;

  const chatPanel = data && r ? (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onDragOver={(e) => { if (data.access.chat && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { if (!data.access.chat) return; e.preventDefault(); setDragging(false); void addFiles(e.dataTransfer.files); }}
    >
      {nextStep ? <div className="mb-1.5 md:hidden">{nextButton(true)}</div> : null}
      {dragging ? (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-2xl border-2 border-dashed text-sm font-bold" style={{ borderColor: "var(--t-accent)", background: "color-mix(in oklab, var(--t-bg-base) 80%, transparent)", color: "var(--t-accent)" }}>
          Suelta aquí fotos, videos o audios
        </div>
      ) : null}
      <div className="hidden items-center gap-1.5 pb-1 md:flex">
        <button type="button" onClick={() => kit.setSearching(!kit.searching)} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold" style={{ borderColor: "var(--t-card-border)" }}><Search size={12} /> Buscar</button>
        <button type="button" onClick={async () => { if (requestId && (await muteChat("sr", requestId, ex?.muted_until ?? null))) void kit.reload(); }} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold" style={{ borderColor: "var(--t-card-border)", color: ex?.muted_until ? "#f59e0b" : undefined }}>
          <BellOff size={12} /> {ex?.muted_until ? "Silenciado" : "Silenciar"}
        </button>
        <span className="ml-auto truncate text-[10px]" style={{ color: "var(--t-muted)" }}>Mantén presionado un mensaje para más opciones</span>
      </div>
      {kit.searching ? <div className="-mx-1 overflow-hidden rounded-xl border" style={{ borderColor: "var(--t-card-border)" }}><ChatSearchBar q={kit.query} setQ={kit.setQuery} msgs={chatMsgs.filter((m) => m.kind === "message")} onJump={kit.jump} onClose={() => { kit.setSearching(false); kit.setQuery(""); }} /></div> : null}
      {ex?.pinned.length ? <div className="-mx-1 mt-1 overflow-hidden rounded-xl border" style={{ borderColor: "var(--t-card-border)" }}><PinnedBar pinned={ex.pinned} onJump={kit.jump} /></div> : null}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden overscroll-contain px-1 py-2 md:px-8">
        {data.messages.map((m) => (m.kind === "system"
          ? <SystemLine key={m.id} m={m} extra={ex?.msgs[m.id]} me={ex?.me ?? null} onCallBack={(video, to) => { if (requestId) startCall(requestId, video, to); }} />
          : <ChatBubble key={m.id} m={m} subtitle={m.point_name} showName files={media[m.id] ?? []} extra={ex?.msgs[m.id]} readers={ex?.reads ?? null} total={null}
              products={kit.products} query={kit.searching ? kit.query : ""} flash={kit.flash === m.id} canPin={Boolean(ex?.can_pin) && Boolean(data.access.chat)} canPost={Boolean(data.access.chat)}
              onAction={(a, x) => void kit.onAction(a, x)} onReact={(x, e) => void kit.onReact(x, e)} onJump={kit.jump} />))}
        <AnimatePresence>
          {typing ? (
            <motion.p key="typing" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="px-2 text-xs italic" style={{ color: "var(--t-muted)" }}>
              {typing} está escribiendo<span className="animate-pulse">…</span>
            </motion.p>
          ) : null}
        </AnimatePresence>
        <div ref={chatEnd} />
      </div>
      {data.access.chat ? (
        <div className="border-t pt-2" style={{ borderColor: "var(--t-card-border)" }}>
          {kit.edit ? <ComposerBanner mode="edit" m={kit.edit} onCancel={kit.cancelCompose} /> : kit.reply ? <ComposerBanner mode="reply" m={kit.reply} onCancel={kit.cancelCompose} /> : null}
          <MentionSuggestions text={text} people={srPeople} onPick={(v) => { setText(v); document.getElementById("composer-sr")?.focus(); }} />
          {pending.length ? (
            <div className="mb-2 flex gap-2 overflow-x-auto pb-1">
              {pending.map((p) => (
                <div key={p.id} className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border" style={{ borderColor: "var(--t-card-border)", background: "var(--t-card-bg)" }}>
                  {p.type === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.preview} alt="" className="h-full w-full object-cover" />
                  ) : p.type === "video" ? (
                    <video src={p.preview} muted playsInline className="h-full w-full object-cover" />
                  ) : (
                    <span className="grid h-full w-full place-items-center text-2xl">🎤</span>
                  )}
                  {p.duration ? <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white">{clock(p.duration)}</span> : null}
                  {sending ? (
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-black/30"><span className="block h-full bg-emerald-400 transition-all" style={{ width: `${Math.round(p.progress * 100)}%` }} /></span>
                  ) : (
                    <button type="button" onClick={() => removePending(p.id)} className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/60 text-white" aria-label="Quitar"><X size={13} /></button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className={`mb-1.5 gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] md:mb-2 md:pb-1 ${text.trim() ? "hidden md:flex" : "flex"}`}>
              {(data.access.attend && !data.access.request ? QUICK.attend : data.access.request && !data.access.attend ? QUICK.request : [...QUICK.attend.slice(0, 2), ...QUICK.request.slice(0, 2)]).map((qr) => (
                <button key={qr} type="button" disabled={sending} onClick={() => void send(qr)} className="shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition hover:-translate-y-0.5 md:px-3 md:py-1 md:text-xs" style={{ borderColor: "var(--t-card-border)" }}>
                  {qr}
                </button>
              ))}
            </div>
          )}
          {recorder.state === "recording" ? (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void recorder.stop(true)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border text-red-400" style={{ borderColor: "var(--t-card-border)" }} aria-label="Cancelar audio"><Trash2 size={17} /></button>
              <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-2xl border px-3" style={{ borderColor: "color-mix(in oklab, #ef4444 50%, transparent)", background: "var(--t-card-bg)" }}>
                <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-red-500" />
                <span className="w-10 shrink-0 font-mono text-xs tabular-nums">{clock(recorder.elapsed)}</span>
                <span className="flex h-6 min-w-0 flex-1 items-center gap-[2px] overflow-hidden">
                  {recorder.levels.map((v, i) => <span key={i} className="w-[3px] shrink-0 rounded-full bg-red-400" style={{ height: `${Math.max(12, v * 100)}%` }} />)}
                </span>
              </div>
              <button type="button" onClick={() => void sendVoice()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white" style={{ background: "var(--t-accent)" }} aria-label="Enviar audio"><Send size={17} /></button>
            </div>
          ) : (
            <div className="flex items-end gap-2">
              <div className="relative">
                <button type="button" disabled={sending} onClick={() => setAttachMenu((v) => !v)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border transition hover:-translate-y-0.5 disabled:opacity-40" style={{ borderColor: "var(--t-card-border)" }} aria-label="Adjuntar">
                  <Paperclip size={17} />
                </button>
                <AnimatePresence>
                  {attachMenu ? (
                    <motion.div initial={{ opacity: 0, y: 8, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }} className="absolute bottom-12 left-0 z-30 w-52 overflow-hidden rounded-2xl border p-1 shadow-xl" style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)" }}>
                      <button type="button" onClick={() => { setAttachMenu(false); galleryInput.current?.click(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-[color:var(--t-card-bg)]"><ImageIcon size={17} className="text-brand" /> Fotos o videos</button>
                      <button type="button" onClick={() => { setAttachMenu(false); cameraInput.current?.click(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-[color:var(--t-card-bg)]"><Camera size={17} className="text-brand" /> Cámara</button>
                      <button type="button" onClick={() => { setAttachMenu(false); audioInput.current?.click(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-[color:var(--t-card-bg)]"><Music size={17} className="text-amber-400" /> Archivo de audio</button>
                      <button type="button" onClick={() => { setAttachMenu(false); setProductPick(true); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold hover:bg-[color:var(--t-card-bg)]"><Package size={17} className="text-emerald-400" /> Producto (con existencias)</button>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
                <input ref={galleryInput} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
                <input ref={cameraInput} type="file" accept="image/*,video/*" capture="environment" hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
                <input ref={audioInput} type="file" accept="audio/*" hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
              </div>
              <span className="hidden md:contents"><EmojiButton targetId="composer-sr" value={text} onChange={setText} disabled={sending} /></span>
              <textarea
                id="composer-sr"
                value={text}
                onChange={(e) => { setText(e.target.value); announceTyping(); }}
                onPaste={(e) => {
                  const files = [...e.clipboardData.files].filter((f) => kindOf(f));
                  if (files.length) { e.preventDefault(); void addFiles(files); }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                  if (e.key === "Escape") kit.cancelCompose();
                }}
                rows={1}
                placeholder={kit.edit ? "Corrige el mensaje…" : pending.length ? "Agrega un texto (opcional)…" : "Mensaje… (@ menciona)"}
                className="max-h-32 min-h-11 flex-1 resize-none rounded-2xl border px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/25"
                style={{ borderColor: "var(--t-card-border)", background: "var(--t-card-bg)", color: "var(--t-text)" }}
              />
              {text.trim() || pending.length ? (
                <button type="button" onClick={() => void send()} disabled={sending} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white transition disabled:opacity-40" style={{ background: "var(--t-accent)" }} aria-label="Enviar">
                  {sending ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
                </button>
              ) : (
                <button type="button" onClick={() => void startVoice()} disabled={sending} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white transition hover:scale-105 disabled:opacity-40" style={{ background: "var(--t-accent)" }} aria-label="Grabar audio">
                  <Mic size={18} />
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="flex items-center justify-center gap-2 rounded-2xl border px-3 py-2.5 text-xs" style={{ borderColor: "var(--t-card-border)", color: "var(--t-muted)" }}>
          <Lock size={13} /> {isOpen(r.status) ? "Solo lectura para tu usuario." : "Conversación cerrada: el pedido terminó."}
        </p>
      )}
    </div>
  ) : null;

  return createPortal(
    <AnimatePresence>
      {requestId ? (
        <motion.div key="sr-room" className="fixed inset-0 z-120 flex justify-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <button type="button" aria-label="Cerrar" className="absolute inset-0 cursor-default bg-black/55 backdrop-blur-[3px]" onClick={onClose} />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="Pedido interno"
            className="relative flex h-dvh w-full max-w-5xl flex-col border-l shadow-[0_0_80px_rgba(0,0,0,0.45)]"
            style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)", color: "var(--t-text)" }}
            initial={{ x: 60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 60, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
          >
            <header className="border-b px-3 py-2 sm:px-5 sm:py-4" style={{ borderColor: "var(--t-card-border)" }}>
              <div className="flex items-center justify-between gap-2 sm:gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <p className="flex shrink-0 items-center gap-1.5 text-[11px] font-black uppercase tracking-wider sm:gap-2 sm:text-xs sm:tracking-widest" style={{ color: "var(--t-accent)" }}>
                    <span className="sm:hidden">#{r ? r.number : ""}</span><span className="hidden sm:inline">Pedido interno {r ? `#${r.number}` : ""}</span>
                    {r?.priority === "urgent" ? <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] text-white" title="Urgente">⚡<span className="hidden sm:inline"> Urgente</span></span> : null}
                  </p>
                  {/* Celular: la ruta en la misma fila, cortada; al tocar se ve todo. */}
                  {r ? (
                    <button type="button" onClick={() => setHeadOpen((v) => !v)} className="min-w-0 flex-1 truncate text-left text-[11px] font-bold sm:hidden" aria-expanded={headOpen}>
                      <span style={{ color: "#fbbf24" }}>{r.to_name}</span> <span style={{ color: "var(--t-muted)" }}>→</span> <span style={{ color: "#4ade80" }}>{r.from_name}</span>
                    </button>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                  {data && r && data.access.chat && isOpen(r.status) ? (
                    <>
                      <button type="button" onClick={() => setCallPick({ video: false })} className="grid h-8 w-8 place-items-center rounded-full text-white shadow sm:hidden" style={{ background: "#16a34a" }} aria-label="Llamar"><Phone size={15} /></button>
                      {/* Celular: avisos, chat aparte, videollamada, buscar y silenciar en ⋯ */}
                      <details className="relative sm:hidden">
                        <summary className="grid h-8 w-8 cursor-pointer list-none place-items-center rounded-full border text-base font-black [&::-webkit-details-marker]:hidden" style={{ borderColor: "var(--t-card-border)" }} aria-label="Más opciones">⋯</summary>
                        <div className="absolute right-0 top-10 z-40 w-52 overflow-hidden rounded-2xl border p-1 shadow-xl" style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)" }}
                          onClick={(e) => { (e.currentTarget.parentElement as HTMLDetailsElement).open = false; }}>
                          {canEditData ? <button type="button" onClick={() => setEditOpen(true)} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold">✏️ Cambiar datos</button> : null}
                          <button type="button" onClick={() => setCallPick({ video: true })} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold"><Video size={16} /> Videollamada</button>
                          <button type="button" onClick={() => { setMobileTab("chat"); kit.setSearching(true); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold"><Search size={16} /> Buscar en el chat</button>
                          <button type="button" onClick={async () => { if (requestId && (await muteChat("sr", requestId, ex?.muted_until ?? null))) void kit.reload(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold"><BellOff size={16} /> {ex?.muted_until ? "Quitar silencio" : "Silenciar"}</button>
                          <button type="button" onClick={() => setPeoplePick("notify")} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold"><Bell size={16} /> A quién le llegan avisos</button>
                          <button type="button" onClick={() => setPeoplePick("chat")} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold"><MessageCircle size={16} /> Chat aparte</button>
                        </div>
                      </details>
                      <span className="hidden items-center gap-1.5 sm:flex">
                      <button type="button" onClick={() => setPeoplePick("notify")} className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition hover:-translate-y-0.5" style={{ borderColor: "var(--t-card-border)" }} aria-label="Avisos" title="A quién le llegan los avisos de este chat"><Bell size={16} /><span className="hidden sm:inline">Avisos</span></button>
                      <button type="button" onClick={() => setPeoplePick("chat")} className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition hover:-translate-y-0.5" style={{ borderColor: "var(--t-card-border)" }} aria-label="Chat aparte" title="Abrir un chat o grupo aparte"><MessageCircle size={16} /><span className="hidden sm:inline">Chat aparte</span></button>
                      <button type="button" onClick={() => setCallPick({ video: false })} className="grid h-9 w-9 place-items-center rounded-full text-white shadow transition hover:-translate-y-0.5" style={{ background: "#16a34a" }} aria-label="Llamar" title="Llamar al otro punto"><Phone size={16} /></button>
                      <button type="button" onClick={() => setCallPick({ video: true })} className="grid h-9 w-9 place-items-center rounded-full text-white shadow transition hover:-translate-y-0.5" style={{ background: "var(--t-accent)" }} aria-label="Videollamada" title="Videollamada con el otro punto"><Video size={16} /></button>
                      </span>
                    </>
                  ) : null}
                  <button type="button" onClick={onClose} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border transition hover:rotate-90 sm:h-10 sm:w-10" style={{ borderColor: "var(--t-card-border)" }} aria-label="Cerrar">
                    <X size={16} />
                  </button>
                </div>
              </div>
              {/* Ruta a todo lo ancho (en celular los botones ya no la aprietan). */}
              {r ? (
                <h3 role="button" tabIndex={0} aria-expanded={headOpen} onClick={() => setHeadOpen((v) => !v)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setHeadOpen((v) => !v); } }}
                  className={`${headOpen ? "block" : "hidden"} mt-1 cursor-pointer sm:block text-[11px] font-bold leading-snug sm:mt-1.5 sm:cursor-default sm:whitespace-normal sm:text-lg sm:font-black ${headOpen ? "leading-relaxed" : "truncate"}`} title={headOpen ? "Toca para resumir" : "Toca para ver completo"}>
                  <span className="rounded-md px-1 py-px sm:rounded-lg sm:px-1.5 sm:py-0.5" style={{ background: "color-mix(in oklab, #f59e0b 14%, transparent)", color: "#fbbf24" }}>📤 {r.to_name}</span>
                  <ArrowRight size={12} className="mx-0.5 inline align-middle sm:mx-1" style={{ color: "var(--t-muted)" }} />
                  <span className="rounded-md px-1 py-px sm:rounded-lg sm:px-1.5 sm:py-0.5" style={{ background: "color-mix(in oklab, #22c55e 14%, transparent)", color: "#4ade80", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }}>📥 {r.from_name}</span>
                </h3>
              ) : <div className="mt-1 h-6 w-56 animate-pulse rounded" style={{ background: "var(--t-card-bg)" }} />}
              {r ? (
                <p onClick={() => setHeadOpen((v) => !v)} className={`${headOpen ? "block" : "hidden"} mt-0.5 cursor-pointer sm:block text-[10px] sm:mt-1 sm:cursor-default sm:whitespace-normal sm:text-xs ${headOpen ? "" : "truncate"}`} style={{ color: "var(--t-muted)" }}>
                  Pidió <b style={{ color: "var(--t-text)" }}>{r.requested_by_name ?? "—"}</b> · {timeAgo(r.created_at)}{r.handled_by_name ? <> · Atiende <b style={{ color: "var(--t-text)" }}>{r.handled_by_name}</b></> : null}{r.needed_by ? ` · Para el ${new Date(`${r.needed_by}T12:00:00`).toLocaleDateString("es-CO")}` : ""}
                  {canEditData && isOpen(r.status) ? (
                    <button type="button" onClick={(e) => { e.stopPropagation(); setEditOpen(true); }} title="Cambiar de dónde sale, para dónde va, quién lo pidió, prioridad, fecha o nota"
                      className="ml-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 align-middle text-[10px] font-bold transition hover:-translate-y-0.5 sm:text-[11px]" style={{ borderColor: "var(--t-card-border)", color: "var(--t-text)" }}>
                      ✏️ Cambiar datos
                    </button>
                  ) : null}
                </p>
              ) : null}
              {r && st ? (
                st.step >= 0 ? (
                  <div className="mt-1.5 grid grid-cols-4 gap-1 sm:mt-3 sm:gap-1.5" onClick={() => setHeadOpen((v) => !v)} title={st.label}>
                    {SR_STEPS.map((s, idx) => {
                      const meta = SR_STATUS[s];
                      const done = idx <= st.step;
                      return (
                        <div key={s} className="min-w-0">
                          <div className="h-1.5 overflow-hidden rounded-full" style={{ background: "var(--t-card-border)" }}>
                            <motion.div className="h-full rounded-full" initial={{ width: 0 }} animate={{ width: done ? "100%" : "0%" }} transition={{ duration: 0.5, delay: idx * 0.08 }} style={{ background: meta.color }} />
                          </div>
                          <p className={`${headOpen ? "block" : "hidden"} mt-1 truncate text-[11px] font-semibold sm:block`} style={{ color: done ? meta.color : "var(--t-muted)" }}>{meta.icon} {meta.short}</p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-3 rounded-xl px-3 py-2 text-sm font-semibold" style={{ background: `color-mix(in oklab, ${st.color} 14%, transparent)`, color: st.color }}>
                    {st.icon} {st.label}{r.close_reason ? `: ${r.close_reason}` : ""}
                  </p>
                )
              ) : null}
            </header>

            {error ? <p className="m-5 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">{error}</p> : null}

            {data ? (
              <>
                <div className="flex gap-1 border-b px-2 py-1 md:hidden" style={{ borderColor: "var(--t-card-border)" }}>
                  {([["chat", `💬 Chat (${data.messages.filter((m) => m.kind === "message").length})`], ["items", `📦 Productos (${data.items.length})`]] as const).map(([k, l]) => (
                    <button key={k} type="button" onClick={() => setMobileTab(k)} className="flex-1 rounded-full px-3 py-1 text-xs font-bold" style={mobileTab === k ? { background: "var(--t-accent)", color: "#fff" } : { color: "var(--t-muted)" }}>
                      {l}
                    </button>
                  ))}
                </div>
                <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
                  <div ref={itemsScrollRef} className={`min-h-0 overflow-y-auto overscroll-contain p-4 pb-0 md:block md:border-r ${mobileTab === "items" ? "block" : "hidden"}`} style={{ borderColor: "var(--t-card-border)" }}>
                    {itemsPanel}
                  </div>
                  <div className={`min-h-0 flex-col px-2 pb-2 pt-1 md:flex md:p-3 ${mobileTab === "chat" ? "flex" : "hidden"}`}>
                    <p className="mb-1 hidden items-center gap-2 px-1 text-xs font-bold uppercase tracking-wide md:flex" style={{ color: "var(--t-muted)" }}>
                      <MessageCircle size={13} /> Conversación del pedido
                    </p>
                    {chatPanel}
                  </div>
                </div>
              </>
            ) : !error ? (
              <div className="m-5 h-64 animate-pulse rounded-3xl" style={{ background: "var(--t-card-bg)" }} />
            ) : null}
            {data ? <ProductSearchModal open={Boolean(itemPick)} onClose={() => setItemPick(false)} storeId={data.request.store_id} warehouseId={data.request.to_point_id}
              title={itemPick === "extra" ? "📦 ¿Qué llegó que no venía en el envío?" : canAttend ? `Agregar al envío desde ${data.request.to_name}` : "Agregar al pedido"} stockLabel={(h) => `En ${data.request.to_name}: ${h.wh_qty}`}
              onPick={(p) => void (itemPick === "extra" ? receiveExtra(p) : addItem(p))}
              onScanAdd={tandaMode ? tandaAdd : undefined}
              tanda={tandaMode ? {
                lines: tandaLines,
                onQty: (id, qty) => editTanda((ls) => ls.map((l) => (l.id === id ? { ...l, qty: Math.max(1, Math.min(100000, qty)) } : l))),
                onRemove: (id) => editTanda((ls) => ls.filter((l) => l.id !== id)),
                onClear: () => setTandaSt(null),
                confirmLabel: (n, u) => `${tandaMode === "extra" ? "Anotar lo que llegó" : canAttend ? "Agregar al envío" : "Agregar al pedido"}: ${n} producto${n === 1 ? "" : "s"} · ${u} und.`,
                busy: tandaBusy,
                onConfirm: () => void tandaConfirm(),
              } : undefined} /> : null}
            {data ? (() => {
              const it = commentItem ? data.items.find((x) => x.id === commentItem) ?? null : null;
              return (
                <ItemCommentsSheet key={commentItem ?? "none"}
                  item={it ? { id: it.id, name: it.name, image_url: thumbs[it.product_id] ?? it.image_url ?? null, qty: approved[it.id] ?? it.qty_approved ?? it.qty_requested } : null}
                  comments={it ? comments.list.filter((c) => c.item_id === it.id) : []}
                  requestId={data.request.id}
                  onClose={() => setCommentItem(null)}
                  onChanged={() => { comments.reload(); void load(); }}
                  onAddMore={it && canEditItems ? (qty) => addMoreUnits(it.product_id, qty) : undefined}
                />
              );
            })() : null}
            {data ? <ProductSearchModal open={productPick} onClose={() => setProductPick(false)} storeId={data.request.store_id} title="Enviar un producto al chat" onPick={(p) => { setProductPick(false); void kit.sendProduct(p.id); }} /> : null}
            {data ? <ForwardDialog open={Boolean(kit.forward)} storeId={data.request.store_id} onClose={() => kit.setForward(null)} onSend={kit.sendForward} /> : null}
            {canEditData && editOpen ? (
              <EditRequestSheet requestId={requestId} number={r?.number ?? null} open={editOpen} onClose={() => setEditOpen(false)}
                onSaved={() => { void load(); onChanged(); }} />
            ) : null}
            <CallPicker open={Boolean(callPick)} video={Boolean(callPick?.video)} title={r ? `Pedido interno #${r.number} · ${r.to_name} ↔ ${r.from_name}` : "Pedido interno"}
              load={loadCandidates} onCall={(to) => { if (requestId && callPick) startCall(requestId, callPick.video, to); }} onClose={() => setCallPick(null)} />
            <PeoplePicker open={peoplePick === "notify"} icon={<Bell size={17} />} color="#f59e0b" heading="Avisos de este chat" title={r ? `Pedido #${r.number} · ${r.to_name} ↔ ${r.from_name}` : "Pedido interno"}
              note="Los mensajes solo suenan y llegan al celular de las personas marcadas. Sin marcar a nadie vuelve al automático: los involucrados."
              load={loadPeople} initial={pickSelected} emptyLabel="Volver al automático (involucrados)"
              confirmLabel={(p) => `Avisar solo a ${p.length === 1 ? p[0].name : `${p.length} personas`}`}
              onConfirm={async (ids) => {
                if (!requestId) return false;
                const { error: e } = await supabaseBrowser().rpc("erp_sr_notify_set", { p_request: requestId, p_users: ids });
                if (e) { void Swal.fire({ ...swal, icon: "error", title: "No se guardó", text: e.message }); return false; }
                void Swal.fire({ ...swal, toast: true, position: "top-end", timer: 2500, showConfirmButton: false, icon: "success", title: ids.length ? "Listo, solo a los escogidos" : "Avisos automáticos" });
                return true;
              }} onClose={() => setPeoplePick(null)} />
            <PeoplePicker open={peoplePick === "chat"} icon={<MessageCircle size={17} />} color="var(--t-accent)" heading="Chat aparte" title={r ? `Pedido #${r.number} · ${r.to_name} ↔ ${r.from_name}` : "Pedido interno"}
              note="Una persona abre un chat directo; varias, un grupo. Queda en «Mensajes»."
              load={loadOthers} initial={pickInvolved}
              confirmLabel={(p) => (p.length === 1 ? `Chatear con ${p[0].name}` : `Crear grupo con ${p.length} personas`)}
              onConfirm={async (ids) => {
                if (!data) return false;
                const store = data.request.store_id;
                const res = ids.length === 1
                  ? await supabaseBrowser().rpc("erp_dm_open", { p_store: store, p_user: ids[0] })
                  : await supabaseBrowser().rpc("erp_dm_group_create", { p_store: store, p_title: `Pedido #${data.request.number} · ${r?.to_name ?? ""} ↔ ${r?.from_name ?? ""}`, p_users: ids });
                if (res.error) { void Swal.fire({ ...swal, icon: "error", title: "No se abrió el chat", text: res.error.message }); return false; }
                onClose();
                router.push(`/dashboard/mensajes?chat=${(res.data as { id: string }).id}`);
                return true;
              }} onClose={() => setPeoplePick(null)} />
          </motion.aside>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
