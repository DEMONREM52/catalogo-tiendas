import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { MessageCircle, PackageX, Store } from "lucide-react";
import { supabaseServer } from "@/lib/supabase/server";
import { allowRequest } from "@/lib/server/rate-limit";
import { ThumbImg } from "@/components/ui/ThumbImg";
import { QR_KEY_RE } from "@/lib/scan/smart-qr";
import { whatsappUrl } from "@/lib/labels/data";

/**
 * QR inteligente de las etiquetas (20261357): https://remhub.co/q/LLAVE/CÓDIGO.
 *  · Disponible: lleva a la ficha del producto en el catálogo del punto (precio y existencias de ese punto).
 *  · Agotado, inactivo o eliminado: lo dice, ofrece el WhatsApp del punto y productos parecidos.
 * Cuenta el escaneo (sin datos del cliente) solo si lo abre una persona: no los robots ni las vistas previas.
 * El lector de RemHub no llega aquí: convierte el enlace en el código (src/lib/scan/smart-qr.ts).
 */

export const metadata: Metadata = { title: "Producto · RemHub", robots: { index: false, follow: false } };

type PageProps = { params: Promise<{ key: string; code: string }> };

type Item = { id: string; name: string; image_url: string | null; price: number | null };
type Resolved = {
  ok: boolean;
  status: "available" | "out" | "inactive" | "missing" | "invalid";
  store?: { slug: string; name: string; logo_url: string | null };
  point?: string | null;
  catalog?: string | null;
  retail?: boolean;
  whatsapp?: string | null;
  product?: (Item & { stock: number | null }) | null;
  similar?: Item[];
};

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|facebot|whatsapp|telegram|slack|discord|skype|preview|embed|curl|wget|python|httpclient|headless|lighthouse/i;

function money(v: number) {
  return `$${Number(v || 0).toLocaleString("es-CO")}`;
}

export default async function SmartQrPage({ params }: PageProps) {
  const { key: rawKey, code: rawCode } = await params;
  const key = decodeURIComponent(rawKey).toUpperCase();
  let code = rawCode;
  try { code = decodeURIComponent(rawCode); } catch { /* tal cual */ }
  if (!QR_KEY_RE.test(key) || !code.trim() || code.length > 80) notFound();

  const h = await headers();
  const ua = h.get("user-agent") ?? "";
  const prefetch = /prefetch/i.test(`${h.get("purpose") ?? ""} ${h.get("sec-purpose") ?? ""}`) || h.has("next-router-prefetch");
  const ip = ((h.get("x-forwarded-for") ?? "").split(",")[0] || h.get("x-real-ip") || "sin-ip").trim();
  // Freno contra ráfagas (cada servidor lleva su cuenta). Pasado el límite no se consulta la base.
  if (!allowRequest(`qr:${ip}`, 120, 60_000).ok) {
    return (
      <Shell>
        <h1 className="text-xl font-black">Demasiados intentos seguidos</h1>
        <p className="mt-2 text-sm opacity-75">Espera un momento y vuelve a escanear.</p>
      </Shell>
    );
  }

  const { data, error } = await supabaseServer().rpc("qr_public_resolve", { p_key: key, p_code: code.trim(), p_count: !BOT.test(ua) && !prefetch });
  const r = (error ? null : data) as Resolved | null;
  if (!r?.ok || !r.store) notFound();
  const slug = r.store.slug;
  const catalogQ = r.catalog ? `?catalogo=${encodeURIComponent(r.catalog)}` : "";
  const productHref = (id: string) => `/${slug}/producto/${id}${catalogQ}`;
  const catalogHref = r.catalog ? `/${slug}/${r.catalog}` : `/${slug}/detal`;

  if (r.status === "available" && r.product && (r.catalog || r.retail)) redirect(productHref(r.product.id));

  const where = r.point ? ` en ${r.point}` : "";
  const name = r.product?.name ?? "";
  const title = r.status === "missing" ? "No encontramos este producto"
    : r.status === "inactive" ? "Este producto ya no está disponible"
    : `Agotado${where}`;
  const text = r.status === "missing" ? "Puede que ya no lo vendamos. Escríbenos y te ayudamos a encontrar algo parecido."
    : r.status === "inactive" ? "Ya no lo vendemos, pero mira estos parecidos o escríbenos."
    : "Pregúntanos por WhatsApp si llega pronto o si lo tenemos en otro punto.";
  const waMessage = r.status === "missing"
    ? `Hola, escaneé un producto${where} (código ${code.trim()}) y no aparece. ¿Me ayudan?`
    : `Hola, me interesa ${name} (código ${code.trim()})${where}. ${r.status === "out" ? "Aparece agotado, ¿lo tienen o llega pronto?" : "¿Tienen algo parecido?"}`;
  const wa = whatsappUrl(r.whatsapp, waMessage);
  const similar = r.similar ?? [];

  return (
    <Shell>
      <p className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-wide opacity-70">
        <Store size={14} /> {r.store.name}{r.point ? ` · ${r.point}` : ""}
      </p>
      {r.product?.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- foto original del producto (como la ficha)
        <img src={r.product.image_url} alt={name} className="mx-auto mt-4 h-40 w-40 rounded-2xl object-cover" fetchPriority="high" />
      ) : <PackageX size={42} className="mx-auto mt-4 opacity-80" />}
      {name ? <p className="mt-3 text-base font-black">{name}</p> : null}
      {r.product?.price ? <p className="text-sm font-bold opacity-80">Precio{where}: {money(r.product.price)}</p> : null}
      <h1 className="mt-3 text-xl font-black">{title}</h1>
      <p className="mt-1 text-sm leading-6 opacity-75">{text}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {wa ? (
          <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-bold text-white" style={{ background: "#16a34a" }}>
            <MessageCircle size={16} /> Preguntar por WhatsApp
          </a>
        ) : null}
        {r.catalog || r.retail ? (
          <Link href={catalogHref} className="inline-flex items-center gap-2 rounded-2xl border px-5 py-3 text-sm font-bold" style={{ borderColor: "var(--t-card-border)" }}>
            Ver el catálogo
          </Link>
        ) : null}
      </div>
      {similar.length ? (
        <section className="mt-7 text-left">
          <h2 className="mb-2 text-sm font-black">Parecidos disponibles{where}</h2>
          <div className="grid grid-cols-2 gap-2">
            {similar.map((s) => (
              <Link key={s.id} href={productHref(s.id)} className="overflow-hidden rounded-2xl border" style={{ borderColor: "var(--t-card-border)" }}>
                {s.image_url ? <ThumbImg src={s.image_url} alt={s.name} loading="lazy" className="aspect-square w-full object-cover" /> : <div className="aspect-square w-full" style={{ background: "var(--t-card-bg-soft)" }} />}
                <div className="p-2">
                  <p className="line-clamp-2 text-xs font-bold">{s.name}</p>
                  {s.price ? <p className="text-xs font-black" style={{ color: "var(--t-accent)" }}>{money(s.price)}</p> : null}
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="product-landing-page grid min-h-screen place-items-center px-4 py-10">
      <section className="product-landing-card w-full max-w-md rounded-[28px] border p-6 text-center shadow-2xl backdrop-blur-xl sm:p-8">
        {children}
      </section>
    </main>
  );
}
