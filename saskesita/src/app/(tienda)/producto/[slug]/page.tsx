import { cache, Suspense } from "react";
import type { Metadata } from "next";
import { OG_BASE } from "@/lib/seo";
import { descripcionDeRespaldo } from "@/lib/productos/descripcion-ficha";
import Link from "next/link";
import { notFound } from "next/navigation";
import TarjetaProducto, {
  type Producto,
} from "@/components/tienda/TarjetaProducto";
import SeleccionProducto from "@/components/tienda/SeleccionProducto";
import GaleriaProducto from "@/components/tienda/GaleriaProducto";
import PreventaFicha from "@/components/tienda/PreventaFicha";
import BotonFavorito from "@/components/tienda/BotonFavorito";
import CompartirProducto from "@/components/tienda/CompartirProducto";
import {
  obtenerProductoPorSlug,
  buscarCatalogo,
  formatearPrecio,
  type EtiquetaFicha,
} from "@/lib/datos/catalogo";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { obtenerCamposPreventa, obtenerResumenPreventas } from "@/lib/datos/preventa-ficha";
import { mercadoPagoActivo } from "@/lib/pagos/mercadopago";
import { muestraContraEntrega, textoPagoSeguro } from "@/lib/tienda/ficha-textos";
import { anticipoMinimo } from "@/lib/checkout/resumen";
import { estadoPreventa } from "@/lib/preventas/estado";
import { listaTarifas } from "@/lib/legales/textos-checkout";
import { GRACIA_DIAS, LIQUIDAR_DIAS } from "@/lib/legales/datos-legales";
import { pesos } from "@/lib/formato";
import { enlaceWhatsApp } from "@/lib/contacto";
import { especificacionesFicha } from "@/lib/catalogo/especificaciones";
import Icono from "@/components/ui/Icono";
import { rangoEntrega } from "@/lib/checkout/entrega";
import { FILTROS_VACIOS } from "@/lib/catalogo/filtros";
import { EsqueletoRejilla } from "@/components/ui/Esqueleto";
import { capturarError } from "@/lib/observabilidad";

/*
 * NOTA (antes PERF-03): esta ficha tenía ISR (`revalidate = 60`) y
 * `generateStaticParams`. Se retiraron al endurecer la CSP por nonce
 * (`src/proxy.ts`): el layout raíz fuerza render dinámico en todo el árbol,
 * así que un HTML prerenderizado jamás se serviría y solo gastaba build y
 * consultas a Supabase. Costo aceptado y documentado en el proxy.
 */

/** Base absoluta del sitio: canonical, JSON-LD y botón de compartir. */
const SITIO =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesitashop.com.mx";

/** Chip de la ficha (Sección 3 §8): serie, categoría y origen. */
const CHIP = "inline-flex rounded-full border border-linea bg-white px-3 py-[5px] text-[12px] text-tinta";

/**
 * Lectura del producto compartida por generateMetadata y la página dentro del
 * mismo request (Sección 6 · E6): antes se pedía dos veces.
 */
const obtenerProducto = cache(obtenerProductoPorSlug);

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
  const producto = await obtenerProducto(slug);

  if (!producto) {
    return {
      title: "Producto · Saskesita",
      description: "Coleccionables japoneses originales en Saskesita.",
    };
  }

  const descripcion =
    producto.descripcion?.trim() ||
    descripcionDeRespaldo(producto.nombre, producto.paisOrigen);
  const imagen = producto.imagenes[0];

  return {
    title: `${producto.nombre} · Saskesita`,
    description: descripcion,
    // Canonical absoluto: evita contenido duplicado si la ficha se sirve con
    // parámetros de query (utm, etc.).
    alternates: { canonical: `${SITIO}/producto/${producto.slug}` },
    // `openGraph` reemplaza al del layout (no se fusiona): OG_BASE conserva
    // siteName/locale/type. Sin foto, se usa la imagen de marca — antes la
    // ficha se compartía SIN vista previa.
    openGraph: {
      ...OG_BASE,
      url: `${SITIO}/producto/${producto.slug}`,
      title: `${producto.nombre} · Saskesita`,
      description: descripcion,
      images: imagen ? [{ url: imagen, alt: producto.nombre }] : OG_BASE.images,
    },
  };
}

export default async function ProductoPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  // Producto y configuración en paralelo. notFound() va ANTES de cualquier
  // Suspense: así la respuesta aún no empezó y sale un 404 real (guía de
  // Next, «Status codes»).
  const [producto, config] = await Promise.all([
    obtenerProducto(slug),
    obtenerConfigCheckout(),
  ]);
  if (!producto) notFound();

  // Enlace de WhatsApp real desde la configuración (null si no hay número o es el marcador).
  const wa = enlaceWhatsApp(config.contacto?.whatsapp);

  const precios = producto.variantes.map((v) => v.precio);
  const precioMin = precios.length ? Math.min(...precios) : producto.precioBase;

  // Fase 5 (spec preventas §7): cierre, cupo y límite. Informativo: la verdad la decide crear_pedido.
  const [campos, resumenes] = producto.esPreventa
    ? await Promise.all([obtenerCamposPreventa(producto.id), obtenerResumenPreventas([producto.id])])
    : [null, null];
  const lugaresRestantes = resumenes?.[0]?.lugaresRestantes ?? null;
  const estadoPv = estadoPreventa({ cierreEn: campos?.cierreEn ?? null, lugaresRestantes }, new Date());
  const bloqueoPreventa = producto.esPreventa && estadoPv !== "abierta" ? estadoPv : null;

  // Mismo mínimo que crear_pedido: porcentaje o monto por pieza (§9.1).
  const anticipoMonto = producto.esPreventa
    ? anticipoMinimo({
        precio: precioMin,
        cantidad: 1,
        anticipoPct: producto.anticipoPct,
        anticipoMinimoMonto: producto.anticipoMinimoMonto,
      })
    : 0;

  // URL absoluta de la ficha (canonical, JSON-LD y botón de compartir).
  const urlProducto = `${SITIO}/producto/${slug}`;

  // Contado sin stock: agotado (las preventas se reservan aunque no haya stock).
  const agotado = !producto.esPreventa && producto.stockTotal <= 0;
  // Sección 3 §8: N–M de paquetería salen de `tiempos_entrega`, nunca fijos.
  const rango = rangoEntrega(config.tiemposEntrega);
  // Métodos de pago anunciados: se ajustan según haya o no Mercado Pago.
  const mpActivo = mercadoPagoActivo(config);
  // Especificaciones tipadas (M1) y atributos libres que no las repiten.
  const especificaciones = especificacionesFicha(producto);
  // Marca visible: el fabricante elegido o, si no hay, la marca heredada.
  const marcaVisible = producto.fabricante?.nombre ?? producto.marca;

  // "Foto" de tarjeta del producto para el contexto de favoritos (guarda los
  // mismos campos que usa `TarjetaProducto` en el listado y en /favoritos).
  const productoTarjeta: Producto = {
    id: producto.id,
    categoria: producto.categoriaNombre,
    nombre: producto.nombre,
    precio: formatearPrecio(precioMin),
    marca: producto.marca,
    preventa: producto.esPreventa,
    agotado,
    anticipo:
      producto.esPreventa && producto.anticipoPct
        ? `anticipo ${producto.anticipoPct}%`
        : undefined,
    href: `/producto/${producto.slug}`,
    imagen: producto.imagenes[0] ?? null,
    imagen2: producto.imagenes[1] ?? null,
    fechaEstimada: producto.esPreventa ? producto.fechaEstimada : null,
    motivoNoComprable: agotado ? "agotado" : null,
  };

  // Datos estructurados (JSON-LD) para que Google entienda el producto, su
  // precio y disponibilidad (mejor indexación y posibles "rich results").
  const datosEstructurados = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: producto.nombre,
    description:
      producto.descripcion?.trim() ||
      descripcionDeRespaldo(producto.nombre, producto.paisOrigen),
    image: producto.imagenes.length ? producto.imagenes : undefined,
    category: producto.categoriaNombre,
    // Google recomienda `brand` para los rich results de producto.
    brand: marcaVisible
      ? { "@type": "Brand", name: marcaVisible }
      : undefined,
    offers: {
      "@type": "Offer",
      price: precioMin.toFixed(2),
      priceCurrency: "MXN",
      // C-026: coherente con el stock real. Un contado AGOTADO no debe
      // declararse InStock, ni una preventa cerrada o con el cupo lleno PreOrder
      // (Google penaliza los datos estructurados incoherentes).
      availability: agotado || bloqueoPreventa
        ? "https://schema.org/OutOfStock"
        : producto.esPreventa
          ? "https://schema.org/PreOrder"
          : "https://schema.org/InStock",
      // Todo es pieza nueva importada; la vigencia del precio se recalcula en
      // cada render del servidor (fin del año en curso).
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
            {/* Galería (Sección 3 §8): deslizar, puntos, miniaturas y zoom; sin foto, «Foto en camino». */}
            <GaleriaProducto
              fotos={producto.imagenes}
              nombre={producto.nombre}
              agotado={agotado}
              conMascota={producto.esPreventa}
            />

            {/* Información */}
            <div>
              <div className="text-[12px] uppercase tracking-[0.22em] text-gris">
                {producto.categoriaNombre}
              </div>
              <h1 className="mb-3 mt-[10px] font-serif text-[38px] font-semibold leading-[1.15]">
                {producto.nombre}
              </h1>

              {/* Chips de serie, categoría y origen (Sección 3 §8; A.6: «Fabricado en {país}», S15). */}
              <ul aria-label="Serie, categoría y origen" className="mb-2 flex flex-wrap gap-2">
                {producto.franquicia ? <li className={CHIP}>{producto.franquicia.nombre}</li> : null}
                <li className={CHIP}>{producto.categoriaNombre}</li>
                {producto.paisOrigen ? <li className={CHIP}>Fabricado en {producto.paisOrigen}</li> : null}
              </ul>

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
                imagen={producto.imagenes[0] ?? null}
                categoria={producto.categoriaNombre}
                esPreventa={producto.esPreventa}
                anticipoPct={producto.anticipoPct}
                anticipoMinimoMonto={producto.anticipoMinimoMonto}
                bloqueoPreventa={bloqueoPreventa}
                productoId={producto.id}
                fechaEstimada={producto.fechaEstimada}
                precioBase={producto.precioBase}
                variantes={producto.variantes}
                avisoPrivacidadActivo={config.pedidoConfiableActivo}
              />

              {/* Bloque de preventa (términos) */}
              {producto.esPreventa && !config.pedidoConfiableActivo && (
                <div className="my-[18px] rounded-[12px] border border-[#E6CDD4] bg-rosa-suave p-[16px_18px] text-sm">
                  <div className="mb-1 font-serif text-[16px]">
                    Producto en preventa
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
                  {anticipoMonto > 0 && (
                    <>
                      Apártala con un anticipo{" "}
                      {producto.anticipoPct ? `del ${producto.anticipoPct}% = ` : "mínimo de "}
                      <span className="font-semibold text-dorado-osc">
                        ${formatearPrecio(anticipoMonto)}
                      </span>
                      ; el saldo lo liquidas cuando te avisemos su llegada (7
                      días).
                    </>
                  )}
                </div>
              )}

              {/* Versión fase 3 del bloque (docs/legal §3.1–3.3): solo con la tienda encendida. */}
              {producto.esPreventa && config.pedidoConfiableActivo && (
                <PreventaFicha
                  fechaEstimada={producto.fechaEstimada}
                  anticipoPct={producto.anticipoPct}
                  anticipoMinimo={anticipoMonto}
                  precio={precioMin}
                  tiempos={config.tiemposEntrega ?? { paqueteria: {}, acapulco: "" }}
                  mpActivo={mpActivo}
                  regla={config.preventaNoLiquidada}
                  penaTope={config.penaTope}
                  liquidarDias={config.plazosPublicos?.liquidar_dias ?? LIQUIDAR_DIAS}
                  graciaDias={config.plazosPublicos?.gracia_liquidar_dias ?? GRACIA_DIAS}
                  correo={config.proveedor?.correo ?? ""}
                  cierreEn={campos?.cierreEn ?? null}
                  lugaresRestantes={lugaresRestantes}
                  limitePorPersona={campos?.limitePorPersona ?? null}
                  estado={estadoPv}
                />
              )}

              {/* Costos de envío ANTES del checkout: saber cuánto cuesta llegar
                  es de las primeras dudas que frenan la compra. Las tarifas
                  salen de la misma configuración que cobra el checkout, así que
                  no pueden desincronizarse. */}
              <section
                aria-label="Costos de envío"
                className="my-[18px] rounded-[12px] border border-linea bg-crema p-[16px_18px] text-sm"
              >
                <div className="mb-2 flex items-center gap-2 font-serif text-[16px]">
                  <Icono nombre="camion" className="h-5 w-5 text-dorado-osc" />
                  Envíos a todo México
                </div>
                {/* Entrega de lo que está en existencia (Sección 3 §8). La preventa la explica su bloque. */}
                {!producto.esPreventa ? (
                  <ul aria-label="Entrega" className="mb-3 flex flex-col gap-1 border-b border-linea pb-3 text-tinta">
                    {rango ? (
                      <li>
                        Paquetería: llega en {rango.min}–{rango.max} días hábiles
                      </li>
                    ) : null}
                    <li>
                      Acapulco: entrega personal
                      {config.tiemposEntrega?.acapulco?.trim() ? ` (${config.tiemposEntrega.acapulco.trim()})` : ""}
                    </li>
                  </ul>
                ) : null}
                <ul className="flex flex-col gap-1 text-gris">
                  <li className="flex justify-between gap-4">
                    <span>Estafeta</span>
                    <span className="text-tinta">
                      {pesos(config.tarifas.estafeta)}
                    </span>
                  </li>
                  <li className="flex justify-between gap-4">
                    <span>FedEx</span>
                    <span className="text-tinta">
                      {pesos(config.tarifas.fedex)}
                    </span>
                  </li>
                  <li className="flex justify-between gap-4">
                    <span>Correos de México</span>
                    <span className="text-tinta">
                      {pesos(config.tarifas.correos)}
                    </span>
                  </li>
                </ul>
                {/* Decisión 8: desde 4 piezas cambia la tarifa (cuando la dueña la captura). */}
                {listaTarifas(config.tarifasDesde4) && (
                  <p className="mt-2 text-[13px] text-gris">
                    Desde 4 piezas: {listaTarifas(config.tarifasDesde4)}.
                  </p>
                )}
                <p className="mt-2 border-t border-linea pt-2 text-[13px] text-gris">
                  <b className="text-rosa-osc">Envío gratis</b> en compras desde{" "}
                  {pesos(config.umbralEnvioGratis)}.
                  {/* D/H12: la preventa no se paga contra entrega (la BD lo rechaza). */}
                  {muestraContraEntrega(producto.esPreventa) && (
                    <>
                      {" "}En Acapulco también puedes pagar contra entrega en uno de
                      nuestros{" "}
                      <Link href="/legal/terminos" className="text-rosa-osc underline">
                        puntos de entrega
                      </Link>
                      .
                    </>
                  )}
                </p>
              </section>

              {/* Especificaciones (Sección 6 §2.8): fabricante, serie, escala,
                  altura, material y país de origen, y debajo los atributos
                  libres que no las repiten. Solo si hay algo que mostrar. */}
              {especificaciones.length > 0 && (
                <section aria-labelledby="especificaciones" className="my-[18px]">
                  <h2
                    id="especificaciones"
                    className="mb-2 font-serif text-[18px] font-semibold"
                  >
                    Especificaciones
                  </h2>
                  <dl className="overflow-hidden rounded-[12px] border border-linea">
                    {especificaciones.map((a, i) => (
                      <div
                        key={`${a.etiqueta}-${i}`}
                        className="flex gap-4 border-b border-linea px-4 py-[10px] text-sm last:border-b-0"
                      >
                        <dt className="w-1/3 shrink-0 font-medium text-gris">
                          {a.etiqueta}
                        </dt>
                        <dd className="flex-1 text-tinta">
                          {a.href ? (
                            <Link
                              prefetch={false}
                              href={a.href}
                              className="underline decoration-dorado underline-offset-2 hover:text-rosa-osc"
                            >
                              {a.valor}
                            </Link>
                          ) : (
                            a.valor
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}

              {wa ? (
                <a
                  href={wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block border-b border-dorado pb-[3px] text-[13px] tracking-[0.08em] text-dorado-osc hover:border-tinta hover:text-tinta"
                >
                  <Icono nombre="mensaje" /> Preguntar por WhatsApp
                </a>
              ) : (
                <Link
                  href="/contacto"
                  className="inline-block border-b border-dorado pb-[3px] text-[13px] tracking-[0.08em] text-dorado-osc hover:border-tinta hover:text-tinta"
                >
                  <Icono nombre="mensaje" /> Preguntar por WhatsApp
                </Link>
              )}

              {/* Meta */}
              <div className="mt-[26px] flex flex-col gap-[7px] text-[13px] text-gris">
                <span>✦ Envío a todo México (Estafeta, FedEx, Correos)</span>
                <span>
                  ✦ Pago seguro:{" "}
                  {textoPagoSeguro({ esPreventa: producto.esPreventa, mpActivo })}
                </span>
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

        {/* Relacionados (Sección 6 §2.8): no frenan el primer envío (H1, precio y foto). */}
        {(producto.franquicia || producto.categoriaSlug) && (
          <Suspense
            fallback={
              <div className="mx-auto max-w-[1180px] px-7 pb-20 pt-6">
                <EsqueletoRejilla cantidad={4} />
              </div>
            }
          >
            <Relacionados
              id={producto.id}
              serie={producto.franquicia}
              categoriaSlug={producto.categoriaSlug}
              avisoPrivacidadActivo={config.pedidoConfiableActivo}
            />
          </Suspense>
        )}
    </>
  );
}

/**
 * Relacionados (Sección 6 §2.8): primero «Más de {serie}» y, si faltan, de la
 * misma categoría. Dos lecturas sin q en paralelo (cacheadas 60 s), ya sin el
 * producto actual (excluir_id). Un error oculta SOLO esta sección.
 */
async function Relacionados({
  id,
  serie,
  categoriaSlug,
  avisoPrivacidadActivo,
}: {
  id: string;
  serie: EtiquetaFicha | null;
  categoriaSlug: string | null;
  avisoPrivacidadActivo: boolean;
}) {
  let deSerie: Producto[] = [];
  let deCategoria: Producto[] = [];
  try {
    [deSerie, deCategoria] = await Promise.all([
      serie
        ? buscarCatalogo({ ...FILTROS_VACIOS, franquicia: serie.slug }, { porPagina: 4, excluirId: id }).then(
            (r) => r.productos,
          )
        : [],
      categoriaSlug
        ? buscarCatalogo({ ...FILTROS_VACIOS, categoria: categoriaSlug }, { porPagina: 4, excluirId: id }).then(
            (r) => r.productos,
          )
        : [],
    ]);
  } catch (e) {
    capturarError("ficha.relacionados", e, { id });
    return null;
  }
  const deLaSerie = new Set(deSerie.map((p) => p.id));
  const relacionados = [...deSerie, ...deCategoria.filter((p) => !deLaSerie.has(p.id))].slice(0, 4);
  if (relacionados.length === 0) return null;
  const titulo = serie && deSerie.length > 0 ? `Más de ${serie.nombre}` : "Productos relacionados";
  return (
    <section aria-labelledby="relacionados" className="mx-auto max-w-[1180px] px-7 pb-20 pt-6">
      <div className="mb-9 text-center">
        <div className="text-[12px] uppercase tracking-[0.3em] text-dorado-osc">
          También te puede gustar
        </div>
        <h2 id="relacionados" className="mt-2 font-serif text-[30px] font-medium italic">
          {titulo}
        </h2>
        <div className="mx-auto mt-[14px] h-px w-[54px] bg-dorado" />
      </div>
      <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
        {relacionados.map((p) => (
          <TarjetaProducto key={p.id} producto={p} avisoPrivacidadActivo={avisoPrivacidadActivo} />
        ))}
      </div>
    </section>
  );
}
