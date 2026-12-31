"use client";

import { WithDv, docWithDv } from "@/app/dashboard/nit";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Swal from "@/lib/swal";
import { supabaseBrowser } from "@/lib/supabase/client";
import { getDashboardStore, hasStorePermission, type DashboardStore } from "@/lib/store-utils";
import nextDynamic from "next/dynamic";
import { preloadWhenIdle } from "@/lib/idle-preload";
import { errorText as fiscalErrorText, fiscalApi, newIdempotencyKey } from "@/lib/fiscal/client";
import type { PointReadiness } from "@/lib/fiscal/types";
import { getStoreDataSchemaErrorMessage } from "@/lib/store-schema-errors";
import { PhotoSearchButton } from "../PhotoSearchControls";
import { useListVoice, type ListVoiceAdapter } from "@/lib/voice/useListVoice";
import { QtyPicker } from "./QtyPicker";
import { useErpFinderSource } from "../useErpFinder";
import { PosDocuments, type PosDocument } from "./PosDocuments";
import { matchesSearch, smartFilter } from "@/lib/search";
import { hasExactCode, useCodeSearch } from "@/lib/products/code-search";
import { CodeToggle } from "@/components/products/CodeToggle";
import { CreditMeter } from "../clientes/CreditMeter";
import { FULL_COLUMNS, creditBlockReason, normalizeThird, type CreditState, type ThirdParty } from "../clientes/terceros";
import { OfflineDrafts } from "./OfflineDrafts";
import { OfflineReadiness } from "./OfflineReadiness";
import { PRACTICE_PRINT_EVENT } from "@/lib/pos/drill";
import { clearPracticeDrafts, getDrafts, removeDraft, saveDraft, subscribeDrafts, type PosDraft, type PosDraftFiscal, type PosDraftKind } from "@/lib/pos/drafts";
import { resolveOfflineIssue, setSyncSkip } from "@/lib/pos/sync";
import { availableNumbers, giveBackContingencyNumber, loadContingency, refreshContingency, takeContingencyNumber, type ContingencyPool } from "@/lib/pos/contingency";
import { offlineReceiptHtml, printOfflineReceipt, ticketFromDraft } from "@/lib/pos/offline-receipt";
import { getPrinterSettings, isDirect } from "@/lib/print/settings";
import { printLocalTicket, printOrderDirect, reportPrintFailure, reprintOrder } from "@/lib/print/print-order";
import { PrinterChip } from "@/components/print/PrinterSetup";
import { deviceId } from "@/lib/offline/device";
import { storedSessionUser } from "@/lib/supabase/offline-session";
import { canReachData, isNetworkError, reportNetworkError, useNetStatus } from "@/lib/net/status";
import { cacheAge, cacheLoad, cacheSave, withTimeout } from "@/lib/offline/cache";
import { AnimatePresence, m as motion } from "framer-motion";
import { Pause, Play, ShoppingCart, UserRound, X } from "lucide-react";
import { playTone, unlockAudioOnFirstTouch } from "@/lib/sounds/tones";
import { useHeldSales } from "@/lib/pos/held";
import { readCurrentSale, saveCurrentSale } from "@/lib/pos/current-sale";
import { PosCartLines, SaleDiscount, focusPosField, lineStatus, type CartLine } from "./PosCart";
import { withDiscount } from "./discount";
import { AlsoBought } from "./AlsoBought";
import { EMPTY_PAYMENT, PosPayment, paymentSummary, type PaymentState, type PayMethod, type PayPart } from "./PosPayment";
import { LIMIT_LABEL, keepApprovals, useApprovals, usePriceFloors, type ApprovalState } from "./usePriceFloors";
import { CashStatusChip } from "../caja/CashStatusChip";
import { checkStockNow, friendlyStockError, shortListHtml, useLiveStock } from "@/lib/stock/live-stock";
import { reinsert, undoToast } from "@/lib/ui/undo";
import { PosToolbar, requestPasses, usePromotions, type Passes } from "./PosExtras";
import { PosCheckoutSheet } from "./PosCheckoutSheet";
import { PosDoneSheet, type DoneSale } from "./PosDoneSheet";
import { SaleSummary, ddmmyyyy, type SaleSummaryInput } from "./PosSaleSummary";
import { ThumbImg } from "@/components/ui/ThumbImg";
import { usePickKeys } from "@/lib/search-keys";
import { ScanButton } from "@/components/scan/ScanButton";

// La ventana de «Cliente nuevo» se descarga aparte, cuando el navegador queda libre: el POS abre antes y la
// ventana igual queda guardada para cuando no haya internet.
const loadThirdPartyForm = () => import("../clientes/ThirdPartyForm").then((m) => m.ThirdPartyForm);
const ThirdPartyForm = nextDynamic(loadThirdPartyForm, { ssr: false });
preloadWhenIdle(loadThirdPartyForm);

type PriceLevel = 1 | 2 | 3 | 4 | 5;

type Product = {
  id: string;
  name: string;
  price_1: number;
  price_2: number;
  price_3: number;
  price_4: number;
  price_5: number;
  min_wholesale: number | null;
  stock: number | null;
  image_url: string | null;
  active: boolean;
  sku?: string | null;
  barcode?: string | null;
  /** IVA (%): lo necesita la factura de contingencia que se imprime sin conexión. */
  tax_rate?: number | null;
  /** N.º interno y códigos anteriores: para la casilla «Código» (exacto), también sin conexión. */
  product_no?: number | null;
  legacy_codes?: string[] | null;
};

type Client = {
  id: string;
  name: string;
  email: string | null;
  mobile: string | null;
  document_number: string | null;
  price_list: number;
  kinds?: string[];
  active?: boolean;
  credit_enabled?: boolean;
  credit_limit?: number;
  credit_days?: number;
  credit_blocked?: boolean;
};

const CLIENT_COLUMNS = "id,name,email,mobile,document_number,price_list";
const CLIENT_CREDIT_COLUMNS = `${CLIENT_COLUMNS},kinds,active,credit_enabled,credit_limit,credit_days,credit_blocked`;

/** Terceros para vender (todos los puntos). Si falta la migración de cartera usa los datos básicos. */
async function loadPosClients(storeId: string) {
  const sb = supabaseBrowser();
  const all: Client[] = [];
  let columns = CLIENT_CREDIT_COLUMNS;
  for (let from = 0; ; from += 1000) {
    let res = await sb.from("billing_customers").select(columns).eq("store_id", storeId).order("name", { ascending: true }).range(from, from + 999);
    if (res.error && columns === CLIENT_CREDIT_COLUMNS) {
      columns = CLIENT_COLUMNS;
      res = await sb.from("billing_customers").select(columns).eq("store_id", storeId).order("name", { ascending: true }).range(from, from + 999);
    }
    if (res.error) return { data: null, error: res.error };
    all.push(...((res.data ?? []) as unknown as Client[]));
    if (!res.data || res.data.length < 1000) break;
  }
  // Solo clientes: un tercero que es solo proveedor o empleado no aparece en el POS.
  return { data: all.filter((c) => c.active !== false && (!c.kinds?.length || c.kinds.includes("customer"))), error: null };
}

type CartItem = {
  productId: string;
  name: string;
  qty: number;
  price: number;
  priceLevel: PriceLevel;
  note: string;
  /** El vendedor cambió el precio a mano: el cambio de lista no lo pisa. */
  manual?: boolean;
};

const PAY_LABEL: Record<PayMethod, string> = { efectivo: "💵 Efectivo", transferencia: "🏦 Transferencia", nequi: "📱 Nequi / Daviplata", tarjeta: "💳 Tarjeta", mixto: "🔀 Mixto" };

function money(n: number) {
  return `$${Number(n || 0).toLocaleString("es-CO")}`;
}

function getProductPrice(product: Product, priceLevel: PriceLevel) {
  switch (priceLevel) {
    case 1:
      return product.price_1;
    case 2:
      return product.price_2;
    case 3:
      return product.price_3;
    case 4:
      return product.price_4;
    case 5:
      return product.price_5;
    default:
      return product.price_3;
  }
}

function inputProps() {
  return {
    className: "w-full rounded-xl border px-3 py-2 text-sm outline-none",
    style: {
      borderColor: "var(--t-card-border)",
      background: "color-mix(in oklab, var(--t-card-bg) 92%, transparent)",
      color: "var(--t-text)",
    } as React.CSSProperties,
  };
}

function cardProps() {
  return {
    className: "rounded-2xl border p-3 sm:p-4",
    style: {
      borderColor: "var(--t-card-border)",
      background: "var(--t-card-bg)",
      color: "var(--t-text)",
    } as React.CSSProperties,
  };
}

const DEFAULT_CLIENT_NAME = "CONSUMIDOR FINAL";
const DEFAULT_PRICE_LIST = 3;
const foldName = (t?: string | null) => (t ?? "").normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
/** El cliente registrado «Consumidor final» (por nombre o por el documento 222222222222). */
const isFinalConsumerClient = (c: { name?: string | null; document_number?: string | null }) =>
  foldName(c.name) === "consumidor final" || (c.document_number ?? "").replace(/\D/g, "") === "222222222222";

type PointOption = { id: string; name: string; kind?: "point" | "warehouse"; is_default?: boolean; invoice_prefix: string; remision_prefix: string; next_invoice_number: number; next_remision_number: number };
type SellerOption = { user_id: string; name: string; role: string; point_id?: string | null; sell_point_ids?: string[] | null };

/**
 * Vendedores del punto: los usuarios de ese punto (principal o «también vende en») y, en TODOS los puntos, el dueño,
 * los administradores y quien no tiene punto asignado (ve toda la tienda). Si la base aún no manda el punto de cada
 * uno, salen todos.
 */
function sellersForPoint(rows: SellerOption[], pointId: string) {
  if (!rows.some((r) => r.point_id !== undefined)) return rows;
  return rows.filter((r) => r.role === "owner" || r.role === "store_admin" || !r.point_id || r.point_id === pointId || (r.sell_point_ids ?? []).includes(pointId));
}

/** Error de la base al vender o editar, en palabras: qué producto falló y qué hacer. */
function posErrorText(err: unknown) {
  const message = String((err as Error)?.message ?? err);
  const details = (err as { details?: string })?.details;
  const hint = (err as { hint?: string })?.hint;
  if (/PRICE_BELOW_LIMIT/.test(message)) return `«${details ?? "Un producto"}» está por debajo de tu precio mínimo. ${hint ?? "Pide autorización."}`;
  if (/PRICE_MISMATCH/.test(message)) return `El precio de «${details ?? "un producto"}» cambió o no está autorizado. Recarga la página para traer los precios actuales.`;
  return friendlyStockError(message) ?? message;
}

export default function PosPage() {
  const [store, setStore] = useState<DashboardStore | null>(null);
  const [allProducts, setProducts] = useState<Product[]>([]);
  const [visibleCount, setVisibleCount] = useState(48);
  const [savingClient, setSavingClient] = useState(false);
  // Ventana completa para crear un tercero desde el POS.
  const [newClient, setNewClient] = useState<{ key: number; prefill: { name?: string; document_number?: string } } | null>(null);
  const [canCredit, setCanCredit] = useState(false);
  // Editar todos los datos del cliente elegido (el mismo formulario de Clientes; mismos permisos que allá).
  const [canEditThird, setCanEditThird] = useState(false);
  const [editThird, setEditThird] = useState<ThirdParty | null>(null);
  const [loadingThird, setLoadingThird] = useState(false);
  // POS fino (20261319): vender a crédito, apartar y cotizar se pueden quitar uno por uno.
  const [posPerms, setPosPerms] = useState({ credit: true, layaway: true, quote: true });
  const [listOverride, setListOverride] = useState<number | null>(null);
  // Descuento a toda la venta (en «Detalles de la venta»): % sobre el precio de lista de cada producto, también de los
  // que se agreguen después. Se quita solo cuando el carrito queda vacío (venta cobrada, en espera o cancelada).
  const [salePct, setSalePct] = useState<number | null>(null);
  const [pointId, setPointId] = useState("");
  // Existencias del punto en vivo: si otra persona vende, el número baja aquí sin recargar (20261220).
  const { stock: pointStock, setStock: setPointStock, live: stockLive, refresh: refreshStock } = useLiveStock(store?.id, pointId);
  // Los productos inactivos no se muestran nunca; los agotados (activos) sí, al buscarlos.
  const activeProducts = useMemo(() => allProducts.filter((p) => p.active !== false), [allProducts]);
  // Solo se ofrecen los productos con existencias en el punto elegido.
  const products = useMemo(() => {
    if (!pointStock) return activeProducts;
    return activeProducts
      .filter((p) => (pointStock.get(p.id) ?? 0) > 0)
      .map((p) => ({ ...p, stock: pointStock.get(p.id) ?? 0 }));
  }, [activeProducts, pointStock]);
  // Lo que se puede vender ahora en este punto (para «también llevan»).
  const sellableById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  // Productos y clientes de la copia guardada (hora) cuando la base no respondió; o no hubo ni copia.
  const [offlineAt, setOfflineAt] = useState<number | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // Hora de la copia de productos y clientes que tiene este equipo (para vender sin conexión).
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [codeOnly] = useCodeSearch();
  const [clientSearch, setClientSearch] = useState("");
  // El buscador de clientes se abre solo al tocar «Elegir / Cambiar cliente» (así nadie busca productos ahí).
  const [clientPicking, setClientPicking] = useState(false);
  // Celular: el carrito se abre encima (hoja de abajo) sin perder la búsqueda.
  const [cartSheet, setCartSheet] = useState(false);
  // Celular: cobrar en una sola hoja; al terminar, la pantalla de «Listo» (en todos los equipos).
  const [checkout, setCheckout] = useState(false);
  const [sheetClientPicking, setSheetClientPicking] = useState(false);
  const [doneSale, setDoneSale] = useState<DoneSale | null>(null);
  // Celular: producto al que se le está escogiendo la cantidad; y si se ven todos los productos sin buscar.
  const [picking, setPicking] = useState<Product | null>(null);
  const [browseAll, setBrowseAll] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<string>("");
  const [customerName, setCustomerName] = useState(DEFAULT_CLIENT_NAME);
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerWhatsApp, setCustomerWhatsApp] = useState("");
  const [customerDocument, setCustomerDocument] = useState("");
  const [customerPriceList, setCustomerPriceList] = useState<number>(DEFAULT_PRICE_LIST);
  const [paymentType, setPaymentType] = useState<"contado" | "credito">("contado");
  const [dueDays, setDueDays] = useState(30);
  // Estado del crédito del cliente elegido (cupo, disponible, mora) para la venta a crédito.
  const [creditState, setCreditState] = useState<(CreditState & { for: string; amount: number }) | null>(null);
  const [creditUnavailable, setCreditUnavailable] = useState(false);
  const [printSize, setPrintSize] = useState<"tirilla" | "carta">("tirilla");
  const [orderSource, setOrderSource] = useState<"vitrina" | "whatsapp">("vitrina");
  const [documentKind, setDocumentKind] = useState<"remision" | "factura">("remision");
  const [requestElectronicInvoice, setRequestElectronicInvoice] = useState(false);
  const [billingSettings, setBillingSettings] = useState<{
    electronic_provider?: string | null;
    invoice_prefix?: string | null;
    remision_prefix?: string | null;
  } | null>(null);
  const [customerNote, setCustomerNote] = useState("");
  const pendingCustomer = useRef<{ name: string; whatsapp: string; doc: string } | null>(null);
  const [points, setPoints] = useState<PointOption[]>([]);
  const [sellers, setSellers] = useState<SellerOption[]>([]);
  const [lockedPoint, setLockedPoint] = useState(false);
  // Puntos donde puede vender (null = todos): una venta guardada o una cotización no lo llevan a otro punto.
  const sellPointsRef = useRef<string[] | null>(null);
  const pointOk = (id: string | null | undefined) => Boolean(id) && (!sellPointsRef.current || sellPointsRef.current.includes(id as string));
  const [sellerId, setSellerId] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [editingDoc, setEditingDoc] = useState<PosDocument | null>(null);
  const [docsRefresh, setDocsRefresh] = useState(0);
  // Venta guardada sin internet que está cargada en el carrito (se borra al registrarla).
  const [draftId, setDraftId] = useState<string | null>(null);
  // Quién usa el POS (la venta en curso se guarda sola por usuario en este equipo).
  const [meId, setMeId] = useState("");
  const restoredSale = useRef(false);
  // Venta ya registrada: la copia guardada se borra al instante y no se vuelve a guardar mientras el carrito se vacía.
  const saleDone = useRef(false);
  function forgetCurrentSale() {
    saleDone.current = true;
    if (storeId && meId) saveCurrentSale(storeId, meId, null);
  }
  // Producto recién agregado: se resalta un momento con un aviso («Ya tenías 2 · ahora 3»).
  const [flash, setFlash] = useState<{ id: string; text: string } | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const net = useNetStatus();

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return products;
    // Al buscar también se muestran los productos sin existencias en este punto (deshabilitados).
    const base = pointStock
      ? activeProducts.map((p) => ({ ...p, stock: pointStock.get(p.id) ?? 0 }))
      : products;
    // Casilla «Código»: SOLO el código exacto (1598 no trae 15980).
    if (codeOnly) return base.filter((p) => hasExactCode(p, term));
    // Código o código de barras exacto primero (sirve con lector de códigos).
    const exact = base.filter((p) => isExactCode(p, term));
    const rest = smartFilter(base.filter((p) => !exact.includes(p)), term, (product) => `${product.name} ${product.sku ?? ""} ${product.barcode ?? ""}`);
    return [...exact, ...rest];
  }, [products, activeProducts, pointStock, search, codeOnly]);

  const selectedClient = useMemo(
    () => clients.find((client) => client.id === selectedClientId) ?? null,
    [clients, selectedClientId],
  );
  // Consumidor final registrado: queda elegido por defecto, pero vende con la lista de mostrador (P3) aunque su ficha diga otra.
  const cfClient = useMemo(() => clients.find((c) => c.active !== false && isFinalConsumerClient(c)) ?? null, [clients]);
  const selectedIsCF = Boolean(selectedClient && isFinalConsumerClient(selectedClient));

  const effectiveClient = useMemo(() => {
    if (selectedClient) return selectedIsCF ? { ...selectedClient, price_list: DEFAULT_PRICE_LIST } : selectedClient;
    const typed = customerName.trim();
    const named = Boolean(typed) && typed !== DEFAULT_CLIENT_NAME;
    return {
      id: "consumer-final",
      name: named ? typed : DEFAULT_CLIENT_NAME,
      email: null,
      mobile: null,
      document_number: named && customerDocument.trim() ? customerDocument.trim() : "CF",
      price_list: DEFAULT_PRICE_LIST,
    } as Client;
  }, [selectedClient, selectedIsCF, customerName, customerDocument]);

  const productMap = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );

  const filteredClients = useMemo(() => {
    const term = clientSearch.trim().toLowerCase();
    if (!term) return clients;
    const digits = term.replace(/\D/g, "");
    return clients.filter((client) => {
      if (matchesSearch([client.name, client.document_number ?? "", client.mobile ?? "", client.email ?? ""].join(" "), term))
        return true;
      return (
        digits.length > 0 &&
        ((client.document_number ?? "").replace(/\D/g, "").includes(digits) ||
          (client.mobile ?? "").replace(/\D/g, "").includes(digits))
      );
    });
  }, [clients, clientSearch]);
  // Buscar cliente: escribir solo busca; se elige con clic o con ↓/↑ y Enter.
  // (Qué hacer al elegir se pasa en el input: depende de dónde se abrió el buscador.)
  const clientKeys = usePickKeys(Math.min(filteredClients.length, 8), () => {});

  const currentPriceList = (listOverride ?? (selectedIsCF ? DEFAULT_PRICE_LIST : selectedClient?.price_list) ?? customerPriceList) as PriceLevel;
  const siigoConfigured = billingSettings?.electronic_provider?.toLowerCase() === "siigo";
  // Facturación electrónica del punto (motor fiscal). Si el punto la tiene activa, «Factura» siempre es electrónica.
  const [fiscal, setFiscal] = useState<PointReadiness | null>(null);
  const fiscalOn = Boolean(fiscal && fiscal.enabled && fiscal.org_enabled);
  const idemKey = useRef<string | null>(null);
  useEffect(() => {
    if (!pointId) return;
    let alive = true;
    const cacheKey = `pos-fiscal:${pointId}`;
    void (async () => {
      try {
        const { data, error } = await withTimeout(supabaseBrowser().rpc("fiscal_point_readiness", { p_point: pointId }), 15_000, "configuración fiscal");
        if (error) throw error;
        const r = data as (PointReadiness & { ok?: boolean }) | null;
        const value = r && r.ok !== false ? r : null;
        if (!alive) return;
        setFiscal(value);
        void cacheSave(cacheKey, value);
      } catch (e) {
        // Sin conexión vale la configuración de la última vez: «Factura» sigue siendo electrónica (contingencia).
        const cached = isNetworkError(e) ? await cacheLoad<PointReadiness | null>(cacheKey) : null;
        if (alive) setFiscal(cached?.data ?? null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [pointId, docsRefresh]);

  const total = useMemo(
   () => cart.reduce((sum, item) => sum + item.price * item.qty, 0),
   [cart],
  );

  useEffect(() => {
    load();
    unlockAudioOnFirstTouch();
  }, []);

  // Cuando la base vuelve: se recargan productos y clientes en silencio (el carrito no se toca).
  const dataBack = net.online && net.db === "ok";
  useEffect(() => {
    if (!dataBack || (!offlineAt && !loadFailed)) return;
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataBack, offlineAt, loadFailed]);

  const storeId = store?.id;
  // Hasta cuánto puede bajar el precio quien vende (la base lo revisa en cada venta).
  const floors = usePriceFloors(storeId, pointId, cart.map((i) => i.productId));
  const { approvals, request: requestApproval, forget: forgetApproval, restore: restoreApprovals } = useApprovals(storeId, pointId);
  // Autorizaciones de los productos del carrito (se guardan con la venta en curso, en espera y en borradores).
  const cartApprovals = useMemo(() => keepApprovals(approvals, cart.map((i) => i.productId)), [approvals, cart]);
  const [payment, setPayment] = useState<PaymentState>(EMPTY_PAYMENT);
  const { held, hold, take } = useHeldSales(storeId, pointId);
  const localDrafts = useSyncExternalStore(subscribeDrafts, () => getDrafts(storeId), () => getDrafts(null));

  // Números de contingencia de este equipo: facturas en papel si se cae el internet en un punto electrónico (20261243).
  // Con conexión se separan (o se completan) y se guarda lo necesario para imprimir; sin conexión se usa la copia.
  const [contingency, setContingency] = useState<{ point: string; pool: ContingencyPool } | null>(null);
  const pool = contingency && contingency.point === pointId && fiscalOn ? contingency.pool : null;
  const contingencyLeft = pool && storeId ? availableNumbers(pool, storeId).length : 0;
  useEffect(() => {
    if (!storeId || !pointId || !fiscalOn) return;
    let alive = true;
    void (async () => {
      const local = await loadContingency(storeId, pointId);
      if (alive && local) setContingency({ point: pointId, pool: local });
      if (!canReachData()) return;
      try {
        const fresh = await refreshContingency(storeId, pointId);
        if (alive) setContingency({ point: pointId, pool: fresh });
      } catch {
        // Sin conexión o sin la migración 20261243: se queda la copia del equipo.
      }
    })();
    return () => {
      alive = false;
    };
  }, [storeId, pointId, fiscalOn, dataBack, docsRefresh]);

  // Venta guardada cargada en el carrito: no se envía sola mientras tanto (se registra con el botón).
  useEffect(() => {
    setSyncSkip(cart.length ? draftId : null);
  }, [cart.length, draftId]);

  // Venta en curso: al entrar se recupera la que quedó sin terminar (recarga, cierre, sin internet, actualización)…
  useEffect(() => {
    if (!storeId || !meId || restoredSale.current) return;
    restoredSale.current = true;
    const saved = readCurrentSale(storeId, meId);
    if (!saved || cart.length || editingDoc) return;
    setCart(saved.cart.map((i) => ({ ...i, priceLevel: Math.min(5, Math.max(1, i.priceLevel)) as PriceLevel })));
    void restoreApprovals(saved.approvals);
    setSelectedClientId(saved.selectedClientId);
    setDocumentKind(saved.documentKind === "factura" ? "factura" : "remision");
    if (!lockedPoint && pointOk(saved.pointId)) setPointId(saved.pointId!);
    if (saved.sellerId) setSellerId(saved.sellerId);
    window.setTimeout(() => {
      setCustomerName(saved.customerName || DEFAULT_CLIENT_NAME);
      setCustomerDocument(saved.customerDocument);
      setCustomerWhatsApp(saved.customerWhatsApp);
      setCustomerNote(saved.customerNote);
    }, 0);
    void Swal.fire({
      toast: true, position: "top", icon: "info", timer: 4500, timerProgressBar: true, showConfirmButton: false,
      title: "Recuperamos la venta que estabas haciendo",
      text: `${saved.cart.length} producto${saved.cart.length === 1 ? "" : "s"} · revisa precios y existencias antes de cobrar.`,
      background: "var(--t-bg-base)", color: "var(--t-text)",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, meId]);

  // …y cada cambio del carrito o del cliente se guarda al instante (se borra solo al vender, poner en espera o vaciar).
  useEffect(() => {
    if (!storeId || !meId || !restoredSale.current || editingDoc) return;
    if (saleDone.current) {
      if (!cart.length) saleDone.current = false;
      saveCurrentSale(storeId, meId, null);
      return;
    }
    saveCurrentSale(storeId, meId, cart.length ? {
      cart, total, customerName: customerName.trim(), selectedClientId, customerDocument: customerDocument.trim(),
      customerWhatsApp: customerWhatsApp.trim(), customerNote: customerNote.trim(), documentKind, pointId, sellerId,
      approvals: cartApprovals,
    } : null);
  }, [storeId, meId, editingDoc, cart, total, customerName, selectedClientId, customerDocument, customerWhatsApp, customerNote, documentKind, pointId, sellerId, cartApprovals]);
  const searchRef = useRef<HTMLInputElement>(null);
  const cartRef = useRef<HTMLDivElement>(null);
  const productById = useMemo(() => new Map(allProducts.map((p) => [p.id, p])), [allProducts]);
  // Precios propios del punto (reglas de la madre). Sin reglas o sin la migración: precios 1-5 de la madre.
  const [pointPrices, setPointPrices] = useState<Map<string, number[]>>(() => new Map());
  // Si los precios del punto no cargan se avisa (antes se usaban los de la madre sin decir nada).
  const [pointPricesError, setPointPricesError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!storeId || !pointId) return;
    // Supabase entrega máximo 1.000 filas por consulta: se piden por tandas hasta tenerlos todos
    // (antes, con más de 1.000 productos, los demás quedaban con el precio de la madre).
    void (async () => {
      const sb = supabaseBrowser();
      const PAGE = 1000;
      const map = new Map<string, number[]>();
      let failed: string | null = null;
      const cacheKey = `pos-prices:${storeId}:${pointId}`;
      let networkFail = false;
      for (let from = 0; from < 100_000; from += PAGE) {
        let res: { data: unknown; error: { message?: string } | null };
        try {
          res = await withTimeout(
            sb.rpc("erp_point_prices", { p_store: storeId, p_point: pointId }).order("product_id").range(from, from + PAGE - 1),
            20_000, "carga de precios",
          );
        } catch (e) {
          res = { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
        }
        if (!alive) return;
        const { data, error } = res;
        if (error) { failed = error.message || "Error desconocido"; networkFail = isNetworkError(error); break; }
        const rows = (data ?? []) as Array<{ product_id: string; price_1: number; price_2: number; price_3: number; price_4: number; price_5: number }>;
        for (const r of rows) map.set(r.product_id, [r.price_1, r.price_2, r.price_3, r.price_4, r.price_5].map(Number));
        if (rows.length < PAGE) break;
      }
      // Base caída: se usan los precios del punto de la última vez (no los de la madre).
      const cached = failed && networkFail ? await cacheLoad<Array<[string, number[]]>>(cacheKey) : null;
      if (!alive) return;
      if (cached) {
        setPointPricesError(null);
        setPointPrices(new Map(cached.data));
        return;
      }
      if (!failed) void cacheSave(cacheKey, [...map]);
      setPointPricesError(failed);
      setPointPrices(map);
    })();
    return () => {
      alive = false;
    };
  }, [storeId, pointId]);
  // Promociones vigentes del punto (20261228): el precio de la lista baja solo mientras dure la promoción.
  const { promoFor } = usePromotions(storeId, pointId);
  const basePriceOf = useCallback(
    (product: Product, level: PriceLevel) => pointPrices.get(product.id)?.[level - 1] ?? getProductPrice(product, level),
    [pointPrices],
  );
  const priceOf = useCallback(
    (product: Product, level: PriceLevel) => { const base = basePriceOf(product, level); return promoFor(product.id, base)?.price ?? base; },
    [basePriceOf, promoFor],
  );
  /** Precio con que entra o se recalcula una línea: el de lista, menos el descuento de toda la venta si hay. */
  const salePriceOf = useCallback(
    (product: Product, level: PriceLevel) => { const base = priceOf(product, level); return salePct ? withDiscount(base, salePct) : base; },
    [priceOf, salePct],
  );

  useEffect(() => {
    if (!selectedClient || (paymentType !== "credito" && !selectedClient.credit_enabled)) return;
    let alive = true;
    const timer = window.setTimeout(async () => {
      const { data, error } = await supabaseBrowser().rpc("erp_credit_check", { p_customer: selectedClient.id, p_amount: total });
      if (!alive) return;
      if (error) {
        setCreditUnavailable(/erp_credit_check|Could not find the function|schema cache/i.test(error.message));
        setCreditState(null);
        return;
      }
      setCreditUnavailable(false);
      setCreditState({ ...(data as CreditState), for: selectedClient.id, amount: total });
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [selectedClient, total, paymentType]);

  useEffect(() => {
    setListOverride(null);
    if (selectedClient) {
      setCustomerName(selectedClient.name);
      setCustomerEmail(selectedClient.email ?? "");
      setCustomerWhatsApp(selectedClient.mobile ?? "");
      setCustomerDocument(selectedClient.document_number ?? "");
      setCustomerPriceList(isFinalConsumerClient(selectedClient) ? DEFAULT_PRICE_LIST : selectedClient.price_list ?? DEFAULT_PRICE_LIST);
      if (selectedClient.credit_enabled && selectedClient.credit_days) setDueDays(selectedClient.credit_days);
    } else {
      // Al repetir un pedido de un cliente no registrado, se dejan sus datos en vez de «Consumidor final».
      const keep = pendingCustomer.current;
      pendingCustomer.current = null;
      setCustomerName(keep?.name || DEFAULT_CLIENT_NAME);
      setCustomerEmail("");
      setCustomerWhatsApp(keep?.whatsapp ?? "");
      setCustomerDocument(keep?.doc ?? "");
      setCustomerPriceList(DEFAULT_PRICE_LIST);
    }
  }, [selectedClient]);

  // Sin cliente elegido (al abrir, al terminar una venta, «Volver a consumidor final»…): se elige el Consumidor final
  // registrado. No si se está escribiendo un cliente sin registrar ni al editar un documento.
  const cfArmed = useRef(false);
  useEffect(() => {
    if (!cfClient || selectedClientId || editingDoc || pendingCustomer.current) return;
    const name = foldName(customerName);
    const doc = customerDocument.replace(/\D/g, "");
    if (name && name !== "consumidor final") return;
    if (doc && doc !== "222222222222") return;
    cfArmed.current = false;
    setSelectedClientId(cfClient.id);
  }, [cfClient, selectedClientId, editingDoc, customerName, customerDocument]);
  // Con Consumidor final elegido, si escriben otro nombre o documento la venta pasa a «cliente sin registrar»
  // (como antes) y la ficha de Consumidor final no se toca.
  useEffect(() => {
    if (!selectedIsCF || !selectedClient) { cfArmed.current = false; return; }
    const name = foldName(customerName);
    const doc = customerDocument.replace(/\D/g, "");
    const synced = name === foldName(selectedClient.name) && doc === (selectedClient.document_number ?? "").replace(/\D/g, "");
    if (!cfArmed.current) { if (synced) cfArmed.current = true; return; }
    if (synced) return;
    if ((name && name !== "consumidor final") || (doc && doc !== "222222222222")) {
      cfArmed.current = false;
      pendingCustomer.current = { name: customerName.trim() || DEFAULT_CLIENT_NAME, whatsapp: customerWhatsApp, doc: customerDocument };
      setSelectedClientId("");
    }
  }, [selectedIsCF, selectedClient, customerName, customerDocument, customerWhatsApp]);

  useEffect(() => {
    if (documentKind !== "factura" && requestElectronicInvoice) {
      setRequestElectronicInvoice(false);
    }
  }, [documentKind, requestElectronicInvoice]);

  useEffect(() => {
    setCart((prev) =>
      prev.map((item) => {
        const product = productMap.get(item.productId);
        if (!product || item.manual) return item;
        const price = salePriceOf(product, currentPriceList);
        return { ...item, price, priceLevel: currentPriceList as PriceLevel };
      }),
    );
  }, [currentPriceList, productMap, salePriceOf]);

  /** Pone (o quita, con null) el descuento a toda la venta: todos los productos quedan con su lista menos ese %. */
  //   Los precios cambiados a mano también cambian: es el mismo % para todo el documento.
  function applySalePct(d: number | null) {
    setSalePct(d);
    setCart((prev) => prev.map((item) => {
      const product = productMap.get(item.productId);
      if (!product) return item;
      const base = priceOf(product, currentPriceList);
      return { ...item, price: d ? withDiscount(base, d) : base, priceLevel: currentPriceList, manual: false };
    }));
  }
  // Con el carrito vacío otra vez (se cobró, quedó en espera o se canceló), la venta siguiente empieza sin descuento.
  // (Ajuste durante el render, sin efecto: así lo recomienda React para estado que depende de otro.)
  const [cartFull, setCartFull] = useState(false);
  if ((cart.length > 0) !== cartFull) {
    setCartFull(cart.length > 0);
    if (!cart.length && salePct) setSalePct(null);
  }

  async function loadErp(storeId: string) {
    const sb = supabaseBrowser();
    const cacheKey = `pos-erp:${storeId}`;
    type ErpCache = { points: PointOption[]; sellers: SellerOption[]; myPoint: string | null; sellPoints?: string[] | null };
    // La sesión guardada basta para saber quién vende (no hace falta preguntarle al servidor).
    // Sin conexión (aunque el token haya vencido) se usa la sesión guardada en el equipo.
    const me = (await sb.auth.getSession()).data.session?.user.id ?? storedSessionUser()?.id;
    let erp: ErpCache;
    try {
      const [pointsRes, sellersRes, myPointRes, sellPointsRes] = await withTimeout(Promise.all([
        sb
          .from("erp_warehouses")
          // Se puede vender desde puntos y bodegas: cada uno con sus propias existencias.
          .select("id,name,kind,is_default,invoice_prefix,remision_prefix,next_invoice_number,next_remision_number")
          .eq("store_id", storeId)
          .eq("active", true)
          .order("kind", { ascending: false })
          .order("name"),
        sb.rpc("erp_sellers", { p_store: storeId }),
        sb.rpc("erp_my_point", { p_store: storeId }),
        // Puntos donde vende (20261318). Sin la migración, solo su punto principal.
        sb.rpc("erp_my_sell_points", { p_store: storeId }),
      ]), 20_000, "carga de puntos");
      if (pointsRes.error && isNetworkError(pointsRes.error)) throw pointsRes.error;
      // Si erp_ops.sql aún no está aplicado el POS sigue funcionando sin punto ni vendedor.
      erp = { points: (pointsRes.data ?? []) as PointOption[], sellers: (sellersRes.data ?? []) as SellerOption[], myPoint: myPointRes.data as string | null,
        sellPoints: sellPointsRes.error ? undefined : (sellPointsRes.data as string[] | null) };
      if (!pointsRes.error) void cacheSave(cacheKey, erp);
    } catch (e) {
      const cached = isNetworkError(e) ? await cacheLoad<ErpCache>(cacheKey) : null;
      if (!cached) throw e;
      erp = cached.data;
    }
    const pointRows = erp.points;
    const sellerRows = erp.sellers;
    const myPoint = erp.myPoint;
    // Un usuario de punto vende en su punto principal y en los que le marcaron en «Trabaja y vende en».
    const sellIds = myPoint ? (erp.sellPoints?.length ? erp.sellPoints : [myPoint]) : null;
    const visiblePoints = sellIds ? pointRows.filter((pt) => sellIds.includes(pt.id)) : pointRows;
    sellPointsRef.current = sellIds ? visiblePoints.map((pt) => pt.id) : null;
    setPoints(visiblePoints);
    setLockedPoint(Boolean(sellIds) && visiblePoints.length <= 1);
    setSellers(sellerRows);
    const initialPoint =
      (myPoint && visiblePoints.some((pt) => pt.id === myPoint) ? myPoint : "") ||
      visiblePoints.find((pt) => pt.kind === "point")?.id ||
      visiblePoints.find((pt) => pt.is_default)?.id ||
      visiblePoints[0]?.id ||
      "";
    setPointId((current) => (current && visiblePoints.some((pt) => pt.id === current) ? current : initialPoint));
    const ofPoint = sellersForPoint(sellerRows, initialPoint);
    setSellerId((current) => current || ofPoint.find((r) => r.user_id === me)?.user_id || ofPoint[0]?.user_id || "");
    setMeId(me ?? "-");
  }

  async function load(silent = false) {
    if (!silent) setLoading(true);
    setLoadFailed(false);
    try {
      const access = await getDashboardStore();
      if (!access.store) {
        throw new Error("No tienes acceso a ninguna tienda.");
      }
      setStore(access.store);
      setCanCredit(hasStorePermission(access, "credit"));
      setCanEditThird(hasStorePermission(access, "clients") || hasStorePermission(access, "credit"));
      setPosPerms({
        credit: hasStorePermission(access, "pos_credit") || hasStorePermission(access, "credit"),
        layaway: hasStorePermission(access, "pos_layaways"),
        quote: hasStorePermission(access, "pos_quotes") || hasStorePermission(access, "orders"),
      });
      const sb = supabaseBrowser();

      type Settings = { electronic_provider?: string | null; invoice_prefix?: string | null; remision_prefix?: string | null } | null;
      type PosCache = { products: Product[]; clients: Client[]; settings: Settings };
      const cacheKey = `pos:${access.store.id}`;
      let data: PosCache;
      try {
        data = await withTimeout((async () => {
          const productPages: Product[] = [];
          let productError: unknown = null;
          // Con N.º interno y códigos anteriores (20261355); si la base aún no los tiene, sin ellos.
          let productCols = "id,name,price_1,price_2,price_3,price_4,price_5,min_wholesale,stock,image_url,active,sku,barcode,tax_rate,product_no,legacy_codes";
          for (let from = 0; ; from += 1000) {
            let { data, error } = await sb
              .from("products")
              .select(productCols)
              .eq("store_id", access.store!.id)
              .order("name", { ascending: true })
              .order("id")
              .range(from, from + 999);
            // Falta la columna o falta su permiso (products tiene permisos por columna): carga sin ellas.
            if (error && from === 0 && (error.code === "42501" || /legacy_codes|product_no|permission denied/i.test(error.message))) {
              productCols = "id,name,price_1,price_2,price_3,price_4,price_5,min_wholesale,stock,image_url,active,sku,barcode,tax_rate";
              ({ data, error } = await sb.from("products").select(productCols).eq("store_id", access.store!.id)
                .order("name", { ascending: true }).order("id").range(from, from + 999));
            }
            if (error) {
              productError = error;
              break;
            }
            productPages.push(...((data as unknown as Product[]) ?? []));
            if (!data || data.length < 1000) break;
          }
          const [
            { data: clientData, error: clientError },
            { data: settingsData },
          ] = await Promise.all([
            loadPosClients(access.store!.id),
            sb
              .from("billing_settings")
              .select("electronic_provider,invoice_prefix,remision_prefix")
              .eq("store_id", access.store!.id)
              .maybeSingle(),
          ]);

          if (productError) throw productError;
          if (clientError) throw clientError;
          return { products: productPages, clients: (clientData as Client[]) ?? [], settings: (settingsData as Settings) ?? null };
        })(), 45_000, "carga del POS");
        void cacheSave(cacheKey, data).then((saved) => setSavedAt(saved ? Date.now() : null));
        setOfflineAt(null);
      } catch (err) {
        // Sin internet o con la base caída: se abre con los productos y clientes de la última vez.
        const cached = isNetworkError(err) ? await cacheLoad<PosCache>(cacheKey) : null;
        if (!cached) throw err;
        reportNetworkError();
        data = cached.data;
        setOfflineAt(cached.at);
        setSavedAt(cached.at);
      }

      setProducts(data.products);
      setClients(data.clients);
      void loadErp(access.store.id).catch(() => undefined);
      setBillingSettings(data.settings);
    } catch (err: unknown) {
      if (isNetworkError(err)) {
        reportNetworkError();
        setLoadFailed(true);
        return;
      }
      await Swal.fire({
        icon: "error",
        title: "No se pudo cargar el POS",
        text: getStoreDataSchemaErrorMessage(err),
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#ef4444",
      });
    } finally {
      setLoading(false);
    }
  }

  function prefillNewClient() {
    const term = clientSearch.trim();
    const isDoc = /^[\d.\-\s]+$/.test(term);
    setNewClient({ key: Date.now(), prefill: isDoc ? { document_number: term.replace(/\D/g, "") } : { name: term.toUpperCase() } });
  }

  async function saveNewClient() {
    if (!store) return;
    setSavingClient(true);
    try {
      const { data, error } = await supabaseBrowser()
        .from("billing_customers")
        .insert({
          store_id: store.id,
          name: customerName.trim(),
          document_number: customerDocument.trim() || null,
          email: customerEmail.trim() || null,
          mobile: customerWhatsApp.trim() || null,
          price_list: customerPriceList,
        })
        .select("id,name,email,mobile,document_number,price_list")
        .single();
      if (error) throw error;
      setClients((prev) => [data as Client, ...prev]);
      setClientSearch("");
      setSelectedClientId((data as Client).id);
    } catch (err: unknown) {
      await Swal.fire({
        icon: "error",
        title: "No se pudo crear el cliente",
        text: getStoreDataSchemaErrorMessage(err),
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#ef4444",
      });
    } finally {
      setSavingClient(false);
    }
  }

  /** Abre la ficha completa del cliente elegido (dirección, ciudad, régimen, lista, crédito…). */
  async function openFullClient() {
    if (!selectedClient) return;
    setLoadingThird(true);
    const { data, error } = await supabaseBrowser().from("billing_customers").select(FULL_COLUMNS).eq("id", selectedClient.id).single();
    setLoadingThird(false);
    if (error || !data) {
      await Swal.fire({ icon: "error", title: "No se pudo abrir el cliente", text: error ? getStoreDataSchemaErrorMessage(error) : "No se encontró.", background: "var(--t-bg-base)", color: "var(--t-text)" });
      return;
    }
    setEditThird(normalizeThird(data as unknown as Record<string, unknown>));
  }

  async function updateClient() {
    if (!selectedClient) return;
    setSavingClient(true);
    try {
      const { data, error } = await supabaseBrowser()
        .from("billing_customers")
        .update({
          name: customerName.trim() || selectedClient.name,
          document_number: customerDocument.trim() || null,
          email: customerEmail.trim() || null,
          mobile: customerWhatsApp.trim() || null,
        })
        .eq("id", selectedClient.id)
        .select("id,name,email,mobile,document_number,price_list")
        .single();
      if (error) throw error;
      setClients((prev) => prev.map((c) => (c.id === selectedClient.id ? (data as Client) : c)));
      await Swal.fire({ icon: "success", title: "Tercero modificado", timer: 1200, showConfirmButton: false, background: "#0b0b0b", color: "#fff" });
    } catch (err: unknown) {
      await Swal.fire({
        icon: "error",
        title: "No se pudo modificar el tercero",
        text: getStoreDataSchemaErrorMessage(err),
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#ef4444",
      });
    } finally {
      setSavingClient(false);
    }
  }

  function setItemLevel(productId: string, level: PriceLevel) {
    const product = productMap.get(productId);
    if (!product) return;
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, price: salePriceOf(product, level), priceLevel: level, manual: false } : item,
      ),
    );
  }

  function setQty(productId: string, qty: number) {
    setCart((prev) => prev.map((item) => (item.productId === productId ? { ...item, qty: Math.max(1, Math.floor(qty)) } : item)));
  }

  function setItemPrice(productId: string, price: number) {
    const product = allProducts.find((p) => p.id === productId);
    setCart((prev) => prev.map((item) => {
      if (item.productId !== productId) return item;
      const level = product ? salePriceOf(product, item.priceLevel) : item.price;
      return { ...item, price: Math.max(0, Math.round(price)), manual: Math.round(price) !== level };
    }));
  }

  function removeItem(productId: string) {
    const index = cart.findIndex((item) => item.productId === productId);
    const gone = cart[index];
    setCart((prev) => prev.filter((item) => item.productId !== productId));
    forgetApproval(productId);
    if (gone) undoToast(`Quitaste «${gone.name}» (${gone.qty})`, () => setCart((prev) => (prev.some((i) => i.productId === productId) ? prev : reinsert(prev, gone, index))));
  }

  const finderSource = useErpFinderSource(storeId, { activeOnly: true });

  const approvalsRef = useRef(approvals);
  useEffect(() => { approvalsRef.current = approvals; }, [approvals]);
  const mergePasses = useCallback((passes: Passes) => {
    if (Object.keys(passes).length) void restoreApprovals({ ...approvalsRef.current, ...passes });
  }, [restoreApprovals]);
  // Un precio de promoción por debajo del límite del vendedor recibe su pase automático (la base revisa que sea la promoción).
  const promoAsked = useRef(new Set<string>());
  useEffect(() => {
    if (!storeId || editingDoc) return;
    const need = cart.filter((i) => {
      const p = productById.get(i.productId);
      if (!p) return false;
      const promo = promoFor(p.id, basePriceOf(p, i.priceLevel));
      const key = `${i.productId}:${i.price}`;
      return promo && i.price === promo.price && approvalsRef.current[i.productId]?.status !== "approved" && !promoAsked.current.has(key);
    });
    if (!need.length) return;
    for (const i of need) promoAsked.current.add(`${i.productId}:${i.price}`);
    void requestPasses(storeId, pointId, "promo", null, need.map((i) => ({ product_id: i.productId, price: i.price, qty: i.qty }))).then(mergePasses);
  }, [cart, storeId, pointId, editingDoc, productById, promoFor, basePriceOf, mergePasses]);

  // Apartado que se entrega o cotización que se convierte en venta (?apartado=… / ?cotizacion=…).
  const layawayRef = useRef<{ id: string; number: number } | null>(null);
  const quoteRef = useRef<{ id: string; number: number } | null>(null);
  const [fromDoc, setFromDoc] = useState<string | null>(null);
  const sourceDone = useRef(false);
  useEffect(() => {
    if (sourceDone.current || !storeId || loading || !allProducts.length) return;
    const params = new URLSearchParams(window.location.search);
    const layId = params.get("apartado");
    const quoteId = params.get("cotizacion");
    if (!layId && !quoteId) return;
    sourceDone.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    void (async () => {
      const sb = supabaseBrowser();
      type Src = { id: string; number: number; point_id: string | null; customer_name: string | null; customer_phone: string | null; items: Array<{ product_id: string; name: string; qty: number; price: number }>; balance?: number };
      let src: Src | undefined;
      if (layId) {
        const { data } = await sb.rpc("erp_layaways_list", { p_store: storeId, p_status: "open" });
        src = ((data as { items?: Src[] } | null)?.items ?? []).find((x) => x.id === layId);
      } else {
        const { data } = await sb.rpc("erp_quotes_list", { p_store: storeId, p_status: "open" });
        src = ((Array.isArray(data) ? data : []) as Src[]).find((x) => x.id === quoteId);
      }
      if (!src) return void Swal.fire({ icon: "warning", title: "No se encontró", text: "Ya se entregó, se anuló o no es de esta tienda.", background: "var(--t-bg-base)", color: "var(--t-text)" });
      if (layId && Number(src.balance ?? 0) > 0) return void Swal.fire({ icon: "warning", title: "Falta pagar", text: `El apartado #${src.number} tiene saldo de ${money(Number(src.balance))}. Recibe el abono en Apartados y vuelve a entregar.`, background: "var(--t-bg-base)", color: "var(--t-text)" });
      const next: CartItem[] = src.items.filter((it) => productById.has(it.product_id)).map((it) => ({
        productId: it.product_id, name: it.name, qty: Number(it.qty), price: Number(it.price), priceLevel: currentPriceList, note: layId ? `Apartado #${src!.number}` : "", manual: true,
      }));
      setEditingDoc(null);
      setCart(next);
      if (src.customer_name) setCustomerName(src.customer_name);
      if (src.customer_phone) setCustomerWhatsApp(src.customer_phone);
      if (layId) {
        layawayRef.current = { id: src.id, number: src.number };
        if (src.point_id && src.point_id !== pointId && !lockedPoint && pointOk(src.point_id)) setPointId(src.point_id);
        mergePasses(await requestPasses(storeId, src.point_id ?? pointId, "layaway", src.id, next.map((i) => ({ product_id: i.productId, price: i.price, qty: i.qty }))));
        setFromDoc(`📌 Entregando apartado #${src.number} (ya está pagado). Cobra con «Contado»: la caja se ajusta sola con los abonos.`);
      } else {
        quoteRef.current = { id: src.id, number: src.number };
        setFromDoc(`📝 Venta de la cotización #${src.number}. Revisa precios y existencias y cobra.`);
      }
    })();
  }, [storeId, loading, allProducts, productById, pointId, lockedPoint, currentPriceList, mergePasses]);

  function addComboLines(add: Array<{ productId: string; name: string; qty: number; price: number }>, passes: Passes, comboName: string) {
    setCart((prev) => [...prev, ...add.filter((a) => !prev.some((p) => p.productId === a.productId)).map((a) => ({
      productId: a.productId, name: a.name, qty: a.qty, price: a.price, priceLevel: currentPriceList, note: `Combo ${comboName}`, manual: true,
    }))]);
    mergePasses(passes);
    playTone("pop", 0.3);
  }
  function applyPrices(prices: Record<string, number>, passes: Passes, note: string) {
    setCart((prev) => prev.map((i) => (prices[i.productId] !== undefined ? { ...i, price: prices[i.productId], manual: true, note: i.note || note } : i)));
    mergePasses(passes);
  }
  function clearAfterLayaway() {
    setCart([]);
    setCustomerNote("");
    setSelectedClientId("");
    setPayment(EMPTY_PAYMENT);
    forgetApproval();
  }
  const holdLayaway = () => { if (layawayRef.current) void supabaseBrowser().rpc("erp_layaway_hold", { p_id: layawayRef.current.id }); };

  const lines: CartLine[] = useMemo(() => cart.map((item) => {
    const p = productById.get(item.productId);
    return {
      ...item,
      image: p?.image_url ?? null,
      stock: pointStock ? pointStock.get(item.productId) ?? 0 : p?.stock ?? null,
      levels: p ? ([1, 2, 3, 4, 5] as const).map((l) => priceOf(p, l)) : [item.price, item.price, item.price, item.price, item.price],
    };
  }), [cart, productById, pointStock, priceOf]);
  const listTotal = lines.reduce((sum, l) => sum + (l.levels[l.priceLevel - 1] ?? l.price) * l.qty, 0);
  const units = cart.reduce((sum, i) => sum + i.qty, 0);

  async function askApproval(productId: string, note: string) {
    const item = cart.find((i) => i.productId === productId);
    if (!item) return;
    const res = await requestApproval(productId, item.price, item.qty, note);
    if (!res.ok) await Swal.fire({ icon: "error", title: "No se pudo pedir la autorización", text: res.message, background: "var(--t-bg-base)", color: "var(--t-text)" });
    else if (res.notNeeded) void Swal.fire({ icon: "success", title: "No hace falta", text: "Ese precio está dentro de tu límite.", timer: 1400, showConfirmButton: false, background: "var(--t-bg-base)", color: "var(--t-text)" });
    else playTone("pop", 0.4);
  }

  /** Deja la venta en espera (el cliente fue por la billetera) y limpia el carrito para atender a otro. */
  function holdSale() {
    if (!cart.length || editingDoc) return;
    hold({ cart, total, customerName: customerName.trim(), selectedClientId, customerDocument: customerDocument.trim(), customerWhatsApp: customerWhatsApp.trim(), customerNote: customerNote.trim(), approvals: cartApprovals });
    setCart([]);
    setCustomerNote("");
    setSelectedClientId("");
    setPayment(EMPTY_PAYMENT);
    forgetApproval();
    playTone("pop", 0.4);
  }

  function resumeSale(id: string) {
    if (editingDoc) return;
    if (cart.length) holdSale();
    const h = take(id);
    if (!h) return;
    setCart(h.cart.map((i) => ({ ...i, priceLevel: Math.min(5, Math.max(1, i.priceLevel)) as PriceLevel })));
    void restoreApprovals(h.approvals);
    setSelectedClientId(h.selectedClientId);
    window.setTimeout(() => {
      setCustomerName(h.customerName || DEFAULT_CLIENT_NAME);
      setCustomerDocument(h.customerDocument);
      setCustomerWhatsApp(h.customerWhatsApp);
      setCustomerNote(h.customerNote);
    }, 0);
  }

  /** Vuelve al buscador para el siguiente producto (el texto queda seleccionado: se escribe encima). */
  function goSearch() {
    const el = searchRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }

  /**
   * Agrega un producto (o suma uno si ya está). Con el lector de códigos se queda en el buscador;
   * al tocarlo, el cursor salta a su cantidad → Enter al precio → Enter de vuelta a buscar.
   */
  function addProduct(product: Product, scanned = false, qty = 1, fromPicker = false) {
    playTone(scanned ? "escaner" : "pop", scanned ? 0.6 : 0.25);
    const had = cart.find((item) => item.productId === product.id)?.qty ?? 0;
    window.clearTimeout(flashTimer.current);
    setFlash({ id: product.id, text: fromPicker
      ? (had ? `Ya tenías ${had} · ahora ${had + qty}. Revisa el precio aquí.` : `Agregado ${qty} · revisa el precio o cámbialo aquí`)
      : had ? `Ya tenías ${had} · ahora ${had + qty}. Cambia la cantidad si quieres y Enter.` : "Agregado · cantidad y Enter para seguir" });
    flashTimer.current = window.setTimeout(() => setFlash(null), 3200);
    if (fromPicker) {
      // Celular: se abre el carrito y se baja hasta el producto (sin abrir el teclado).
      setCartSheet(true);
      const go = (tries: number) => window.setTimeout(() => {
        const els = document.querySelectorAll<HTMLElement>(`[data-pos-qty="${CSS.escape(product.id)}"]`);
        const el = els[els.length - 1];
        if (!el) { if (tries > 0) go(tries - 1); return; }
        el.scrollIntoView({ block: "center", behavior: "smooth" });
      }, 120);
      go(8);
    } else if (!scanned) focusPosField(product.id, "qty");
    setCart((prev) => {
      const existing = prev.find((item) => item.productId === product.id);
      const price = salePriceOf(product, currentPriceList);
      if (existing) {
        return prev.map((item) =>
          item.productId === product.id ? { ...item, qty: item.qty + qty } : item,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          qty,
          price,
          priceLevel: currentPriceList,
          note: "",
        },
      ];
    });
  }

  /** Al tocar un producto: en celular pregunta la cantidad; en computador lo agrega y salta a su cantidad. */
  function pickProduct(product: Product) {
    if (window.matchMedia("(min-width: 1024px)").matches) addProduct(product);
    else { searchRef.current?.blur(); setPicking(product); }
  }

  /** Carga un documento abierto del punto en el carrito para agregarle o quitarle productos. */
  function startEdit(doc: PosDocument) {
    setCart(
      doc.items.map((it) => ({
        productId: it.product_id,
        name: it.name,
        qty: Number(it.qty),
        price: Number(it.price),
        priceLevel: currentPriceList,
        note: "",
        manual: true,
      })),
    );
    setEditingDoc(doc);
    forgetApproval();
    // Las autorizaciones que ya usó esta venta siguen valiendo al editarla (la base también las reconoce).
    void supabaseBrowser().rpc("erp_price_approvals_for_order", { p_order: doc.order_id }).then(({ data, error }) => {
      if (error || !Array.isArray(data) || data.length === 0) return;
      const used: Record<string, ApprovalState> = {};
      for (const a of data as Array<{ id: string; product_id: string; requested_price: number; decided_by_name: string | null; decision_note: string | null }>) {
        used[a.product_id] = { id: a.id, status: "approved", price: Number(a.requested_price), by: a.decided_by_name, note: a.decision_note, fromOrder: true };
      }
      void restoreApprovals(used);
    });
    setDocumentKind(doc.doc_kind === "factura" ? "factura" : "remision");
    setCustomerNote(doc.customer_note ?? "");
    // El cliente del documento: si está registrado se elige (con su lista, crédito y datos); si no, se dejan
    // su nombre, documento y WhatsApp. Antes quedaba «Consumidor final» aunque la venta tuviera cliente.
    const fold = (t?: string | null) => (t ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
    const docNum = (doc.customer_doc ?? "").replace(/\D/g, "");
    const client = (docNum ? clients.find((c) => (c.document_number ?? "").replace(/\D/g, "") === docNum) : undefined)
      ?? (doc.customer_name && fold(doc.customer_name) !== fold(DEFAULT_CLIENT_NAME) ? clients.find((c) => fold(c.name) === fold(doc.customer_name)) : undefined);
    if (client) {
      setSelectedClientId(client.id);
    } else {
      const keep = { name: doc.customer_name?.trim() || DEFAULT_CLIENT_NAME, whatsapp: doc.customer_whatsapp ?? "", doc: doc.customer_doc ?? "" };
      if (selectedClientId) {
        pendingCustomer.current = keep; // lo aplica el efecto del cliente al quitar el que estaba elegido
        setSelectedClientId("");
      } else {
        setCustomerName(keep.name);
        setCustomerWhatsApp(keep.whatsapp);
        setCustomerDocument(keep.doc);
      }
    }
    const seller = doc.seller_name ? sellersForPoint(sellers, pointId).find((r) => fold(r.name) === fold(doc.seller_name)) : undefined;
    if (seller) setSellerId(seller.user_id);
    // ¿Fue a crédito? Si la venta tiene cuenta por cobrar, se muestra «Crédito» con sus días (si no, contado).
    setPaymentType("contado");
    void supabaseBrowser().from("erp_receivables").select("issue_date,due_date,status").eq("order_id", doc.order_id).neq("status", "void").limit(1)
      .then(({ data }) => {
        const r = (data ?? [])[0] as { issue_date?: string | null; due_date?: string | null } | undefined;
        if (!r) return;
        setPaymentType("credito");
        if (r.issue_date && r.due_date) {
          const days = Math.round((Date.parse(`${r.due_date}T12:00:00`) - Date.parse(`${r.issue_date}T12:00:00`)) / 86400000);
          if (days > 0) setDueDays(days);
        }
      }, () => undefined);
    void Swal.fire({
      icon: "info",
      title: `Editando ${doc.doc_number ?? `#${doc.receipt_no}`}`,
      text: "Agrega o quita productos y pulsa “Guardar cambios”.",
      timer: 1800,
      showConfirmButton: false,
      background: "var(--t-bg-base)",
      color: "var(--t-text)",
    });
  }

  /**
   * Venta sin conexión (o con la base caída). En un punto electrónico, «Factura» se hace como factura de
   * contingencia en papel con un número separado por este equipo; si no hay números, se emite al volver.
   */
  async function offlineSale() {
    if (!store) return;
    let kind: PosDraftKind = documentKind;
    // Modo práctica: nunca se usan números reales de la DIAN.
    const practice = net.simulated;
    if (documentKind === "factura" && fiscalOn) {
      const next = practice
        ? { block: { prefix: "PRUEBA-" }, number: getDrafts(store.id).filter((d) => d.practice).length + 1 }
        : pool ? availableNumbers(pool, store.id)[0] : null;
      const res = await Swal.fire({
        icon: "question",
        title: "Factura sin conexión",
        html: next
          ? `Se imprime una <b>factura de contingencia</b> (papel) con el número <b>${next.block.prefix}${next.number}</b>. Cuando vuelva la conexión se registra y se envía sola a la DIAN.<br/><small>${practice ? "🎓 Práctica: número de prueba, no se registra." : `Quedan ${contingencyLeft} números en este equipo.`}</small>`
          : `Este equipo no tiene números de contingencia${pool?.info.reason ? `: ${pool.info.reason}` : "."}<br/>La factura electrónica se emitirá apenas vuelva la conexión; al cliente se le entrega un comprobante provisional.<br/><small>Para quedar en regla sin internet, carga la numeración de contingencia en Centro fiscal → Numeración.</small>`,
        showDenyButton: true,
        showCancelButton: true,
        confirmButtonText: next ? "🧾 Factura de contingencia" : "Factura al volver la conexión",
        denyButtonText: "Remisión",
        cancelButtonText: "Volver",
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#8b5cf6",
        denyButtonColor: "#f59e0b",
      });
      if (res.isDismissed) return;
      kind = res.isDenied ? "remision" : next ? "contingencia" : "factura";
    }
    // Sin conexión no se puede revisar el mínimo de descuento: se avisa (la base lo revisa al registrarla).
    const discounted = cart.filter((i) => {
      const p = productById.get(i.productId);
      return p && i.price < priceOf(p, i.priceLevel);
    });
    if (discounted.length) {
      const go = await Swal.fire({
        icon: "warning",
        title: "Hay precios con descuento",
        html: `${discounted.map((i) => `• ${i.name.replace(/[<>&]/g, "")}`).join("<br/>")}<br/><br/><small>Sin conexión no se puede revisar tu mínimo permitido. Si quedó por debajo, la venta quedará para autorizar cuando vuelva la conexión.</small>`,
        showCancelButton: true,
        confirmButtonText: "Guardar así",
        cancelButtonText: "Revisar precios",
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#f59e0b",
      });
      if (!go.isConfirmed) return;
    }
    await storeDraft(kind);
  }

  async function storeDraft(kind: PosDraftKind) {
    if (!store) return;
    const practice = net.simulated;
    let fiscalNumber: PosDraftFiscal | null = null;
    if (kind === "contingencia" && practice) {
      const n = getDrafts(store.id).filter((d) => d.practice).length + 1;
      fiscalNumber = { block_id: "practica", range_id: "practica", number: n, prefix: "PRUEBA-", full_number: `PRUEBA-${n}`, environment: "sandbox" };
    } else if (kind === "contingencia") {
      fiscalNumber = await takeContingencyNumber(store.id, pointId);
      if (!fiscalNumber) {
        await Swal.fire({ icon: "warning", title: "Se acabaron los números de contingencia", text: "Este equipo ya usó todos sus números. Haz la venta como «Factura al volver la conexión» o como remisión.", background: "#0b0b0b", color: "#fff", confirmButtonColor: "#f59e0b" });
        return;
      }
    }
    const pay = paymentSummary(payment, total);
    const point = points.find((p) => p.id === pointId);
    const seller = sellers.find((s) => s.user_id === sellerId);
    const sold = cart;
    const { draft, durable } = await saveDraft({
      storeId: store.id,
      cart: sold.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty, price: i.price, priceLevel: i.priceLevel, note: i.note, taxRate: Number(productById.get(i.productId)?.tax_rate ?? 0) })),
      total, customerName: customerName.trim(), customerNote: customerNote.trim(),
      customerWhatsApp: customerWhatsApp.trim(), customerDocument: customerDocument.trim(), selectedClientId,
      documentKind: kind === "remision" ? "remision" : "factura", kind, pointId, pointName: point?.name, sellerId, sellerName: seller?.name,
      approvals: cartApprovals,
      payment: paymentType === "contado" ? { method: pay.method, parts: pay.parts, received: pay.received, change: pay.change } : undefined,
      fiscal: fiscalNumber ?? undefined,
      deviceId: deviceId(),
      practice: practice || undefined,
    });
    if (!durable) {
      // El navegador no dejó guardarla en el equipo (modo privado, sin espacio…): NO se da por guardada.
      await removeDraft(store.id, draft.id);
      if (fiscalNumber && !practice) await giveBackContingencyNumber(store.id, pointId, fiscalNumber);
      await Swal.fire({
        icon: "error",
        title: "La venta NO se pudo guardar en este equipo",
        html: "Este navegador no deja guardar datos (modo privado o sin espacio). <b>Anota la venta en papel</b> o usa otro navegador/equipo.<br/><small>El carrito sigue intacto.</small>",
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#ef4444",
      });
      return;
    }
    forgetCurrentSale();
    if (draftId) await removeDraft(store.id, draftId);
    // Las existencias del punto bajan ya en este equipo (para no vender dos veces lo mismo sin conexión).
    if (pointStock && pointId) {
      const next = new Map(pointStock);
      for (const i of sold) next.set(i.productId, Math.max(0, (next.get(i.productId) ?? 0) - i.qty));
      setPointStock(next);
      if (!practice) void cacheSave(`stock:${store.id}:${pointId}`, [...next]);
    }
    setDraftId(null);
    setCart([]);
    setCustomerNote("");
    setSelectedClientId("");
    setPayment(EMPTY_PAYMENT);
    forgetApproval();
    playTone("caja-registradora", 0.5);
    const change = paymentType === "contado" && pay.change > 0 ? `<br/><b style="color:#22c55e">💵 Vuelto: ${money(pay.change)}</b>` : "";
    // Impresora directa con «imprimir al cobrar»: sale sola (sin conexión también funciona).
    const printer = getPrinterSettings();
    const autoPrinted = isDirect(printer) && printer.autoPrint;
    if (autoPrinted) printDraft(draft);
    const res = await Swal.fire({
      icon: "success",
      title: practice ? "🎓 Venta de práctica guardada" : fiscalNumber ? `Factura de contingencia ${fiscalNumber.full_number}` : "Venta guardada sin conexión",
      html: practice ? `<b>Total:</b> ${money(total)}${change}<br/><small>Es una práctica: no se registra y se borra al terminar.</small>` : `${fiscalNumber ? "<b>Entrégale al cliente la factura impresa.</b><br/>" : ""}<b>Total:</b> ${money(total)}${change}<br/><small>Quedó guardada en este equipo y se registra sola cuando vuelva la conexión${fiscalNumber ? " (y se envía a la DIAN)" : ""}.</small>`,
      showCancelButton: true,
      confirmButtonText: autoPrinted ? "🖨️ Reimprimir" : fiscalNumber ? "🖨️ Imprimir factura" : "🖨️ Imprimir comprobante",
      cancelButtonText: "Seguir vendiendo",
      background: "#0b0b0b",
      color: "#fff",
      confirmButtonColor: "#22c55e",
    });
    if (res.isConfirmed) printDraft(draft);
  }

  function printDraft(d: PosDraft) {
    if (!store) return;
    // Paso «imprimir» del simulacro mensual.
    if (d.practice) window.dispatchEvent(new Event(PRACTICE_PRINT_EVENT));
    const ctx = { storeName: store.name, contingency: pool?.info ?? null, size: printSize };
    void printLocalTicket(ticketFromDraft(d, ctx), printSize, () => printOfflineReceipt(offlineReceiptHtml(d, ctx)));
  }

  function loadDraft(d: PosDraft) {
    if (cart.length && !window.confirm("Tienes productos en el carrito. ¿Reemplazarlos por el borrador?")) return;
    setEditingDoc(null);
    setCart(d.cart.map((i) => ({ ...i, priceLevel: (Math.min(5, Math.max(1, i.priceLevel)) as PriceLevel) })));
    void restoreApprovals(d.approvals);
    setCustomerName(d.customerName || DEFAULT_CLIENT_NAME);
    setCustomerNote(d.customerNote);
    setCustomerWhatsApp(d.customerWhatsApp);
    setCustomerDocument(d.customerDocument);
    setSelectedClientId(d.selectedClientId);
    setDocumentKind(d.documentKind);
    if (!lockedPoint && pointOk(d.pointId)) setPointId(d.pointId!);
    if (d.sellerId) setSellerId(d.sellerId);
    if (d.payment) {
      setPaymentType("contado");
      setPayment({
        method: d.payment.method as PayMethod,
        received: d.payment.received,
        parts: d.payment.method === "mixto" ? d.payment.parts.map((p) => ({ method: p.method as PayPart["method"], amount: p.amount })) : [],
      });
    }
    setDraftId(d.id);
    void Swal.fire({ icon: "info", title: "Borrador cargado", text: "Revisa precios y existencias y pulsa el botón para registrarla.", timer: 2200, showConfirmButton: false, background: "var(--t-bg-base)", color: "var(--t-text)" });
  }

  /** Deja el POS listo para una venta nueva: sin productos, en consumidor final, de contado y con quien atiende como vendedor. */
  function resetForNewSale() {
    setEditingDoc(null);
    forgetApproval();
    setCart([]);
    setCustomerNote("");
    setPayment(EMPTY_PAYMENT);
    setPaymentType("contado");
    if (selectedClientId) {
      setSelectedClientId(""); // el efecto del cliente vuelve a «Consumidor final»
    } else {
      setCustomerName(DEFAULT_CLIENT_NAME);
      setCustomerDocument("");
      setCustomerWhatsApp("");
      setCustomerEmail("");
    }
    const ofPoint = sellersForPoint(sellers, pointId);
    setSellerId(ofPoint.find((r) => r.user_id === meId)?.user_id || ofPoint[0]?.user_id || "");
  }

  function cancelEdit() {
    resetForNewSale();
  }

  async function saveEdit(doc: PosDocument) {
    if (cart.length === 0) {
      await Swal.fire({ icon: "warning", title: "El documento no puede quedar vacío", background: "var(--t-bg-base)", color: "var(--t-text)" });
      return;
    }
    setSaving(true);
    try {
      const sb = supabaseBrowser();
      const { error } = await sb.rpc("erp_pos_order_set_items", {
        p_order: doc.order_id,
        p_items: cart.map((item) => ({ product_id: item.productId, qty: item.qty, price: item.price })),
        p_customer_name: customerName.trim() || null,
        p_customer_note: customerNote.trim(),
      });
      if (error) throw error;
      if (customerDocument.trim() !== (doc.customer_doc ?? "")) {
        await sb.rpc("erp_pos_set_customer_doc", { p_token: doc.token, p_doc: customerDocument.trim() });
      }
      // Vendedor: si se cambió al editar, también se guarda (20261315).
      let sellerNote = "";
      if (sellerId) {
        const { error: sellerError } = await sb.rpc("erp_pos_order_set_seller", { p_order: doc.order_id, p_seller: sellerId });
        if (sellerError) {
          sellerNote = /erp_pos_order_set_seller|Could not find the function|schema cache/i.test(sellerError.message)
            ? "<br/><small style=\"color:#f59e0b\">El vendedor no se cambió: falta correr la migración 20261315.</small>"
            : `<br/><small style="color:#f59e0b">El vendedor no se cambió: ${sellerError.message.replace(/[<>&]/g, "")}</small>`;
        }
      }
      const label = doc.doc_number ?? `#${doc.receipt_no}`;
      const savedTotal = total;
      const sellerName = sellers.find((r) => r.user_id === sellerId)?.name ?? "";
      resetForNewSale();
      setDocsRefresh((n) => n + 1);
      const res = await Swal.fire({
        icon: "success",
        title: `${label} actualizado`,
        html: `<b>Total:</b> ${money(savedTotal)}${sellerName && !sellerNote ? `<br/><b>Vendedor:</b> ${sellerName.replace(/[<>&]/g, "")}` : ""}${sellerNote}<br/><small>El POS quedó listo para una venta nueva.</small>`,
        showCancelButton: true,
        confirmButtonText: "Ver e imprimir",
        cancelButtonText: "Nueva venta",
        background: "var(--t-bg-base)",
        color: "var(--t-text)",
        confirmButtonColor: "#22c55e",
      });
      if (res.isConfirmed) void reprintOrder(doc.token, printSize);
    } catch (err: unknown) {
      await Swal.fire({
        icon: "error",
        title: "No se pudo guardar el documento",
        text: posErrorText(err),
        background: "var(--t-bg-base)",
        color: "var(--t-text)",
      });
    } finally {
      setSaving(false);
    }
  }

  // Candado del cobro: un doble toque, o «Cobrar» + F4, no crea la venta dos veces (las confirmaciones tardan).
  const charging = useRef(false);
  async function createInvoice() {
    if (charging.current || saving) return;
    charging.current = true;
    try {
      await createInvoiceOnce();
    } finally {
      charging.current = false;
    }
  }

  async function createInvoiceOnce() {
    if (!store) return;
    if (cart.length === 0) {
      await Swal.fire({
        icon: "warning",
        title: "Carrito vacío",
        text: "Agrega al menos un producto para crear la factura.",
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#f59e0b",
      });
      return;
    }

    if (!customerName.trim()) {
      await Swal.fire({
        icon: "warning",
        title: "Nombre del cliente requerido",
        text: "Escribe el nombre del cliente antes de generar la factura.",
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#f59e0b",
      });
      return;
    }

    const blocked = lines.filter((l) => ["blocked", "pending"].includes(lineStatus(l, floors, approvals[l.productId])));
    if (blocked.length) {
      await Swal.fire({
        icon: "warning",
        title: "Hay precios por autorizar",
        html: `${blocked.map((l) => `• ${l.name.replace(/[<>&]/g, "")}`).join("<br/>")}<br/><br/><small>Sube el precio hasta tu límite o toca «🔓 Pedir autorización» en el producto.</small>`,
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#f59e0b",
      });
      return;
    }
    const pay = paymentSummary(payment, total);
    if (paymentType === "contado" && payment.method === "mixto" && pay.missing > 0) {
      await Swal.fire({ icon: "warning", title: "Falta completar el pago", text: `Faltan ${money(pay.missing)} para cubrir el total.`, background: "#0b0b0b", color: "#fff", confirmButtonColor: "#f59e0b" });
      return;
    }

    if (editingDoc) return saveEdit(editingDoc);

    if (paymentType === "credito" && !posPerms.credit) {
      await Swal.fire({ icon: "info", title: "Sin permiso para vender a crédito", text: "Pídele a la tienda madre el permiso «Vender a crédito», o cobra de contado.", background: "#0b0b0b", color: "#fff", confirmButtonColor: "#f59e0b" });
      return;
    }
    // Sin internet o con la base caída: la venta se guarda como borrador (el crédito necesita validar el cupo en línea).
    if (!canReachData()) {
      if (paymentType === "credito") {
        await Swal.fire({ icon: "warning", title: net.online ? "El crédito necesita la base de datos" : "El crédito necesita internet", text: "Para vender a crédito hay que revisar el cupo del cliente. Cambia a contado o espera la conexión.", background: "#0b0b0b", color: "#fff", confirmButtonColor: "#f59e0b" });
        return;
      }
      return offlineSale();
    }

    if (documentKind === "factura" && fiscalOn && fiscal && !fiscal.ready) {
      await Swal.fire({
        icon: "error",
        title: "Este punto no está listo para facturar",
        html: `<div style="text-align:left">${fiscal.missing.map((m) => `• ${m}`).join("<br/>")}</div><br/><small>Puedes hacer una remisión mientras se completa la configuración.</small>`,
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#ef4444",
      });
      return;
    }

    // Venta a crédito: debe ser un tercero registrado y respetar su cupo.
    let creditOverride = false;
    let registerCredit = false;
    if (paymentType === "credito") {
      if (!selectedClient) {
        await Swal.fire({ icon: "warning", title: "Elige el cliente", text: "Para vender a crédito busca y selecciona un cliente registrado (o créalo con «Guardar como cliente nuevo»).", background: "#0b0b0b", color: "#fff", confirmButtonColor: "#f59e0b" });
        return;
      }
      // Nunca a Consumidor final ni a un cliente sin cédula/NIT (20261334; la base también lo impide).
      const why = creditBlockReason(selectedClient);
      if (why) {
        await Swal.fire({ icon: "warning", title: "No se puede vender a crédito", text: why, background: "#0b0b0b", color: "#fff", confirmButtonColor: "#f59e0b" });
        return;
      }
      let state = creditState && creditState.for === selectedClient.id && creditState.amount === total ? creditState : null;
      if (!state && !creditUnavailable) {
        const { data, error } = await supabaseBrowser().rpc("erp_credit_check", { p_customer: selectedClient.id, p_amount: total });
        if (error && !/erp_credit_check|Could not find the function|schema cache/i.test(error.message)) {
          await Swal.fire({ icon: "error", title: "No se pudo validar el crédito", text: error.message, background: "#0b0b0b", color: "#fff" });
          return;
        }
        state = error ? null : { ...(data as CreditState), for: selectedClient.id, amount: total };
      }
      if (!state) {
        const go = await Swal.fire({ icon: "warning", title: "Cartera no disponible", text: "La venta quedará marcada como crédito, pero no se registrará en cartera hasta ejecutar la migración 20261018_terceros_cartera.sql. ¿Continuar?", showCancelButton: true, confirmButtonText: "Continuar", cancelButtonText: "Cancelar", background: "#0b0b0b", color: "#fff", confirmButtonColor: "#f59e0b" });
        if (!go.isConfirmed) return;
      } else if (!state.can_sell) {
        if (!state.can_override) {
          await Swal.fire({ icon: "error", title: "Crédito no aprobado", html: `${state.reason ?? "No se puede vender a crédito."}<br/><small>Disponible: <b>${money(state.available)}</b> · Venta: <b>${money(total)}</b></small><br/><small>Pide autorización a un usuario con permiso de Créditos.</small>`, background: "#0b0b0b", color: "#fff", confirmButtonColor: "#ef4444" });
          return;
        }
        const go = await Swal.fire({ icon: "warning", title: "¿Autorizar venta a crédito?", html: `${state.reason}<br/><small>Disponible: <b>${money(state.available)}</b> · Venta: <b>${money(total)}</b>${state.overdue > 0 ? ` · Vencido: <b>${money(state.overdue)}</b>` : ""}</small><br/><small>Quedará registrado en auditoría con tu usuario.</small>`, showCancelButton: true, confirmButtonText: "Autorizar", cancelButtonText: "Cancelar", background: "#0b0b0b", color: "#fff", confirmButtonColor: "#f59e0b" });
        if (!go.isConfirmed) return;
        creditOverride = true;
        registerCredit = true;
      } else {
        registerCredit = true;
      }
    }

    // Apartado que se entrega: sus unidades estaban reservadas; se sueltan para que la venta las descuente.
    if (layawayRef.current && !editingDoc) {
      const { data: rel, error: relErr } = await supabaseBrowser().rpc("erp_layaway_release", { p_id: layawayRef.current.id, p_point: pointId || null });
      const ok = rel as { ok?: boolean; error?: string } | null;
      if (relErr || !ok?.ok) {
        await Swal.fire({ icon: "error", title: "No se pudo entregar el apartado", text: relErr?.message ?? ok?.error, background: "#0b0b0b", color: "#fff" });
        return;
      }
    }

    // Antes de guardar se revisa contra la base: otra persona pudo vender esas unidades hace un momento.
    if (pointId && !editingDoc) {
      const short = await checkStockNow(store.id, pointId, cart.map((i) => ({ product_id: i.productId, qty: i.qty, name: i.name })));
      if (short.length) {
        const fix = await Swal.fire({
          icon: "warning",
          title: "Las existencias cambiaron",
          html: `${shortListHtml(short)}<br><small>Otra persona acaba de vender o trasladar. ¿Ajusto el carrito a lo que queda?</small>`,
          showCancelButton: true, confirmButtonText: "Ajustar y revisar", cancelButtonText: "Volver al carrito",
          background: "#0b0b0b", color: "#fff", confirmButtonColor: "#f59e0b",
        });
        if (fix.isConfirmed) {
          const left = new Map(short.map((x) => [x.product_id, x.available]));
          setCart((prev) => prev.flatMap((item) => {
            const max = left.get(item.productId);
            if (max === undefined) return [item];
            return max > 0 ? [{ ...item, qty: Math.min(item.qty, max) }] : [];
          }));
          setPointStock((cur) => {
            const next = new Map(cur ?? []);
            for (const x of short) { if (x.available > 0) next.set(x.product_id, x.available); else next.delete(x.product_id); }
            return next;
          });
        }
        holdLayaway();
        return;
      }
    }

    // Precio por debajo del costo (20261225): se avisa antes de cobrar y la venta queda registrada para el dueño.
    // Con el punto (20261323): compara contra el mismo costo con que se guarda la ganancia de la venta.
    if (!editingDoc) {
      const items = cart.map((i) => ({ product_id: i.productId, price: i.price }));
      const withPoint = await supabaseBrowser().rpc("erp_below_cost_check", { p_store: store.id, p_items: items, p_point: pointId || null });
      // Base sin 20261323 todavía: la versión de antes (sin punto).
      const low = withPoint.error ? (await supabaseBrowser().rpc("erp_below_cost_check", { p_store: store.id, p_items: items })).data : withPoint.data;
      const list = Array.isArray(low) ? (low as Array<{ name: string }>) : [];
      if (list.length) {
        const go = await Swal.fire({
          icon: "warning",
          title: "Precio por debajo del costo",
          html: `<div style="text-align:left;font-size:13px;line-height:1.6">${list.map((l) => `• <b>${l.name.replace(/[<>&]/g, "")}</b>`).join("<br>")}</div><br><small>Con este precio se pierde plata. Si sigues, la venta queda registrada y se le avisa al administrador.</small>`,
          showCancelButton: true, confirmButtonText: "Vender así", cancelButtonText: "Revisar precio",
          background: "#0b0b0b", color: "#fff", confirmButtonColor: "#ef4444", reverseButtons: true,
        });
        if (!go.isConfirmed) { holdLayaway(); return; }
      }
    }

    setSaving(true);
    let receiptWindow: Window | null = null;
    const printer = getPrinterSettings();
    const directPrinter = isDirect(printer);
    let createdToken: string | null = null;

    try {
      let siigoTrackingWarning: string | null = null;
      const payload = cart.map((item) => ({
        product_id: item.productId,
        description: item.name,
        qty: item.qty,
        price: item.price,
        sku: item.productId,
      }));
 
      const sb = supabaseBrowser();
      // Se abre la pestaña ya (los navegadores bloquean ventanas abiertas después de esperar)
      // y se carga el comprobante cuando el documento tiene su número del punto.
      // Con impresora directa no se abre la pestaña: el tiquete sale solo (o con el botón «Imprimir»).
      receiptWindow = directPrinter ? null : window.open("", "_blank");
      const { data, error } = await sb.rpc("create_order_from_cart", {
        p_store_id: store.id,
        p_catalog_type: "retail",
        p_items: payload,
        p_customer_name: customerName.trim(),
        p_customer_note: customerNote.trim(),
        p_customer_whatsapp: customerWhatsApp.trim() || null,
      });
 
      if (error) throw error;
      const token = (data as { token?: string } | null)?.token;
      if (!token) throw new Error("No se generó token de factura.");
      createdToken = token;
      // Ya es una venta: si se recarga o se sale antes de cerrar el aviso, no se vuelve a recuperar.
      forgetCurrentSale();
 
      let docNumber = "";
      let dian: DoneSale["dian"] = null;
      const notes: DoneSale["notes"] = [];
      const electronic = documentKind === "factura" && fiscalOn;
      if (electronic) {
        idemKey.current ??= newIdempotencyKey("pos");
        let issued: { document: { full_number: string; status: string; environment: string }; send: { ok: boolean; status: string | null; message: string } | null } | null = null;
        while (!issued) {
          try {
            issued = await fiscalApi("/api/fiscal/pos/invoice", {
              store_id: store.id, token, point_id: pointId || null, seller_id: sellerId || null,
              customer_id: selectedClient?.id ?? null, customer_doc: customerDocument.trim() || null,
              idempotency_key: idemKey.current, payment_form: paymentType === "credito" ? "credit" : "cash",
            });
          } catch (fiscalError) {
            const choice = await Swal.fire({
              icon: "error",
              title: "No se pudo emitir la factura electrónica",
              text: fiscalErrorText(fiscalError),
              background: "#0b0b0b",
              color: "#fff",
              showDenyButton: true,
              showCancelButton: true,
              confirmButtonText: "Reintentar",
              denyButtonText: "Guardar como remisión",
              cancelButtonText: "Dejar pendiente",
              confirmButtonColor: "#8b5cf6",
              denyButtonColor: "#f59e0b",
            });
            if (choice.isConfirmed) continue;
            if (choice.isDenied) {
              const { data: tag, error: tagError } = await sb.rpc("erp_tag_order", { p_store: store.id, p_token: token, p_point: pointId || null, p_seller: sellerId || null, p_kind: "remision" });
              if (tagError) throw tagError;
              docNumber = (tag as { doc_number?: string } | null)?.doc_number ?? "";
              dian = { tone: "warn", text: "📄 Se guardó como remisión: queda en «Por facturar»", fix: { href: "/dashboard/fiscal?tab=pendientes", label: "Ver" } };
            } else {
              dian = { tone: "bad", text: "⚠️ Quedó sin factura electrónica: factúrala en «Por facturar»", fix: { href: "/dashboard/fiscal?tab=pendientes", label: "Ir" } };
            }
            break;
          }
        }
        if (issued) {
          docNumber = issued.document.full_number;
          const env = issued.document.environment === "production" ? "" : " · 🧪 pruebas";
          const look = { href: `/dashboard/fiscal?tab=documentos&q=${encodeURIComponent(issued.document.full_number)}` };
          dian = !issued.send
            ? { tone: "warn", text: `⏳ En cola: se envía sola a la DIAN${env}` }
            : issued.send.status === "ACCEPTED"
              ? { tone: "ok", text: `✅ Aceptada por la DIAN${env}` }
              : issued.send.status === "SENT"
                ? { tone: "ok", text: `📤 Enviada · la DIAN responde en unos minutos${env}` }
                : issued.send.status === "REJECTED"
                  ? { tone: "bad", text: `⛔ Rechazada: ${issued.send.message}`, fix: { ...look, label: "Arreglar" } }
                  : { tone: "warn", text: `⏳ ${issued.send.message}${env}`, fix: { ...look, label: "Ver" } };
        }
        idemKey.current = null;
        if (customerDocument.trim()) await sb.rpc("erp_pos_set_customer_doc", { p_token: token, p_doc: customerDocument.trim() });
      } else if (pointId || sellerId) {
        // Punto, vendedor y número del documento. Si falla NO se sigue en silencio (antes la venta quedaba como
        // borrador, sin punto ni vendedor): se muestra el motivo y se puede reintentar.
        for (;;) {
          const { data: tag, error: tagError } = await sb.rpc("erp_tag_order", {
            p_store: store.id,
            p_token: token,
            p_point: pointId || null,
            p_seller: sellerId || null,
            p_kind: documentKind,
          });
          if (!tagError) {
            docNumber = (tag as { doc_number?: string } | null)?.doc_number ?? "";
            break;
          }
          const retry = await Swal.fire({
            icon: "error",
            title: "La venta se creó, pero sin punto ni vendedor",
            html: /erp_order_meta_doc_unique|duplicate key/i.test(String(tagError.message ?? ""))
              ? `El número que le toca a este punto (<b>${`${tagError.details ?? ""} ${tagError.message ?? ""}`.match(/, ([^,()]+)\) already exists/)?.[1]?.replace(/[<>&]/g, "") ?? ""}</b>) ya lo tiene otra venta: dos puntos comparten el mismo prefijo.<br/><small>Dale a este punto un prefijo propio (o sube su consecutivo) en <b>Editar prefijos y puntos</b> y reintenta.</small>`
              : `No se pudo guardar el punto, el vendedor y el número de la ${documentKind === "factura" ? "factura" : "remisión"}.<br/><small>${String(tagError.message ?? tagError).replace(/[<>&]/g, "")}</small>`,
            background: "#0b0b0b",
            color: "#fff",
            showCancelButton: true,
            confirmButtonText: "Reintentar",
            cancelButtonText: "Dejarla así",
            confirmButtonColor: "#8b5cf6",
          });
          if (!retry.isConfirmed) {
            notes.push({ tone: "warn", text: "⚠️ Quedó sin punto ni vendedor: revísala en Pedidos." });
            break;
          }
        }
        if (customerDocument.trim()) {
          // Permite buscar el documento por cédula/NIT; si el SQL no está aplicado se ignora.
          await sb.rpc("erp_pos_set_customer_doc", { p_token: token, p_doc: customerDocument.trim() });
        }
      }

      if (paymentType === "contado" && docNumber) {
        // Forma de pago y vuelto (si falta la migración 20261115 se ignora).
        await sb.rpc("erp_pos_set_payment", { p_token: token, p_payment: pay }).then(() => null, () => null);
      }

      if (registerCredit && selectedClient) {
        const { data: reg, error: regError } = await sb.rpc("erp_credit_register", {
          p_store: store.id,
          p_token: token,
          p_customer: selectedClient.id,
          p_days: dueDays,
          p_override: creditOverride,
        });
        if (regError) {
          notes.push({ tone: "warn", text: `⚠️ El documento se creó, pero no se registró en cartera: ${regError.message}` });
        } else {
          const due = (reg as { due_date?: string } | null)?.due_date;
          if (due) notes.push({ tone: "info", text: `💳 A crédito: vence el ${ddmmyyyy(new Date(`${due}T12:00:00`))}` });
          setCreditState(null);
        }
      }

      // El comprobante sugiere al imprimir el tamaño elegido en el POS.
      const invoiceUrl = `${window.location.origin}/pedido/${token}?formato=${printSize === "carta" ? "carta" : "t80"}`;
      if (!directPrinter) {
        if (receiptWindow && !receiptWindow.closed) receiptWindow.location.href = invoiceUrl;
        else window.open(invoiceUrl, "_blank");
      } else if (printer.autoPrint) {
        void printOrderDirect(token, printSize).then((r) => reportPrintFailure(r, () => window.open(invoiceUrl, "_blank")));
      }
      setDocsRefresh((n) => n + 1);
 
      if (!electronic && requestElectronicInvoice && documentKind === "factura" && siigoConfigured) {
        try {
          const { data: sessionData, error: sessionError } = await supabaseBrowser().auth.getSession();
          if (sessionError) throw sessionError;
          const siigoResponse = await fetch("/api/siigo/invoice", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${sessionData.session?.access_token ?? ""}`,
            },
            body: JSON.stringify({
              store_id: store.id,
              order_id: token,
              document_id: token,
              payload: {
                document_type: documentKind,
                customer: {
                  name: customerName.trim(),
                  document: customerDocument.trim() || "CF",
                  email: customerEmail.trim() || undefined,
                  mobile: customerWhatsApp.trim() || undefined,
                },
                items: payload,
                notes: customerNote.trim(),
                payment_type: paymentType,
                due_days: paymentType === "credito" ? dueDays : 0,
                currency_code: "COP",
              },
            }),
          });
 
          const siigoData = await siigoResponse.json();
          if (!siigoData.ok) {
            await Swal.fire({
              icon: "warning",
              title: "Factura electrónica no creada",
              text: String(siigoData.error || "No se pudo generar la factura electrónica."),
              background: "#0b0b0b",
              color: "#fff",
              confirmButtonColor: "#f59e0b",
            });
          } else if (siigoData.warning) {
            siigoTrackingWarning = String(siigoData.warning);
          }
        } catch (siigoError) {
          await Swal.fire({
            icon: "warning",
            title: "Factura electrónica no creada",
            text: String((siigoError as Error)?.message ?? siigoError),
            background: "#0b0b0b",
            color: "#fff",
            confirmButtonColor: "#f59e0b",
          });
        }
      }

      const kindLabel = documentKind === "factura" ? "Factura" : "Remisión";
      if (siigoTrackingWarning) notes.push({ tone: "info", text: siigoTrackingWarning });
      // Pantalla de «Listo»: el número, el vuelto grande, la DIAN en palabras e imprimir / WhatsApp / nueva venta.
      setCheckout(false);
      setDoneSale({
        kindLabel, docNumber, total, dian, notes, token,
        change: paymentType === "contado" ? pay.change : 0,
        payLabel: paymentType === "credito" ? "💳 Crédito" : payment.method === "efectivo" ? PAY_LABEL.efectivo : PAY_LABEL[payment.method],
        customerName: customerName.trim(),
        customerPhone: customerWhatsApp.trim() || selectedClient?.mobile || "",
        sellerName: sellerId ? sellers.find((r) => r.user_id === sellerId)?.name ?? null : null,
        receiptUrl: invoiceUrl, direct: directPrinter, autoPrint: printer.autoPrint, printSize, storeName: store.name,
      });

      // Apartado entregado / cotización vendida: queda ligado a la venta (y la caja se compensa con los abonos).
      if (createdToken && layawayRef.current) {
        await supabaseBrowser().rpc("erp_layaway_complete", { p_id: layawayRef.current.id, p_order_token: createdToken }).then(() => null, () => null);
        layawayRef.current = null;
      }
      if (createdToken && quoteRef.current) {
        await supabaseBrowser().rpc("erp_quote_set_status", { p_id: quoteRef.current.id, p_status: "accepted", p_order_token: createdToken }).then(() => null, () => null);
        quoteRef.current = null;
      }
      setFromDoc(null);
      setCart([]);
      setCustomerNote("");
      setSelectedClientId("");
      setPayment(EMPTY_PAYMENT);
      forgetApproval();
      playTone("caja-registradora", 0.5);
      if (draftId) {
        void removeDraft(store.id, draftId);
        // Si estaba «por revisar» en el panel, queda resuelta.
        void resolveOfflineIssue(draftId, `Registrada a mano en el POS${docNumber ? `: ${docNumber}` : ""}`);
      }
      setDraftId(null);
    } catch (err: unknown) {
      if (receiptWindow && !receiptWindow.closed) receiptWindow.close();
      if (!createdToken) holdLayaway();
      // Se cayó la red antes de crear la venta: se ofrece guardarla como borrador (nunca si ya se creó).
      if (!createdToken && isNetworkError(err) && paymentType !== "credito") {
        reportNetworkError();
        setSaving(false);
        const go = await Swal.fire({ icon: "warning", title: "Se perdió la conexión", text: "La venta no alcanzó a registrarse. ¿La guardas como borrador para enviarla cuando vuelva internet?", showCancelButton: true, confirmButtonText: "Guardar borrador", cancelButtonText: "Seguir intentando", background: "#0b0b0b", color: "#fff", confirmButtonColor: "#f59e0b" });
        if (go.isConfirmed) await offlineSale();
        return;
      }
      await Swal.fire({
        icon: "error",
        title: documentKind === "factura" ? "No se pudo crear la factura" : "No se pudo crear la remisión",
        text: posErrorText(err),
        background: "#0b0b0b",
        color: "#fff",
        confirmButtonColor: "#ef4444",
      });
    } finally {
      setSaving(false);
    }
  }

  // «Volver a pedir» desde un comprobante: /dashboard/pos?reorder=<token> arma el carrito con esos productos
  // a los precios de hoy del punto y deja puestos el cliente, el punto, el vendedor y el tipo de documento del
  // original. Todo se puede cambiar antes de cobrar.
  const reorderDone = useRef(false);
  useEffect(() => {
    if (reorderDone.current || !storeId || loading || !allProducts.length || (pointId && !pointStock)) return;
    const reorderToken = new URLSearchParams(window.location.search).get("reorder");
    if (!reorderToken) return;
    reorderDone.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    void (async () => {
      const { data, error } = await supabaseBrowser().rpc("get_order_by_token_v2", { p_token: reorderToken });
      const order = (data as { order?: { store_id?: string; receipt_no?: number; customer_name?: string | null; customer_whatsapp?: string | null; customer_note?: string | null } } | null)?.order;
      if (error || !order || order.store_id !== storeId) {
        await Swal.fire({ icon: "warning", title: "No se pudo cargar el pedido", text: "Ese pedido no existe o es de otra tienda.", background: "var(--t-bg-base)", color: "var(--t-text)" });
        return;
      }
      const lines = ((data as { items?: Array<{ product_id: string; name: string; qty: number }> }).items ?? []);
      const missing: string[] = [];
      const next: CartItem[] = [];
      for (const it of lines) {
        const p = allProducts.find((x) => x.id === it.product_id);
        if (!p || p.active === false) { missing.push(it.name); continue; }
        next.push({ productId: p.id, name: p.name, qty: Math.max(1, Number(it.qty) || 1), price: priceOf(p, currentPriceList), priceLevel: currentPriceList, note: "" });
      }
      if (cart.length && !window.confirm("Tienes productos en el carrito. ¿Reemplazarlos por el pedido a repetir?")) return;
      setEditingDoc(null);
      setCart(next);
      // Cliente, punto, vendedor y documento del original (si existen todavía).
      const { data: docData } = await supabaseBrowser().rpc("erp_order_doc_by_token", { p_token: reorderToken });
      const doc = (docData ?? null) as { doc_kind?: "factura" | "remision" | null; seller_name?: string | null; customer_doc?: string | null; point?: { name?: string | null } | null } | null;
      const fold = (t?: string | null) => (t ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
      const docNum = (doc?.customer_doc ?? "").replace(/\D/g, "");
      const client = (docNum ? clients.find((c) => (c.document_number ?? "").replace(/\D/g, "") === docNum) : undefined)
        ?? (order.customer_name && fold(order.customer_name) !== fold(DEFAULT_CLIENT_NAME) ? clients.find((c) => fold(c.name) === fold(order.customer_name)) : undefined);
      if (client) {
        setSelectedClientId(client.id);
      } else {
        const keep = { name: order.customer_name?.trim() || DEFAULT_CLIENT_NAME, whatsapp: order.customer_whatsapp ?? "", doc: doc?.customer_doc ?? "" };
        if (selectedClientId) {
          pendingCustomer.current = keep; // lo aplica el efecto del cliente al quitarlo
          setSelectedClientId("");
        } else {
          setCustomerName(keep.name);
          setCustomerWhatsApp(keep.whatsapp);
          setCustomerDocument(keep.doc);
        }
      }
      setCustomerNote(order.customer_note ?? "");
      if (doc?.doc_kind === "factura" || doc?.doc_kind === "remision") setDocumentKind(doc.doc_kind);
      let targetPoint = pointId;
      const samePoint = doc?.point?.name ? points.find((pt) => fold(pt.name) === fold(doc.point?.name)) : undefined;
      if (samePoint && !lockedPoint && samePoint.id !== pointId) {
        targetPoint = samePoint.id;
        setPointStock(null);
        setPointId(samePoint.id);
      }
      const seller = doc?.seller_name ? sellersForPoint(sellers, targetPoint).find((r) => fold(r.name) === fold(doc.seller_name)) : undefined;
      if (seller) setSellerId(seller.user_id);
      const short = next.filter((i) => (pointStock ? pointStock.get(i.productId) ?? 0 : Infinity) < i.qty).map((i) => i.name);
      const esc = (t: string) => t.replace(/[<>&]/g, "");
      await Swal.fire({
        icon: next.length ? "success" : "warning",
        title: next.length ? "🔁 Pedido listo para repetir" : "No hay productos para repetir",
        html: `${next.length} producto${next.length === 1 ? "" : "s"} con los precios de hoy${client || order.customer_name ? `, para <b>${esc(client?.name ?? order.customer_name ?? "")}</b>` : ""}. Revisa el cliente, el punto y el vendedor, cambia lo que necesites y cobra.${
          missing.length ? `<br/><br/><b>Ya no están disponibles:</b><br/>${missing.map((m) => `• ${esc(m)}`).join("<br/>")}` : ""}${
          short.length ? `<br/><br/><b>Sin unidades suficientes en este punto:</b><br/>${short.map((m) => `• ${esc(m)}`).join("<br/>")}` : ""}`,
        background: "var(--t-bg-base)",
        color: "var(--t-text)",
        confirmButtonColor: "#8b5cf6",
      });
    })();
  }, [storeId, loading, allProducts, pointId, pointStock, priceOf, currentPriceList, cart.length, clients, points, sellers, lockedPoint, selectedClientId, setPointStock]);

  // En computador el cursor queda en el buscador de productos al abrir (en celular no, para no tapar con el teclado).
  useEffect(() => {
    if (!loading && window.matchMedia("(min-width: 1024px)").matches) searchRef.current?.focus();
  }, [loading]);

  const shortcuts = useRef({ submit: createInvoice, hold: holdSale });
  useEffect(() => { shortcuts.current = { submit: createInvoice, hold: holdSale }; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
      else if (e.key === "F4") { e.preventDefault(); void shortcuts.current.submit(); }
      else if (e.key === "F8") { e.preventDefault(); shortcuts.current.hold(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // REM (voz): «tres de la AB-1240», «la dos», «quita el último», «listo». Solo arma el carrito: cobrar es en pantalla.
  const voiceAdapter = useRef<ListVoiceAdapter | null>(null);
  useEffect(() => {
    voiceAdapter.current = {
      title: "Venta",
      examples: ["Tres de la A B guion doce cuarenta", "Dos secadores", "La dos (cuando te lea opciones)", "Cambia la zapatera a cuatro · Quita el último", "¿Cuántos llevo?", "Foto", "Listo (cobras en pantalla)"],
      intro: () => (cart.length ? `Llevas ${cart.length} productos en el carrito. Dime más o di listo.` : "Dime los productos de la venta y cuántos."),
      search: async (q, limit) => {
        const term = q.trim().toLowerCase();
        const base = (pointStock ? activeProducts.map((p) => ({ ...p, stock: pointStock.get(p.id) ?? 0 })) : activeProducts).filter((p) => (p.stock ?? 0) > 0);
        if (codeOnly) return base.filter((p) => hasExactCode(p, term)).slice(0, limit ?? 6).map((p) => ({ id: p.id, name: p.name, sku: p.sku ?? null, barcode: p.barcode ?? null, avail: p.stock ?? null }));
        const exact = base.filter((p) => isExactCode(p, term));
        const rest = smartFilter(base.filter((p) => !exact.includes(p)), term, (p) => `${p.name} ${p.sku ?? ""} ${p.barcode ?? ""}`);
        return [...exact, ...rest].slice(0, limit ?? 6).map((p) => ({ id: p.id, name: p.name, sku: p.sku ?? null, barcode: p.barcode ?? null, avail: p.stock ?? null }));
      },
      lines: cart.map((i) => ({ id: i.productId, name: i.name, sku: productById.get(i.productId)?.sku ?? null, qty: i.qty })),
      put: (hit, qty) => {
        if (cart.some((i) => i.productId === hit.id)) return setQty(hit.id, qty);
        const product = productById.get(hit.id);
        if (product) addProduct({ ...product, stock: hit.avail ?? product.stock }, true, Math.max(1, qty));
      },
      remove: removeItem,
      clear: () => { cart.forEach((i) => forgetApproval(i.productId)); setCart([]); },
      limitToStock: true,
      revealStock: true,
      doneSay: () => `Listo: ${cart.length} productos y ${cart.reduce((a, i) => a + i.qty, 0)} unidades en el carrito. Revisa precios y cobra en pantalla.`,
    };
  });
  const voice = useListVoice(voiceAdapter, Boolean(storeId));

  // La frase «qué va a pasar» (abajo, junto al botón de cobrar).
  const pointNow = points.find((x) => x.id === pointId) ?? null;
  const nextDocNumber = !pointNow
    ? null
    : documentKind === "factura" && fiscalOn
      ? fiscal?.range ? `${fiscal.range.prefix}${fiscal.range.next_number}` : null
      : `${documentKind === "factura" ? pointNow.invoice_prefix : pointNow.remision_prefix}-${String(documentKind === "factura" ? pointNow.next_invoice_number : pointNow.next_remision_number).padStart(5, "0")}`;
  const payNow = paymentSummary(payment, total);
  const printerNow = getPrinterSettings();
  const sizeName = printSize === "carta" ? "carta" : "tirilla";
  const summaryInput: SaleSummaryInput = {
    editing: editingDoc ? editingDoc.doc_number ?? `#${editingDoc.receipt_no}` : null,
    documentKind, fiscalOn, fiscal,
    siigo: documentKind === "factura" && !fiscalOn && requestElectronicInvoice && siigoConfigured,
    pointName: pointNow?.name ?? null,
    nextNumber: nextDocNumber,
    clientName: effectiveClient.name,
    clientDoc: effectiveClient.document_number ? docWithDv(effectiveClient.document_number) : null,
    units, total, paymentType, dueDays,
    payLabel: payment.method === "efectivo"
      ? `${PAY_LABEL.efectivo}${payNow.change > 0 ? ` · vuelto ${money(payNow.change)}` : payNow.missing > 0 ? ` · faltan ${money(payNow.missing)}` : " exacto"}`
      : payment.method === "mixto" ? `${PAY_LABEL.mixto} (${payNow.parts.length} formas)` : PAY_LABEL[payment.method],
    sellerName: sellerId ? sellers.find((r) => r.user_id === sellerId)?.name ?? null : null,
    printLabel: isDirect(printerNow)
      ? printerNow.autoPrint ? `🖨️ Se imprime solo (${sizeName})` : `🖨️ Impresora directa (${sizeName}): toca «Imprimir» al terminar`
      : `📄 Se abre el comprobante (${sizeName})`,
    offline: !net.online ? "internet" : net.db === "down" ? "base de datos" : null,
    contingencyLeft,
    money,
  };
  const chargeLabel = `${!net.online || net.db === "down" ? "💾 Guardar" : documentKind === "factura" ? (fiscalOn ? "✅ Facturar electrónica" : "✅ Crear factura") : "✅ Crear remisión"}${paymentType === "credito" ? " a crédito" : ""} · ${money(total)}`;
  // Se vació el carrito (venta guardada sin conexión, apartado, etc.) o se pasó a editar: la hoja de cobro no vuelve a salir sola.
  if (checkout && (cart.length === 0 || editingDoc)) setCheckout(false);
  function openCheckout() {
    setCartSheet(false);
    setClientPicking(false);
    setSheetClientPicking(false);
    setClientSearch("");
    setCheckout(true);
  }
  function closeDone() {
    setDoneSale(null);
    if (window.matchMedia("(min-width: 1024px)").matches) goSearch();
  }

  const clientBlock = (picking: boolean, setPick: (v: boolean) => void) => (
    picking ? (
              <div className="mt-2">
                <div className="relative">
                  <UserRound size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-60" />
                  <input
                    {...inputProps()}
                    style={{ ...inputProps().style, paddingLeft: 34, borderColor: "var(--t-accent)" }}
                    autoFocus
                    value={clientSearch}
                    onChange={(e) => { setClientSearch(e.target.value); clientKeys.reset(); }}
                    onKeyDown={(e) => clientKeys.onKeyDown(e, {
                      onPick: (i) => { const c = filteredClients[i]; if (c) { setSelectedClientId(c.id); setClientSearch(""); setPick(false); } },
                      onEscape: () => { setClientSearch(""); setPick(false); },
                    })}
                    autoComplete="off"
                    placeholder="Nombre, cédula/NIT o teléfono del cliente"
                    aria-label="Buscar cliente"
                  />
                </div>
                <div className="mt-1 max-h-64 overflow-y-auto rounded-2xl border p-1" style={{ borderColor: "var(--t-card-border)" }}>
                  {filteredClients.slice(0, 8).map((client, ci) => (
                    <button key={client.id} type="button" onClick={() => { setSelectedClientId(client.id); setClientSearch(""); setPick(false); }}
                      style={ci === clientKeys.active ? { background: "color-mix(in oklab, var(--t-accent) 16%, transparent)" } : undefined}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left transition hover:bg-white/5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-black" style={{ background: "color-mix(in oklab, var(--t-accent) 22%, transparent)" }}>
                        {client.name.slice(0, 1)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{client.name}</span>
                        <span className="block truncate text-[11px]" style={{ color: "var(--t-muted)" }}>
                          {client.document_number ? docWithDv(client.document_number) : "Sin documento"}{client.mobile ? ` · 📱 ${client.mobile}` : ""} · P{client.price_list}{client.credit_enabled ? (client.credit_blocked ? " · 🔒" : " · 💳") : ""}
                        </span>
                      </span>
                    </button>
                  ))}
                  {filteredClients.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                      <span>No encontramos ese cliente.</span>
                      <button type="button" onClick={() => { prefillNewClient(); setPick(false); }} className="rounded-full px-3 py-1.5 text-xs font-semibold" style={{ background: "var(--t-cta)", color: "var(--t-cta-text, #0b0b0b)" }}>
                        ➕ Crear cliente
                      </button>
                    </div>
                  ) : null}
                </div>
                <button type="button" onClick={() => { setClientSearch(""); setPick(false); }} className="mt-2 w-full rounded-xl border px-3 py-2 text-xs font-semibold" style={{ borderColor: "var(--t-card-border)" }}>
                  Cancelar · seguir con {effectiveClient.name}
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setPick(true)} title="Elegir el cliente de esta venta"
                className="mt-2 flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition hover:-translate-y-0.5"
                style={{ borderColor: selectedClient ? "var(--t-accent)" : "var(--t-card-border)", background: selectedClient ? "color-mix(in oklab, var(--t-accent) 12%, transparent)" : "transparent" }}>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full" style={{ background: "color-mix(in oklab, var(--t-accent) 20%, transparent)" }}><UserRound size={17} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-black">{effectiveClient.name}</span>
                  <span className="block truncate text-[11px]" style={{ color: "var(--t-muted)" }}>
                    {selectedClient ? `Doc ${selectedClient.document_number ? docWithDv(selectedClient.document_number) : "—"} · Lista P${selectedIsCF ? DEFAULT_PRICE_LIST : selectedClient.price_list}${selectedClient.credit_enabled ? (selectedClient.credit_blocked ? " · 🔒 crédito bloqueado" : " · 💳 tiene crédito") : ""}` : effectiveClient.name !== DEFAULT_CLIENT_NAME ? `Cliente sin registrar${customerDocument.trim() ? ` · Doc ${docWithDv(customerDocument.trim())}` : ""} · Lista P3` : "Venta sin cliente registrado · Lista P3"}
                  </span>
                </span>
                <span className="shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold" style={{ borderColor: "var(--t-card-border)" }}>{selectedClient ? "Cambiar" : "Elegir cliente"}</span>
              </button>
    )
  );

  const creditBox = (idp: string) => (
                  <div className="mt-3 rounded-2xl border p-3" style={{ borderColor: "var(--t-card-border)", background: "color-mix(in oklab, var(--t-card-bg) 90%, transparent)" }}>
                    <p className="mb-2 text-xs font-black">💳 Venta a crédito{selectedClient ? ` · ${selectedClient.name}` : ""}</p>
                      {paymentType === "credito" ? (
                        <div className="space-y-2">
                          {!selectedClient ? (
                            <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                              💳 Para vender a crédito elige un <b>cliente registrado</b> (nunca Consumidor final). La deuda quedará en su cartera.
                            </p>
                          ) : creditBlockReason(selectedClient) ? (
                            <p className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm">⛔ {creditBlockReason(selectedClient)}</p>
                          ) : creditUnavailable ? (
                            <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">Ejecuta la migración de cartera (20261018_terceros_cartera.sql) para controlar cupos.</p>
                          ) : creditState?.for === selectedClient.id ? (
                            <div
                              className="rounded-xl border p-3"
                              style={{ borderColor: creditState.can_sell ? "color-mix(in oklab, #22c55e 40%, transparent)" : "color-mix(in oklab, #ef4444 45%, transparent)", background: creditState.can_sell ? "color-mix(in oklab, #22c55e 7%, transparent)" : "color-mix(in oklab, #ef4444 7%, transparent)" }}
                            >
                              <CreditMeter enabled={creditState.enabled} blocked={creditState.blocked} limit={creditState.limit} used={creditState.used} overdue={creditState.overdue} overdueCount={creditState.overdue_count} />
                              <p className="mt-2 text-xs font-semibold" style={{ color: creditState.can_sell ? "#22c55e" : "#ef4444" }}>
                                {creditState.can_sell
                                  ? `✅ Aprobado: esta venta de ${money(total)} cabe en el cupo.`
                                  : `⛔ ${creditState.reason}${creditState.can_override ? " Puedes autorizarla con tu permiso de Créditos." : " Necesita autorización de un usuario con permiso de Créditos."}`}
                              </p>
                            </div>
                          ) : (
                            <p className="text-xs" style={{ color: "var(--t-muted)" }}>Consultando cupo…</p>
                          )}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="text-sm font-semibold" htmlFor={`${idp}-due-days`}>¿En cuántos días paga?</label>
                            {dueDays > 0 ? <span className="text-[11px] font-semibold" style={{ color: "var(--t-muted)" }}>Vence el {new Date(Date.now() + dueDays * 86400000).toLocaleDateString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric" })}</span> : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[8, 15, 30, 60].map((d) => (
                              <button key={d} type="button" onClick={() => setDueDays(d)} className="rounded-full border px-3 py-1.5 text-xs font-bold transition"
                                style={dueDays === d ? { background: "var(--t-accent)", color: "#fff", borderColor: "transparent" } : { borderColor: "var(--t-card-border)" }}>
                                {d} días
                              </button>
                            ))}
                            <input
                              id={`${idp}-due-days`}
                              {...inputProps()}
                              type="number"
                              min={1}
                              value={dueDays}
                              onChange={(e) => setDueDays(Number(e.target.value))}
                              placeholder="Otro"
                              aria-label="Otro número de días"
                              className={`${inputProps().className ?? ""} !mt-0 !w-24`}
                            />
                          </div>
                        </div>
                      ) : null}
                  </div>
  );

  return (
    <main className="space-y-3 pb-20 lg:pb-0">
      <OfflineDrafts storeId={store?.id} activeId={draftId} onLoad={loadDraft} onPrint={printDraft} />
      <div {...cardProps()}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold">💳 POS / Facturación</h1>
            <p className="text-xs" style={{ color: "var(--t-muted)" }}>
              {store?.name ? `${store.name} · ` : ""}{products.length} producto{products.length === 1 ? "" : "s"} · {clients.length} cliente{clients.length === 1 ? "" : "s"}
            </p>
            {offlineAt ? (
              <p className="mt-1 text-xs font-semibold" style={{ color: "#f59e0b" }}>
                📦 Usando productos, precios y existencias guardados ({cacheAge(offlineAt)}). Las ventas quedan como borrador y se envían solas cuando vuelva la conexión.
              </p>
            ) : loadFailed ? (
              <p className="mt-1 text-xs font-semibold" style={{ color: "#ef4444" }}>
                ⚠️ No se pudieron cargar los productos y este equipo aún no tiene una copia guardada. Se reintenta solo cuando la base responda.{" "}
                <button type="button" className="underline" onClick={() => void load()}>Reintentar</button>
              </p>
            ) : null}
            {pointPricesError ? (
              <p className="mt-1 text-xs font-semibold" style={{ color: "#f59e0b" }}>
                ⚠️ No cargaron los precios de este punto (sus reglas): se están mostrando los de la madre. Detalle: {pointPricesError}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <CashStatusChip storeId={store?.id} pointId={pointId} />
            <PrinterChip size={printSize} />
            <OfflineReadiness
              savedAt={savedAt}
              products={allProducts.length}
              clients={clients.length}
              stockReady={Boolean(pointStock)}
              fiscalOn={fiscalOn}
              contingencyLeft={contingencyLeft}
              contingencyReason={pool?.info.reason ?? (fiscalOn && !pool ? "Aún no se han separado números: abre el POS con conexión." : null)}
              pending={localDrafts.filter((d) => !d.practice).length}
              onEndPractice={() => {
                if (store) void clearPracticeDrafts(store.id);
                void refreshStock();
              }}
            />
            <PosDocuments
              storeId={store?.id}
              pointId={pointId}
              pointName={points.find((pt) => pt.id === pointId)?.name ?? "este punto"}
              refreshKey={docsRefresh}
              editingId={editingDoc?.order_id ?? null}
              printFormat={printSize}
              onEdit={startEdit}
            />
            {([
              { value: "vitrina", label: "Vitrina" },
              { value: "whatsapp", label: "WhatsApp" },
            ] as const).map((option) => (
              <button
                key={option.value}
                type="button"
                className="rounded-full border px-3.5 py-1.5 text-xs font-semibold transition"
                style={{
                  borderColor: orderSource === option.value ? "transparent" : "var(--t-card-border)",
                  background: orderSource === option.value ? "var(--t-cta)" : "transparent",
                  color: orderSource === option.value ? "var(--t-cta-text, #0b0b0b)" : "var(--t-text)",
                }}
                onClick={() => setOrderSource(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]">
        <div className="space-y-3">
          <div {...cardProps()}>
            <label htmlFor="pos-product-search" className="mb-2 flex flex-wrap items-end justify-between gap-1">
              <span className="text-base font-black">🛍️ ¿Qué producto vas a vender?</span>
              <span className="text-[11px]" style={{ color: "var(--t-muted)" }}>Escribe el nombre, escanea el código o toma una foto 📷</span>
            </label>
            <div className="flex gap-2">
              <input
                {...inputProps()}
                id="pos-product-search"
                data-product-search
                style={{ ...inputProps().style, fontSize: 16, paddingTop: 14, paddingBottom: 14, borderWidth: 2, borderColor: "color-mix(in oklab, var(--t-accent) 65%, var(--t-card-border))" }}
                ref={searchRef}
                enterKeyHint="search"
                autoComplete="off"
                placeholder="🔍 Busca el producto: nombre o código…  (F2)"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setVisibleCount(48);
                }}
                onKeyDown={(e) => {
                  // ↓: baja a los resultados para escoger con las flechas y Enter.
                  if (e.key === "ArrowDown") {
                    const first = document.querySelector<HTMLButtonElement>("[data-pos-result]:not([disabled])");
                    if (first) { e.preventDefault(); first.focus(); }
                    return;
                  }
                  // Enter NO agrega (2026-11-27, pedido del usuario): el lector escribe el código y manda Enter;
                  // la lista ya queda filtrada (el código exacto sale primero) y se elige con clic o con ↓ y Enter.
                  if (e.key === "Enter") e.preventDefault();
                }}
              />
              <CodeToggle className="self-center" onChange={() => searchRef.current?.focus()} />
              <ScanButton onCode={(c) => { setSearch(c); setVisibleCount(48); searchRef.current?.focus(); }} />
              <span data-rem-photo className="contents">
              <PhotoSearchButton
                source={finderSource}
                pickLabel="Agregar"
                title="Agregar producto"
                subtitle="Toma una foto del producto o escribe su nombre o código."
                storageKey={`pos:${storeId ?? ""}`}
                renderExtra={(hit) => {
                  const stock = pointStock ? pointStock.get(hit.id) ?? 0 : allProducts.find((p) => p.id === hit.id)?.stock ?? null;
                  return stock === null ? null : (
                    <span className="mt-0.5 block text-[11px] font-semibold" style={{ color: stock > 0 ? "#16a34a" : "#dc2626" }}>
                      {stock > 0 ? `${stock} disponibles aquí` : "Sin existencias aquí"}
                    </span>
                  );
                }}
                onPick={(hit) => {
                  const product = allProducts.find((p) => p.id === hit.id);
                  const stockNow = product ? (pointStock ? pointStock.get(product.id) ?? 0 : product.stock) : 0;
                  // Foto pedida por REM: se agrega 1 y REM pregunta cuántas (sin abrir la ventana de cantidad).
                  if (product && product.active && stockNow !== 0 && voice.picked({ id: product.id, name: product.name, sku: product.sku ?? null, avail: stockNow ?? null })) {
                    addProduct({ ...product, stock: stockNow }, true, 1);
                    return;
                  }
                  const stock = product ? (pointStock ? pointStock.get(product.id) ?? 0 : product.stock) : 0;
                  if (!product || !product.active || stock === 0) {
                    void Swal.fire({ icon: "warning", title: "Sin existencias", text: `${hit.name} no tiene unidades en este punto.`, background: "var(--t-bg-base)", color: "var(--t-text)" });
                    return;
                  }
                  pickProduct({ ...product, stock });
                }}
              />
              </span>
            </div>

            {loading || (pointId && !pointStock) ? (
              <p className="mt-6 text-sm" style={{ color: "var(--t-muted)" }}>
                {loading ? "Cargando productos..." : "Cargando existencias del punto..."}
              </p>
            ) : filteredProducts.length === 0 ? (
              <p className="mt-6 text-sm" style={{ color: "var(--t-muted)" }}>
                {search.trim()
                  ? "No hay productos con ese nombre en esta tienda."
                  : pointStock
                    ? "Este punto no tiene existencias. Recibe mercancía con un ingreso de factura o un traslado."
                    : "No se encontraron productos."}
              </p>
            ) : (
              <>
              {!search.trim() && !browseAll ? (
                <button type="button" onClick={() => setBrowseAll(true)} className="mt-3 w-full rounded-xl border border-dashed py-2.5 text-xs font-semibold lg:hidden" style={{ borderColor: "var(--t-card-border)", color: "var(--t-muted)" }}>
                  Escribe arriba para buscar · o ver todos los productos ({filteredProducts.length})
                </button>
              ) : null}
              <div className={`mt-3 lg:max-h-[62vh] lg:overflow-y-auto lg:pr-1 ${!search.trim() && !browseAll ? "hidden lg:block" : ""}`}>
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {filteredProducts.slice(0, visibleCount).map((product) => {
                    const disabled = !product.active || product.stock === 0;
                    return (
                      <button
                        key={product.id}
                        type="button"
                        disabled={disabled}
                        data-pos-result
                        onClick={() => pickProduct(product)}
                        onKeyDown={(e) => {
                          // Flechas para moverse entre resultados; Esc vuelve a buscar (Enter agrega: es un botón).
                          const all = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-pos-result]:not([disabled])"));
                          const i = all.indexOf(e.currentTarget);
                          const cols = window.innerWidth >= 1280 ? 3 : window.innerWidth >= 640 ? 2 : 1;
                          const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key as "ArrowRight"];
                          if (e.key === "Escape") { e.preventDefault(); goSearch(); }
                          else if (move !== undefined) {
                            e.preventDefault();
                            const next = i + move;
                            if (next < 0) goSearch();
                            else all[Math.min(next, all.length - 1)]?.focus();
                          }
                        }}
                        className="group flex items-center gap-2.5 rounded-xl border p-2 text-left transition hover:-translate-y-0.5 disabled:opacity-50"
                        style={{
                          borderColor: "var(--t-card-border)",
                          background: "color-mix(in oklab, var(--t-card-bg) 94%, transparent)",
                        }}
                      >
                        <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg border" style={{ borderColor: "var(--t-card-border)" }}>
                          {product.image_url ? (
                            <ThumbImg src={product.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                          ) : (
                            <span>🛍️</span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 text-xs font-semibold leading-tight">{product.name}</span>
                          <span className="mt-0.5 block text-[11px]" style={{ color: "var(--t-muted)" }}>
                            {money(priceOf(product, currentPriceList))}
                            {product.stock === 0 ? " · Agotado" : product.stock !== null ? ` · ${product.stock} disp.` : ""}
                          </span>
                        </span>
                        <span
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-lg font-bold"
                          style={{ background: "var(--t-cta)", color: "var(--t-cta-text, #0b0b0b)" }}
                        >
                          +
                        </span>
                      </button>
                    );
                  })}
                </div>
                {filteredProducts.length > visibleCount ? (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + 48)}
                    className="mt-3 w-full rounded-xl border py-2 text-xs font-semibold"
                    style={{ borderColor: "var(--t-card-border)", color: "var(--t-text)" }}
                  >
                    Mostrar más ({filteredProducts.length - visibleCount} restantes)
                  </button>
                ) : null}
              </div>
              </>
            )}
          </div>

        </div>

        <div className="space-y-3 lg:sticky lg:top-2" ref={cartRef}>
          <div {...cardProps()}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-black uppercase tracking-wide" style={{ color: "var(--t-muted)" }}>👤 Cliente de esta venta</p>
              {selectedClient && !selectedIsCF && !clientPicking ? (
                <button type="button" onClick={() => setSelectedClientId(cfClient?.id ?? "")} className="inline-flex items-center gap-1 text-[11px] font-semibold underline" style={{ color: "var(--t-muted)" }}>
                  <X size={12} /> Volver a consumidor final
                </button>
              ) : null}
            </div>
            {clientBlock(clientPicking, setClientPicking)}
        <details className="mt-3 border-t pt-3" style={{ borderColor: "var(--t-card-border)" }}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
          <span className="min-w-0">
            <span className="text-sm font-black">⚙️ Detalles de la venta</span>
            <span className="block truncate text-xs" style={{ color: "var(--t-muted)" }}>
              {documentKind === "factura" ? "🧾 Factura" : "📄 Remisión"} · {paymentType === "credito" ? "💳 Crédito" : "💵 Contado"} · {points.find((pt) => pt.id === pointId)?.name ?? "Sin punto"}
              {sellerId ? ` · 🧑‍💼 ${sellers.find((r) => r.user_id === sellerId)?.name ?? ""}` : ""}
              {salePct ? ` · 🏷️ −${salePct.toLocaleString("es-CO")} % a todo` : ""}
            </span>
          </span>
          <span className="shrink-0 rounded-full border px-3 py-1 text-xs font-semibold" style={{ borderColor: "var(--t-card-border)" }}>Cambiar ▾</span>
        </summary>

        <div className="mt-3 space-y-3">
          <div>
            <p
              className="mt-2 text-sm"
              style={{ color: "var(--t-muted)" }}
            >
              Cliente activo: {effectiveClient.name} · Doc: {effectiveClient.document_number ? docWithDv(effectiveClient.document_number) : "CF"} · Lista {effectiveClient.price_list}
            </p>
            {selectedClient?.credit_enabled && creditState?.for === selectedClient.id ? (
              <div className="mt-2 rounded-xl border p-2.5" style={{ borderColor: "var(--t-card-border)" }}>
                <CreditMeter size="sm" enabled={creditState.enabled} blocked={creditState.blocked} limit={creditState.limit} used={creditState.used} overdue={creditState.overdue} overdueCount={creditState.overdue_count} />
              </div>
            ) : null}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="flex items-center justify-between gap-2 text-sm font-semibold">Punto de venta / bodega{pointId && stockLive ? <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-emerald-500" title="Las existencias se actualizan solas cuando otra persona vende o traslada"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Existencias en vivo</span> : null}</label>
                <select
                  {...inputProps()}
                  value={pointId}
                  onChange={(e) => {
                    if (editingDoc) cancelEdit();
                    setPointStock(null);
                    setPointId(e.target.value);
                    // Al cambiar de punto se muestran solo sus vendedores.
                    const ofPoint = sellersForPoint(sellers, e.target.value);
                    setSellerId((current) => (ofPoint.some((r) => r.user_id === current) ? current : ofPoint[0]?.user_id ?? ""));
                  }}
                  disabled={lockedPoint}
                >
                  {points.map((pt) => (
                    <option key={pt.id} value={pt.id}>{pt.kind === "warehouse" ? "🏬" : "📍"} {pt.name}</option>
                  ))}
                </select>
                <p className="mt-1 text-[11px]" style={{ color: "var(--t-muted)" }}>Solo se venden las existencias de este lugar.</p>
              </div>
              <div>
                <label className="text-sm font-semibold">Vendedor</label>
                <select {...inputProps()} value={sellerId} onChange={(e) => setSellerId(e.target.value)}>
                  <option value="">Sin vendedor</option>
                  {sellersForPoint(sellers, pointId).map((r) => (
                    <option key={r.user_id} value={r.user_id}>{r.name}</option>
                  ))}
                </select>
                {sellersForPoint(sellers, pointId).length === 0 ? (
                  <p className="mt-1 text-[11px]" style={{ color: "var(--t-muted)" }}>Este punto aún no tiene vendedores. Créalos en Ajustes → Usuarios y asígnales este punto.</p>
                ) : null}
              </div>
            </div>
            <p className="mt-2 text-sm" style={{ color: "var(--t-muted)" }}>
              {(() => {
                const pt = points.find((x) => x.id === pointId);
                if (pt && documentKind === "factura" && fiscalOn) {
                  return fiscal?.range ? `Próxima factura electrónica: ${fiscal.range.prefix}${fiscal.range.next_number} · quedan ${fiscal.range.remaining}` : "Sin numeración electrónica vigente";
                }
                if (pt) {
                  const prefix = documentKind === "factura" ? pt.invoice_prefix : pt.remision_prefix;
                  const next = documentKind === "factura" ? pt.next_invoice_number : pt.next_remision_number;
                  return `Próximo documento: ${prefix}-${String(next).padStart(5, "0")}`;
                }
                return billingSettings
                  ? `Prefijos: ${billingSettings.invoice_prefix ?? "FAC"} / ${billingSettings.remision_prefix ?? "REM"}`
                  : "Configura facturación para usar remisiones, facturas y Siigo.";
              })()}{" "}
              <Link prefetch={false} href="/dashboard/inventario" className="font-semibold underline" style={{ color: "var(--t-accent)" }}>Editar prefijos y puntos</Link>
            </p>
          </div>

          <SaleDiscount pct={salePct} onChange={applySalePct} saved={Math.max(0, listTotal - total)}
            blocked={salePct ? lines.filter((l) => lineStatus(l, floors, approvals[l.productId]) === "blocked").length : 0} />
 
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="text-sm font-semibold">Nombre</label>
              <input
                {...inputProps()}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Nombre del cliente"
              />
            </div>
            <div>
              <label className="text-sm font-semibold">Documento</label>
              <WithDv value={customerDocument}>
                <input
                  {...inputProps()}
                  value={customerDocument}
                  onChange={(e) => setCustomerDocument(e.target.value)}
                  placeholder="NIT o cédula"
                />
              </WithDv>
            </div>
          </div>
 
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="text-sm font-semibold">Email</label>
              <input
                {...inputProps()}
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="correo@cliente.com"
              />
            </div>
            <div>
              <label className="text-sm font-semibold">WhatsApp</label>
              <input
                {...inputProps()}
                value={customerWhatsApp}
                onChange={(e) => setCustomerWhatsApp(e.target.value)}
                placeholder="57XXXXXXXXX"
              />
            </div>
          </div>

          {!selectedClient && customerName.trim() && customerName.trim() !== DEFAULT_CLIENT_NAME ? (
            <button
              type="button"
              onClick={saveNewClient}
              disabled={savingClient}
              className="w-full rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-60"
              style={{ borderColor: "var(--t-accent)", color: "var(--t-text)" }}
            >
              {savingClient ? "Guardando…" : "💾 Guardar como cliente nuevo"}
            </button>
          ) : null}
 
          {selectedClient && !selectedIsCF ? (
            <button
              type="button"
              onClick={updateClient}
              disabled={savingClient}
              className="w-full rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-60"
              style={{ borderColor: "var(--t-accent)", color: "var(--t-text)" }}
            >
              {savingClient ? "Guardando…" : "✏️ Modificar tercero (guardar cambios)"}
            </button>
          ) : null}
          {selectedClient && canEditThird ? (
            <button
              type="button"
              onClick={() => void openFullClient()}
              disabled={loadingThird}
              className="w-full rounded-xl px-3 py-2 text-sm font-bold text-white disabled:opacity-60"
              style={{ background: "linear-gradient(135deg, var(--t-accent, #8b5cf6), #ec4899)" }}
              title="Abre la ficha completa: documento, dirección, ciudad, régimen, lista de precios, vendedor, crédito y más"
            >
              {loadingThird ? "Abriendo…" : "🗂️ Editar todos los datos del cliente"}
            </button>
          ) : null}

 
          <div>
            <label className="text-sm font-semibold">Tipo de comprobante</label>
            <div className="mt-2 flex flex-wrap gap-2">
              {[
                { value: "remision", label: "Remisión" },
                { value: "factura", label: "Factura" },
              ].map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="rounded-2xl border px-4 py-2 text-sm font-semibold"
                  style={{
                    borderColor: "var(--t-card-border)",
                    background:
                      documentKind === option.value
                        ? "var(--t-cta)"
                        : "color-mix(in oklab, var(--t-card-bg) 92%, transparent)",
                    color:
                      documentKind === option.value ? "#0b0b0b" : "var(--t-text)",
                  }}
                  onClick={() => setDocumentKind(option.value as "remision" | "factura")}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
 
          {documentKind === "factura" && fiscalOn && fiscal ? (
            <div className="space-y-2 rounded-2xl border p-4" style={{ borderColor: fiscal.ready ? "rgba(34,197,94,.4)" : "rgba(239,68,68,.45)", background: fiscal.ready ? "rgba(34,197,94,.08)" : "rgba(239,68,68,.08)" }}>
              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                {fiscal.ready ? "🟢 Factura electrónica" : "🔴 Este punto no está listo para facturar"}
                <span className="rounded-full border px-2 py-0.5 text-[11px]" style={{ borderColor: "var(--t-card-border)" }}>{fiscal.environment === "production" ? "🟢 Producción" : "🧪 Pruebas"}</span>
              </p>
              {fiscal.ready ? (
                <p className="text-xs" style={{ color: "var(--t-muted)" }}>
                  {fiscal.entity?.legal_name} · NIT {fiscal.entity?.document_number}{fiscal.entity?.verification_digit ? `-${fiscal.entity.verification_digit}` : ""} · {fiscal.provider?.name}. El número, la resolución y el envío los resuelve el servidor.
                </p>
              ) : (
                <ul className="list-disc pl-5 text-xs" style={{ color: "var(--t-muted)" }}>{fiscal.missing.map((m) => <li key={m}>{m}</li>)}</ul>
              )}
              {fiscal.warnings.map((w) => <p key={w} className="text-xs text-amber-500">⚠️ {w}</p>)}
            </div>
          ) : documentKind === "factura" ? (
            <div className="space-y-2 rounded-2xl border border-dashed border-slate-500/30 p-4">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={requestElectronicInvoice}
                  disabled={!siigoConfigured}
                  onChange={(e) => setRequestElectronicInvoice(e.target.checked)}
                />
                Solicitar factura electrónica (Siigo)
              </label>
              <p className="text-xs" style={{ color: "var(--t-muted)" }}>
                {siigoConfigured
                  ? "Se usará la configuración de Siigo de tu tienda para generar la factura electrónica cuando esté disponible."
                  : "Activa y configura Siigo en Facturación para poder emitir factura electrónica desde el POS."}
              </p>
            </div>
          ) : null}
 
          <div>
            <label className="text-sm font-semibold">Formato de impresión</label>
            <select
              {...inputProps()}
              value={printSize}
              onChange={(e) => setPrintSize(e.target.value as "tirilla" | "carta")}
            >
              <option value="tirilla">Tirilla</option>
              <option value="carta">Carta</option>
            </select>
          </div>
 
          <div>
            <label className="text-sm font-semibold">
              Observaciones / Nota
            </label>
            <textarea
              {...inputProps()}
              className="w-full rounded-2xl border px-4 py-3 text-sm outline-none min-h-[120px]"
              value={customerNote}
              onChange={(e) => setCustomerNote(e.target.value)}
              placeholder="Por ejemplo: venta en vitrina, factura a crédito, entrega inmediata"
            />
          </div>
        </div>
        </details>
          </div>
          <div {...cardProps()}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-black">🛒 Carrito <span className="text-xs font-semibold" style={{ color: "var(--t-muted)" }}>{cart.length ? `${cart.length} producto${cart.length === 1 ? "" : "s"} · ${units} und.` : ""}</span></h2>
              {cart.length && !editingDoc ? (
                <span className="text-[11px]"><button type="button" onClick={holdSale} title="Dejar en espera (F8)" className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition hover:-translate-y-0.5" style={{ borderColor: "var(--t-card-border)" }}>
                  <Pause size={12} /> En espera
                </button></span>
              ) : null}
            </div>
            {held.length ? (
              <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1 text-[11px] [scrollbar-width:none]">
                {held.map((h) => (
                  <motion.button key={h.id} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} type="button" onClick={() => resumeSale(h.id)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold" style={{ borderColor: "color-mix(in oklab, #f59e0b 50%, var(--t-card-border))", background: "rgba(245,158,11,.1)" }}>
                    <Play size={11} /> {h.customerName || DEFAULT_CLIENT_NAME} · {money(h.total)} · {new Date(h.at).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })}
                  </motion.button>
                ))}
              </div>
            ) : null}
            {editingDoc ? (
              <div
                className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                style={{ borderColor: "var(--t-accent)", background: "color-mix(in oklab, var(--t-accent) 12%, transparent)" }}
              >
                <span>
                  ✏️ Editando <b>{editingDoc.doc_number ?? `#${editingDoc.receipt_no}`}</b> · {editingDoc.customer_name ?? DEFAULT_CLIENT_NAME}
                </span>
                <button type="button" onClick={cancelEdit} className="rounded-full border px-2.5 py-1 font-semibold" style={{ borderColor: "var(--t-card-border)" }}>
                  Cancelar edición
                </button>
              </div>
            ) : null}

            <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
              <span className="text-[11px]" style={{ color: "var(--t-muted)" }}>💲 Lista de precios:</span>
              {([1, 2, 3, 4, 5] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setListOverride(lvl)}
                  className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{
                    borderColor: currentPriceList === lvl ? "transparent" : "var(--t-card-border)",
                    background: currentPriceList === lvl ? "var(--t-cta)" : "transparent",
                    color: currentPriceList === lvl ? "var(--t-cta-text, #0b0b0b)" : "var(--t-text)",
                  }}
                >
                  P{lvl}
                </button>
              ))}
              {salePct ? (
                <button type="button" onClick={() => applySalePct(null)} title="Quitar el descuento a toda la venta (los precios vuelven a la lista)"
                  className="ml-1 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold" style={{ borderColor: "rgba(245,158,11,.55)", background: "rgba(245,158,11,.12)" }}>
                  🏷️ −{salePct.toLocaleString("es-CO")} % a toda la venta <X size={11} />
                </button>
              ) : null}
            </div>

            <PosCartLines
                storeId={storeId}
              lines={lines}
              floors={floors}
              approvals={approvals}
              onQty={setQty}
              onPrice={setItemPrice}
              onLevel={(id, lv) => setItemLevel(id, lv as PriceLevel)}
              onRemove={removeItem}
              onRequest={askApproval}
              flash={flash}
              onNext={goSearch}
            />
            {store && !editingDoc && cart.length ? (
              <AlsoBought storeId={store.id} cartIds={cart.map((c) => c.productId)} sellable={sellableById} onAdd={(p) => addProduct(p)} />
            ) : null}

            {fromDoc ? (
              <div className="mt-2 flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs" style={{ borderColor: "var(--t-accent)", background: "color-mix(in oklab, var(--t-accent) 12%, transparent)" }}>
                <span>{fromDoc}</span>
                <button type="button" className="shrink-0 underline" onClick={() => { if (layawayRef.current) holdLayaway(); layawayRef.current = null; quoteRef.current = null; setFromDoc(null); setCart([]); }}>Cancelar</button>
              </div>
            ) : null}
            {store && !editingDoc ? (
              <PosToolbar
                storeId={store.id}
                storeName={store.name}
                pointId={pointId}
                cart={cart.map((c) => ({ productId: c.productId, name: c.name, qty: c.qty, price: c.price }))}
                total={total}
                customerName={customerName}
                customerPhone={customerWhatsApp}
                customerDoc={customerDocument}
                priceOf={(id) => { const p = productById.get(id); return p ? priceOf(p, currentPriceList) : null; }}
                onAddCombo={addComboLines}
                onSetPrices={applyPrices}
                onClear={clearAfterLayaway}
                canLayaway={posPerms.layaway}
                canQuote={posPerms.quote}
              />
            ) : null}

            {cart.length ? (
              <div className="mt-3 space-y-1 rounded-2xl border p-3 text-sm" style={{ borderColor: "var(--t-card-border)" }}>
                {listTotal > total ? (
                  <>
                    <p className="flex justify-between" style={{ color: "var(--t-muted)" }}><span>Precio de lista</span><span className="tabular-nums line-through">{money(listTotal)}</span></p>
                    <p className="flex justify-between text-amber-400"><span>🏷️ Descuento</span><span className="tabular-nums">−{money(listTotal - total)}</span></p>
                  </>
                ) : null}
                <p className="flex items-end justify-between">
                  <span className="font-bold">Total</span>
                  <motion.span key={total} initial={{ scale: 1.12 }} animate={{ scale: 1 }} className="text-2xl font-black tabular-nums">{money(total)}</motion.span>
                </p>
                {floors ? <p className="text-[11px]" style={{ color: "var(--t-muted)" }}>🔐 {LIMIT_LABEL[floors.mode] ?? ""}{floors.mode === "margin" ? ` (+${floors.margin_pct} % sobre el costo)` : ""}{floors.source === "default" ? " · tu punto aún no tiene límite configurado (Rentabilidad → Límites de precio)" : floors.source === "user" ? " · límite personal" : ""}.</p> : null}
              </div>
            ) : null}

            {cart.length && !editingDoc ? (
              <div className="mt-3">
                {/* Primero se escoge si es de contado o a crédito; debajo sale solo lo que aplica. */}
                <div className="grid grid-cols-2 gap-1 rounded-2xl border p-1" role="radiogroup" aria-label="Tipo de pago" style={{ borderColor: "var(--t-card-border)", background: "color-mix(in oklab, var(--t-card-bg) 90%, transparent)" }}>
                  {([
                    { value: "contado", label: "💵 De contado", hint: "Paga ahora" },
                    { value: "credito", label: "💳 A crédito", hint: !posPerms.credit ? "🔒 Sin permiso" : selectedClient?.credit_enabled ? "Queda en su cartera" : "Cliente con cupo" },
                  ] as const).map((o) => {
                    const on = paymentType === o.value;
                    const locked = o.value === "credito" && !posPerms.credit;
                    return (
                      <button key={o.value} type="button" role="radio" aria-checked={on} disabled={locked} title={locked ? "Necesitas el permiso «Vender a crédito»" : undefined} onClick={() => setPaymentType(o.value)}
                        className="rounded-xl px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-50"
                        style={on ? { background: "var(--t-accent)", color: "#fff", boxShadow: "0 6px 18px color-mix(in oklab, var(--t-accent) 35%, transparent)" } : { color: "var(--t-text)" }}>
                        <span className="block text-sm font-black">{o.label}</span>
                        <span className="block text-[11px]" style={{ opacity: on ? 0.9 : 0.6 }}>{o.hint}</span>
                      </button>
                    );
                  })}
                </div>
                {paymentType === "contado" && selectedClient?.credit_enabled && !selectedClient.credit_blocked ? (
                  <p className="mt-2 text-[11px]" style={{ color: "var(--t-muted)" }}>💡 {selectedClient.name} tiene crédito. Si se lo vas a fiar, toca <b>«💳 A crédito»</b>.</p>
                ) : null}
                {paymentType === "contado" ? <PosPayment total={total} value={payment} onChange={setPayment} /> : (
                  creditBox("pos")
                )}
              </div>
            ) : null}

            {cart.length ? <SaleSummary input={summaryInput} className="mt-3" /> : null}
            <button
              onClick={createInvoice}
              disabled={saving}
              title="Cobrar (F4)"
              className="mt-3 w-full rounded-2xl border px-4 py-3.5 text-base font-black transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
              style={{
                borderColor:
                  "color-mix(in oklab, var(--t-accent) 45%, var(--t-card-border))",
                background: "var(--t-cta)",
                color: "#0b0b0b",
              }}
            >
              {editingDoc
                ? saving
                  ? "Guardando cambios..."
                  : `💾 Guardar cambios en ${editingDoc.doc_number ?? `#${editingDoc.receipt_no}`}`
                : !net.online || net.db === "down"
                ? documentKind === "factura" && fiscalOn
                  ? contingencyLeft
                    ? `🧾 Factura de contingencia (sin ${net.online ? "base de datos" : "internet"})`
                    : "💾 Guardar factura (se emite al volver)"
                  : `💾 Guardar sin ${net.online ? "base de datos" : "internet"}`
                : saving
                ? documentKind === "factura"
                  ? "Creando factura..."
                  : "Creando remisión..."
                : documentKind === "factura"
                  ? requestElectronicInvoice || fiscalOn
                    ? "Crear factura electrónica"
                    : "Crear factura"
                  : "Crear remisión"}
              {!editingDoc && !saving && paymentType === "credito" ? " a crédito" : ""}
              {cart.length && !saving ? ` · ${money(total)}` : ""}
            </button>
            <p className="mt-2 hidden text-center text-[10px] sm:block" style={{ color: "var(--t-muted)" }}>⌨️ F2 buscar · ↓ y Enter agrega · F4 cobrar · F8 en espera</p>
          </div>

        </div>
      </div>
      {/* Celular: barra fija con el carrito; al tocarla se abre encima con todo lo agregado. */}
      {cart.length ? <style>{"@media (max-width:1023px){.theme-control{display:none!important}}"}</style> : null}
      <AnimatePresence>
        {cart.length && !cartSheet ? (
          <motion.div initial={{ y: 80 }} animate={{ y: 0 }} exit={{ y: 80 }} transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="fixed inset-x-3 bottom-3 z-40 lg:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
            <div className="flex items-stretch gap-2">
              <button type="button" onClick={() => setCartSheet(true)} aria-label={`Ver carrito: ${cart.length} productos`}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left shadow-[0_14px_40px_rgba(0,0,0,.35)]" style={{ background: "var(--t-bg-base)", borderColor: "var(--t-card-border)", color: "var(--t-text)" }}>
                <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: "linear-gradient(135deg,#ec4899,#8b5cf6)" }}>
                  <ShoppingCart size={17} />
                  <motion.span key={units} initial={{ scale: 1.5 }} animate={{ scale: 1 }} className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[11px] font-black text-white">{units}</motion.span>
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                  <motion.span key={total} initial={{ scale: 1.1 }} animate={{ scale: 1 }} className="block truncate text-base font-black tabular-nums">{money(total)}</motion.span>
                  <span className="block text-[11px]" style={{ color: "var(--t-muted)" }}>{cart.length} producto{cart.length === 1 ? "" : "s"} · ver</span>
                </span>
              </button>
              <button type="button" onClick={() => (editingDoc ? void createInvoice() : openCheckout())} disabled={saving}
                className="shrink-0 rounded-2xl px-4 text-left font-black leading-tight text-white shadow-[0_14px_40px_rgba(0,0,0,.35)] active:scale-95 disabled:opacity-60" style={{ background: "linear-gradient(135deg,#ec4899,#8b5cf6 55%,#6366f1)" }}>
                {saving ? <span className="text-sm">Creando…</span> : editingDoc ? <span className="text-sm">💾 Guardar</span> : (
                  <>
                    <span className="block text-sm">💰 Cobrar</span>
                    <span className="block text-[10px] font-bold opacity-85">{documentKind === "factura" ? (fiscalOn ? "factura electrónica" : "factura") : "remisión"}</span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {cartSheet && cart.length ? (
          <>
            <motion.div key="cart-sheet-bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-black/55 lg:hidden" onClick={() => setCartSheet(false)} />
            <motion.div key="cart-sheet" role="dialog" aria-label="Carrito" initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", stiffness: 360, damping: 34 }}
              className="fixed inset-x-0 bottom-0 z-50 flex max-h-[88vh] flex-col rounded-t-3xl border-t lg:hidden"
              style={{ borderColor: "var(--t-card-border)", background: "var(--t-bg-base)", color: "var(--t-text)", paddingBottom: "env(safe-area-inset-bottom)" }}>
              <div className="mx-auto mt-2 h-1.5 w-12 rounded-full" style={{ background: "var(--t-card-border)" }} />
              <div className="flex items-center justify-between gap-2 px-4 pt-2">
                <h2 className="text-base font-black">🛒 Lo que lleva <span className="text-xs font-semibold" style={{ color: "var(--t-muted)" }}>{cart.length} producto{cart.length === 1 ? "" : "s"} · {units} und.</span></h2>
                <button type="button" onClick={() => setCartSheet(false)} aria-label="Cerrar" className="grid h-10 w-10 place-items-center rounded-full border" style={{ borderColor: "var(--t-card-border)" }}><X size={18} /></button>
              </div>
              <p className="px-4 text-[11px]" style={{ color: "var(--t-muted)" }}>👤 {effectiveClient.name} · Lista P{currentPriceList}{salePct ? ` · 🏷️ −${salePct.toLocaleString("es-CO")} % a todo` : ""}</p>
              <div className="min-h-0 flex-1 overflow-y-auto px-3">
                <PosCartLines
                storeId={storeId}
                  lines={lines}
                  floors={floors}
                  approvals={approvals}
                  onQty={setQty}
                  onPrice={setItemPrice}
                  onLevel={(id, lv) => setItemLevel(id, lv as PriceLevel)}
                  onRemove={removeItem}
                  onRequest={askApproval}
                  flash={flash}
                  onNext={() => { setCartSheet(false); goSearch(); }}
                />
              </div>
              <div className="space-y-2 border-t px-4 py-3" style={{ borderColor: "var(--t-card-border)" }}>
                {listTotal > total ? <p className="flex justify-between text-xs text-amber-400"><span>🏷️ Descuento</span><span className="tabular-nums">−{money(listTotal - total)}</span></p> : null}
                <p className="flex items-end justify-between"><span className="font-bold">Total</span><span className="text-2xl font-black tabular-nums">{money(total)}</span></p>
                <div className={`grid gap-2 ${editingDoc ? "grid-cols-1" : "grid-cols-2"}`}>
                  <button type="button" onClick={() => { setCartSheet(false); goSearch(); }} className="rounded-2xl border px-3 py-3 text-sm font-bold" style={{ borderColor: "var(--t-card-border)" }}>➕ Agregar otro</button>
                  {!editingDoc ? (
                    <button type="button" onClick={() => { setCartSheet(false); holdSale(); }} className="rounded-2xl border px-3 py-3 text-sm font-bold" style={{ borderColor: "var(--t-card-border)" }}>⏸️ En espera</button>
                  ) : null}
                </div>
                <button type="button" disabled={saving} onClick={() => { if (editingDoc) { setCartSheet(false); void createInvoice(); } else openCheckout(); }}
                  className="w-full rounded-2xl px-3 py-3.5 text-base font-black text-white disabled:opacity-60" style={{ background: "linear-gradient(135deg,#ec4899,#8b5cf6 55%,#6366f1)" }}>
                  {saving ? "Creando…" : editingDoc ? "💾 Guardar cambios" : "💰 Cobrar"} · {money(total)}
                </button>
                <p className="text-center text-[10px]" style={{ color: "var(--t-muted)" }}>Cliente: {effectiveClient.name}{paymentType === "contado" ? " · contado" : " · crédito"}</p>
              </div>
            </motion.div>
          </>
        ) : null}
      </AnimatePresence>
      <PosCheckoutSheet
        open={checkout && cart.length > 0 && !editingDoc}
        onClose={() => setCheckout(false)}
        onConfirm={() => void createInvoice()}
        saving={saving}
        total={total}
        listTotal={listTotal}
        money={money}
        client={(
          <div>
            {clientBlock(sheetClientPicking, setSheetClientPicking)}
            {selectedClient && !selectedIsCF && !sheetClientPicking ? (
              <button type="button" onClick={() => setSelectedClientId(cfClient?.id ?? "")} className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold underline" style={{ color: "var(--t-muted)" }}>
                <X size={12} /> Volver a consumidor final
              </button>
            ) : null}
          </div>
        )}
        documentKind={documentKind}
        onDocumentKind={setDocumentKind}
        electronic={fiscalOn}
        paymentType={paymentType}
        onPaymentType={setPaymentType}
        creditLocked={!posPerms.credit}
        pay={paymentType === "contado" ? (
          <>
            {selectedClient?.credit_enabled && !selectedClient.credit_blocked ? (
              <p className="mt-3 text-[11px]" style={{ color: "var(--t-muted)" }}>💡 {selectedClient.name} tiene crédito. Si se lo vas a fiar, toca <b>«💳 A crédito»</b>.</p>
            ) : null}
            <PosPayment total={total} value={payment} onChange={setPayment} />
          </>
        ) : creditBox("pos-sheet")}
        summary={<SaleSummary input={summaryInput} />}
        moreHint={`${summaryInput.sellerName ? `🧑‍💼 ${summaryInput.sellerName}` : "Sin vendedor"} · 🖨️ ${sizeName}${customerNote.trim() ? " · 📝 con nota" : ""}`}
        more={(
          <>
            <div>
              <label className="text-xs font-semibold" htmlFor="pos-sheet-seller">Vendedor</label>
              <select id="pos-sheet-seller" {...inputProps()} value={sellerId} onChange={(e) => setSellerId(e.target.value)}>
                <option value="">Sin vendedor</option>
                {sellersForPoint(sellers, pointId).map((r) => (
                  <option key={r.user_id} value={r.user_id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <p className="text-xs font-semibold">Impresión</p>
              <div className="mt-1 flex gap-1.5">
                {(["tirilla", "carta"] as const).map((v) => (
                  <button key={v} type="button" onClick={() => setPrintSize(v)} className="rounded-full border px-3 py-1.5 text-xs font-bold"
                    style={printSize === v ? { background: "var(--t-accent)", color: "#fff", borderColor: "transparent" } : { borderColor: "var(--t-card-border)" }}>
                    {v === "tirilla" ? "🧾 Tirilla" : "📄 Carta"}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold" htmlFor="pos-sheet-note">Nota</label>
              <textarea id="pos-sheet-note" {...inputProps()} className="min-h-[70px] w-full rounded-2xl border px-3 py-2 text-sm outline-none" value={customerNote} onChange={(e) => setCustomerNote(e.target.value)} placeholder="Por ejemplo: entrega inmediata" />
            </div>
            <p className="text-[11px]" style={{ color: "var(--t-muted)" }}>
              Punto: <b>{pointNow?.name ?? "sin punto"}</b>. El punto, el correo y los demás datos del cliente están en «⚙️ Detalles de la venta».{" "}
              <button type="button" className="font-semibold underline" style={{ color: "var(--t-accent)" }} onClick={() => { setCheckout(false); window.setTimeout(() => cartRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 220); }}>Ir allá</button>
            </p>
          </>
        )}
        confirmLabel={chargeLabel}
      />
      <PosDoneSheet sale={doneSale} onClose={closeDone} money={money} />
      <QtyPicker
        product={picking}
        price={picking ? priceOf(picking, currentPriceList) : 0}
        stock={picking ? picking.stock : null}
        inCart={picking ? cart.find((c) => c.productId === picking.id)?.qty ?? 0 : 0}
        money={money}
        onClose={() => setPicking(null)}
        onAdd={(qty) => { const p = picking; setPicking(null); if (p) { addProduct(p, false, qty, true); setSearch(""); } }}
      />
      {editThird && store ? (
        <ThirdPartyForm
          key={editThird.id}
          open
          onClose={() => setEditThird(null)}
          storeId={store.id}
          initial={editThird}
          canCredit={canCredit}
          existing={[]}
          onSaved={(row) => {
            // Se actualiza el cliente de la venta con lo guardado (nombre, documento, lista, crédito…).
            setClients((prev) => prev.map((c) => (c.id === row.id ? {
              ...c, name: row.name, email: row.email, mobile: row.mobile, document_number: row.document_number, price_list: row.price_list,
              kinds: row.kinds, active: row.active, credit_enabled: row.credit_enabled, credit_limit: row.credit_limit, credit_days: row.credit_days, credit_blocked: row.credit_blocked,
            } : c)));
            setEditThird(null);
          }}
        />
      ) : null}
      {newClient && store ? (
        <ThirdPartyForm
          key={newClient.key}
          open
          onClose={() => setNewClient(null)}
          storeId={store.id}
          initial={null}
          defaultKinds={["customer"]}
          canCredit={canCredit}
          existing={[]}
          prefill={newClient.prefill}
          onSaved={(row) => {
            const created: Client = {
              id: row.id, name: row.name, email: row.email, mobile: row.mobile, document_number: row.document_number, price_list: row.price_list,
              kinds: row.kinds, active: row.active, credit_enabled: row.credit_enabled, credit_limit: row.credit_limit, credit_days: row.credit_days, credit_blocked: row.credit_blocked,
            };
            setClients((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
            setClientSearch("");
            setSelectedClientId(row.id);
          }}
        />
      ) : null}
    </main>
  );
}

/** El texto es exactamente el código o el código de barras del producto. */
function isExactCode(product: { sku?: string | null; barcode?: string | null }, term: string) {
  const t = term.replace(/^#/, "").trim().toLowerCase();
  return Boolean(t) && ((product.sku ?? "").trim().toLowerCase() === t || (product.barcode ?? "").trim().toLowerCase() === t);
}
