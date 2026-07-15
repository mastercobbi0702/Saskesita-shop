import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import TarjetaProducto, {
  type Producto,
} from "@/components/tienda/TarjetaProducto";
import SeleccionProducto from "@/components/tienda/SeleccionProducto";
import BotonFavorito from "@/components/tienda/BotonFavorito";
import CompartirProducto from "@/components/tienda/CompartirProducto";
import {
  obtenerProductoPorSlug,
  listarProductos,
  formatearPrecio,
} from "@/lib/datos/catalogo";
import { obtenerConfigCheckout } from "@/lib/datos/pedidos";
import { enlaceWhatsApp } from "@/lib/contacto";
import { crearClientePublico } from "@/lib/supabase/publico";

/**
 * ISR (PERF-03): la página de detalle se regenera cada 60 s. Junto con
 * `generateStaticParams` esto permite servir versiones estáticas pre-renderizadas
 * y refrescarlas en segundo plano sin golpear Supabase en cada visita.
 */
export const revalidate = 60;

/** Base absoluta del sitio: canonical, JSON-LD y botón de compartir. */
const SITIO =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesita-shop.vercel.app";

/**
 * SSG (PERF-03): pre-genera en build las rutas de los productos activos leyendo
 * solo sus slugs con el cliente público (anon key; el RLS limita a `activo`).
 *
 * Los slugs no incluidos aquí (productos creados/activados después del build)
 * siguen funcionando: el App Router renderiza bajo demanda por defecto
 * (`dynamicParams` true) y los cachea según `revalidate`. Si faltan las envs
 * (build de CI sin secretos), devolvemos un arreglo vacío para no romper el
 * build: todas las rutas quedan dinámicas con ISR.
 */
export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const supabase = crearClientePublico();
  if (!supabase) return [];

  const { data } = await supabase
    .from("productos")
    .select("slug")
    .eq("estado", "activo");

  return ((data as { slug: string }[] | null) ?? []).map((p) => ({
    slug: p.slug,
  }));
}

/**
 * Metadata dinámica por producto para SEO y compartibles (Open Graph).
 * Si el producto no existe, se devuelve un título genérico.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const producto = await obtenerProductoPorSlug(slug);

  if (!producto) {
    return {
      title: "Producto · Saskesita",
      description: "Coleccionables japoneses originales en Saskesita.",
    };
  }

  const descripcion =
    producto.descripcion?.trim() ||
    `${producto.nombre} · Coleccionable original importado de Japón en Saskesita.`;
  const imagen = producto.imagenes[0];

  return {
    title: `${producto.nombre} · Saskesita`,
    description: descripcion,
    // Canonical absoluto: evita contenido duplicado si la ficha se sirve con
    // parámetros de query (utm, etc.).
    alternates: { canonical: `${SITIO}/producto/${producto.slug}` },
    openGraph: {
      title: `${producto.nombre} · Saskesita`,
      description: descripcion,
      images: imagen ? [imagen] : undefined,
    },
  };
}

export default async function ProductoPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const producto = await obtenerProductoPorSlug(slug);
  if (!producto) notFound();

  // Enlace de WhatsApp real desde la configuración (null si no hay número o es el marcador).
  const config = await obtenerConfigCheckout();
  const wa = enlaceWhatsApp(config.contacto?.whatsapp);

  const precios = producto.variantes.map((v) => v.precio);
  const precioMin = precios.length ? Math.min(...precios) : producto.precioBase;

  const anticipoMonto =
    producto.esPreventa && producto.anticipoPct
      ? (precioMin * producto.anticipoPct) / 100
      : 0;

  // Relacionados de la misma categoría (excluye el actual).
  const relacionados = producto.categoriaSlug
    ? (await listarProductos({ categoria: producto.categoriaSlug }))
        .filter((p) => p.href !== `/producto/${slug}`)
        .slice(0, 4)
    : [];

  // URL absoluta de la ficha (canonical, JSON-LD y botón de compartir).
  const urlProducto = `${SITIO}/producto/${slug}`;

  // "Foto" de tarjeta del producto para el contexto de favoritos (guarda los
  // mismos campos que usa `TarjetaProducto` en el listado y en /favoritos).
  const productoTarjeta: Producto = {
    id: producto.id,
    emoji: producto.emoji,
    categoria: producto.categoriaNombre,
    nombre: producto.nombre,
    precio: formatearPrecio(precioMin),
    marca: producto.marca,
    preventa: producto.esPreventa,
    agotado: !producto.esPreventa && producto.stockTotal <= 0,
    anticipo:
      producto.esPreventa && producto.anticipoPct
        ? `anticipo ${producto.anticipoPct}%`
        : undefined,
    href: `/producto/${producto.slug}`,
    imagen: producto.imagenes[0] ?? null,
  };

  // Datos estructurados (JSON-LD) para que Google entienda el producto, su
  // precio y disponibilidad (mejor indexación y posibles "rich results").
  const datosEstructurados = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: producto.nombre,
    description:
      producto.descripcion?.trim() ||
      `${producto.nombre} · Coleccionable original importado de Japón en Saskesita.`,
    image: producto.imagenes.length ? producto.imagenes : undefined,
    category: producto.categoriaNombre,
    offers: {
      "@type": "Offer",
      price: precioMin.toFixed(2),
      priceCurrency: "MXN",
      availability: producto.esPreventa
        ? "https://schema.org/PreOrder"
        : "https://schema.org/InStock",
      // Todo es pieza nueva importada; la vigencia del precio se renueva en
      // cada regeneración ISR (fin del año en curso, calculado en el server).
      itemCondition: "https://schema.org/NewCondition",
      priceValidUntil: `${new Date().getFullYear()}-12-31`,
      url: urlProducto,
    },
  };

  // JSON-LD de las migas (BreadcrumbList), coherente con las migas visibles:
  // Inicio → Catálogo → categoría → producto, con URLs absolutas.
  const migasEstructuradas = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Inicio", item: SITIO },
      {
        "@type": "ListItem",
        position: 2,
        name: "Catálogo",
        item: `${SITIO}/catalogo`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: producto.categoriaNombre,
        item: producto.categoriaSlug
          ? `${SITIO}/catalogo?categoria=${producto.categoriaSlug}`
          : `${SITIO}/catalogo`,
      },
      {
        "@type": "ListItem",
        position: 4,
        name: producto.nombre,
        item: urlProducto,
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          // Escapamos cada `<` a su forma Unicode < para que un valor con
          // `</script>` no pueda cerrar la etiqueta ni inyectar HTML (anti-XSS);
          // el JSON sigue siendo válido.
          __html: JSON.stringify(datosEstructurados).replace(/</g, "\\u003c"),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          // Mismo escape anti-XSS que el JSON-LD del producto.
          __html: JSON.stringify(migasEstructuradas).replace(/</g, "\\u003c"),
        }}
      />
      <Header />

      <main className="flex-1">
        <div className="mx-auto max-w-[1180px] px-7">
          {/* Migas */}
          <div className="py-[22px] text-[12.5px] tracking-[0.04em] text-gris">
            <Link href="/" className="hover:text-dorado">
              Inicio
            </Link>{" "}
            /{" "}
            <Link
              href={`/catalogo?categoria=${producto.categoriaSlug ?? ""}`}
              className="hover:text-dorado"
            >
              {producto.categoriaNombre}
            </Link>{" "}
            / {producto.nombre}
          </div>

          {/* Producto */}
          <div className="grid grid-cols-1 gap-[54px] pb-[70px] md:grid-cols-[1.05fr_0.95fr]">
            {/* Galería: fotos reales si existen, si no el emoji en marco */}
            <div>
              {producto.imagenes.length > 0 ? (
                <>
                  <div className="relative aspect-square overflow-hidden rounded-[12px] border border-linea">
                    <Image
                      src={producto.imagenes[0]}
                      alt={producto.nombre}
                      fill
                      sizes="(max-width:768px) 100vw, 50vw"
                      // LCP: en Next 16 `priority` está deprecado; su reemplazo
                      // es `preload` (inserta un <link rel="preload"> en el
                      // <head> y desactiva el lazy loading). No se combina con
                      // `loading`/`fetchPriority` manuales.
                      preload
                      className="object-cover"
                    />
                  </div>
                  {producto.imagenes.length > 1 && (
                    <div className="mt-3 flex flex-wrap gap-3">
                      {producto.imagenes.slice(1).map((url, i) => (
                        <div
                          key={url}
                          className="relative h-[72px] w-[72px] overflow-hidden rounded-[8px] border border-linea"
                        >
                          <Image
                            src={url}
                            alt={`${producto.nombre} · imagen ${i + 2}`}
                            fill
                            sizes="72px"
                            className="object-cover"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="relative flex aspect-square items-center justify-center rounded-[12px] border border-linea bg-gradient-to-b from-crema to-beige text-[170px]">
                  <span className="absolute inset-[18px] rounded-[8px] border border-[rgba(201,168,106,0.5)]" />
                  {producto.emoji}
                </div>
              )}
            </div>

            {/* Información */}
            <div>
              <div className="text-[12px] uppercase tracking-[0.22em] text-gris">
                {producto.categoriaNombre}
              </div>
              <h1 className="mb-3 mt-[10px] font-serif text-[38px] font-semibold leading-[1.15]">
                {producto.nombre}
              </h1>
              {producto.marca && (
                <div className="-mt-1 mb-2 text-[14px] text-gris">
                  Marca:{" "}
                  <span className="font-medium text-tinta">
                    {producto.marca}
                  </span>
                </div>
              )}

              {/* Favorito (lista de deseos) y compartir, junto al título. El
                  ♡ va dentro de un círculo con borde para darle el mismo peso
                  visual que la pastilla de compartir. */}
              <div className="mt-2 flex flex-wrap items-center gap-[10px]">
                <span className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full border border-linea bg-white transition-colors hover:border-dorado">
                  <BotonFavorito producto={productoTarjeta} />
                </span>
                <CompartirProducto
                  titulo={producto.nombre}
                  url={urlProducto}
                />
              </div>

              {/* Selección de variante, cantidad y agregar al carrito */}
              <SeleccionProducto
                slug={producto.slug}
                nombre={producto.nombre}
                emoji={producto.emoji}
                categoria={producto.categoriaNombre}
                esPreventa={producto.esPreventa}
                anticipoPct={producto.anticipoPct}
                precioBase={producto.precioBase}
                variantes={producto.variantes}
              />

              {/* Bloque de preventa (términos) */}
              {producto.esPreventa && (
                <div className="my-[18px] rounded-[12px] border border-[#E6CDD4] bg-rosa-suave p-[16px_18px] text-sm">
                  <div className="mb-1 font-serif text-[16px]">
                    🎎 Producto en preventa
                  </div>
                  {producto.fechaEstimada && (
                    <>
                      Llega aprox.{" "}
                      <b>
                        {new Date(producto.fechaEstimada).toLocaleDateString(
                          "es-MX",
                          {
                            day: "numeric",
                            month: "long",
                          },
                        )}
                      </b>
                      .{" "}
                    </>
                  )}
                  {producto.anticipoPct && (
                    <>
                      Apártala con un anticipo del{" "}
                      <span className="font-semibold text-dorado-osc">
                        {producto.anticipoPct}% = $
                        {formatearPrecio(anticipoMonto)}
                      </span>
                      ; el saldo lo liquidas cuando te avisemos su llegada (7
                      días).
                    </>
                  )}
                </div>
              )}

              {/* Ficha técnica (atributos por tipo: medidas/materiales en ropa,
                  ingredientes en alimentos, etc.). Solo si el producto la tiene. */}
              {producto.atributos.length > 0 && (
                <div className="my-[18px]">
                  <h2 className="mb-2 font-serif text-[18px] font-semibold">
                    Ficha técnica
                  </h2>
                  <dl className="overflow-hidden rounded-[12px] border border-linea">
                    {producto.atributos.map((a, i) => (
                      <div
                        key={`${a.etiqueta}-${i}`}
                        className="flex gap-4 border-b border-linea px-4 py-[10px] text-sm last:border-b-0"
                      >
                        <dt className="w-1/3 shrink-0 font-medium text-gris">
                          {a.etiqueta}
                        </dt>
                        <dd className="flex-1 text-tinta">{a.valor}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {wa ? (
                <a
                  href={wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block border-b border-dorado pb-[3px] text-[13px] tracking-[0.08em] text-dorado-osc hover:border-tinta hover:text-tinta"
                >
                  💬 Preguntar por WhatsApp
                </a>
              ) : (
                <Link
                  href="/contacto"
                  className="inline-block border-b border-dorado pb-[3px] text-[13px] tracking-[0.08em] text-dorado-osc hover:border-tinta hover:text-tinta"
                >
                  💬 Preguntar por WhatsApp
                </Link>
              )}

              {/* Meta */}
              <div className="mt-[26px] flex flex-col gap-[7px] text-[13px] text-gris">
                <span>✦ Envío a todo México (Estafeta, FedEx, Correos)</span>
                <span>
                  ✦ Pago seguro: tarjeta, MSI, OXXO, SPEI o transferencia
                </span>
                <span>✦ Pieza original importada de Japón</span>
              </div>
            </div>
          </div>

          {/* Descripción */}
          {producto.descripcion && (
            <div className="border-t border-linea py-8">
              <h2 className="mb-4 font-serif text-[18px]">Descripción</h2>
              <p className="max-w-[760px] text-[#4a463f]">
                {producto.descripcion}
              </p>
            </div>
          )}
        </div>

        {/* Relacionados */}
        {relacionados.length > 0 && (
          <div className="mx-auto max-w-[1180px] px-7 pb-20 pt-6">
            <div className="mb-9 text-center">
              <div className="text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
                También te puede gustar
              </div>
              <h2 className="mt-2 font-serif text-[30px] font-medium italic">
                Productos relacionados
              </h2>
              <div className="mx-auto mt-[14px] h-px w-[54px] bg-dorado" />
            </div>
            <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
              {relacionados.map((p) => (
                <TarjetaProducto key={p.id} producto={p} />
              ))}
            </div>
          </div>
        )}
      </main>

      <Footer />
    </>
  );
}
