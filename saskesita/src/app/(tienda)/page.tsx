import type { Metadata } from "next";
import { OG_BASE } from "@/lib/seo";
import Link from "next/link";
import Image from "next/image";
import TarjetaProducto, { type Producto } from "@/components/tienda/TarjetaProducto";
import EncabezadoSeccion from "@/components/ui/EncabezadoSeccion";
import Boton from "@/components/ui/Boton";
import IconoCategoria from "@/components/tienda/IconoCategoria";
import FondoRespira from "@/components/tienda/FondoRespira";
import FotoEnCamino from "@/components/tienda/FotoEnCamino";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import { obtenerCategorias } from "@/lib/datos/catalogo";
import { obtenerPortada } from "@/lib/datos/portada";
import { textoCierre } from "@/lib/preventas/estado";
import { mercadoPagoActivo } from "@/lib/pagos/mercadopago";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { capturarError } from "@/lib/observabilidad";

/**
 * Bloques de la franja de confianza. El texto de "Pagos seguros" depende de si
 * Mercado Pago está activo, para no prometer tarjeta y MSI cuando la tienda
 * solo acepta transferencia y contra entrega.
 */
function confianza(mpActivo: boolean): { titulo: string; texto: string }[] {
  return [
    {
      titulo: "Envío a todo México",
      texto: "Estafeta, FedEx y Correos · gratis desde $5,000",
    },
    {
      titulo: "Pagos seguros",
      texto: mpActivo
        ? "Tarjeta, MSI y transferencia"
        : "Transferencia y pago contra entrega",
    },
    {
      titulo: "Atención cercana",
      texto: "Te acompañamos por WhatsApp en cada pedido",
    },
  ];
}

/** Dos puertas (Sección 6 §2.7); prefetch «auto», como «Ver catálogo». */
const PUERTAS = [
  { href: "/catalogo?disponibles=1", titulo: "En existencia", texto: "Listo para enviar hoy" },
  { href: "/catalogo?preventa=1", titulo: "Preventas", texto: "Aparta con poquito" },
] as const;

/** Sección de 4 tarjetas. Sin productos no se pinta: una lectura que falló se oculta. */
function SeccionProductos({
  kicker,
  titulo,
  productos,
  verTodo,
  cierre = false,
  avisoPrivacidadActivo,
}: {
  kicker: string;
  titulo: string;
  productos: Producto[];
  verTodo?: string;
  avisoPrivacidadActivo: boolean;
  /** «Cierra el …» debajo de cada tarjeta: texto fijo, sin tictac (Sección 6 §2.4, WCAG 2.2.2). */
  cierre?: boolean;
}) {
  if (productos.length === 0) return null;
  return (
    <section className="sk-aparece py-16">
      <div className="mx-auto max-w-[1180px] px-7">
        <EncabezadoSeccion kicker={kicker} titulo={titulo} />
        <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
          {productos.map((p) => (
            <div key={p.id} className="flex flex-col [&>:first-child]:flex-1">
              <TarjetaProducto producto={p} avisoPrivacidadActivo={avisoPrivacidadActivo} />
              {cierre && p.cierreEn && (
                <p className="mt-2 text-center text-[12.5px] text-tinta">{textoCierre(p.cierreEn)}</p>
              )}
            </div>
          ))}
        </div>
        {verTodo && (
          <p className="mt-8 text-center">
            <Link
              href={verTodo}
              aria-label={`Ver todo: ${titulo}`}
              className="text-[13px] font-semibold uppercase tracking-[0.12em] text-rosa-osc underline"
            >
              Ver todo
            </Link>
          </p>
        )}
      </div>
    </section>
  );
}

export const metadata: Metadata = {
  title: "Inicio · Saskesita",
  description:
    "Figuras, blind box, peluches y más, directo de Japón a tu colección. Preventas, envíos a todo México y atención de verdad.",
  // Canonical autorreferente: la home es la landing de anuncios/redes y suele
  // recibir ?utm_*/?fbclid; sin esto Google podría indexar una variante
  // parametrizada. Se resuelve a absoluto con el metadataBase del layout raíz.
  alternates: { canonical: "/" },
  // og:title propio (no el genérico del layout) para que al compartir la home
  // muestre su título descriptivo. `openGraph` reemplaza al del layout (no se
  // fusiona): OG_BASE conserva siteName/locale/type.
  openGraph: {
    ...OG_BASE,
    url: "/",
    title: "Saskesita · Coleccionables japoneses de Japón",
    description:
      "Figuras, blind box, peluches y más, directo de Japón a tu colección. Preventas y envíos a todo México.",
  },
};

export default async function Home() {
  const [portada, categorias, config] = await Promise.all([
    obtenerPortada(),
    obtenerCategorias().catch((e: unknown) => {
      capturarError("portada.categorias", e);
      return [];
    }),
    obtenerConfigCheckout(),
  ]);
  const heroe = portada.heroe;
  const bloquesConfianza = confianza(mercadoPagoActivo(config));

  return (
    <>
        {/* HERO (Sección 3 §6): foto destacada como LCP, sin animación encima;
            la mascota y sus chispas llegan después de `load`. */}
        <section className="relative overflow-hidden border-b border-linea bg-[linear-gradient(135deg,var(--rosa-suave)_0%,var(--crema)_55%,var(--beige)_130%)]">
          <FondoRespira />
          <div className="relative mx-auto flex min-h-[430px] max-w-[1180px] flex-col items-center gap-10 px-7 py-[30px] text-center md:flex-row md:text-left">
            <div className="md:flex-[1.05]">
              {/* rosa-osc, no rosa-vivo: el rosa-vivo da 3.8:1 sobre el degradado del héroe (< 4.5:1 para texto normal). */}
              <span className="mb-3 inline-block italic text-rosa-osc">hecho con cariño ♥</span>
              <div className="mb-4 font-sans text-xs uppercase tracking-[0.3em] text-dorado-osc">
                Coleccionables japoneses · Acapulco
              </div>
              <h1 className="mb-[18px] font-serif text-[38px] font-semibold leading-[1.12] md:text-[52px]">
                Piezas que se <em className="italic text-rosa-palo">atesoran</em>,
                <br />
                elegidas con cariño.
              </h1>
              <p className="mx-auto mb-7 max-w-[430px] text-base text-gris md:mx-0">
                Figuras, blind box, peluches y más para tu colección. Preventas, envíos a todo México y
                atención de verdad.
              </p>
              {/* La estrella de la pantalla: el único CTA que late. */}
              <Boton href="/catalogo" variante="solido" className="sk-late">
                Ver catálogo
              </Boton>
            </div>

            <div className="flex justify-center md:flex-[0.95]">
              <figure className="relative m-0 h-[360px] w-[330px] border border-dorado bg-white p-[14px] shadow-[0_8px_20px_rgba(194,72,122,0.14)]">
                {heroe?.producto.imagen ? (
                  <Link
                    prefetch={false}
                    href={heroe.producto.href ?? "/catalogo"}
                    aria-label={`Ver ${heroe.producto.nombre}`}
                    className="relative block h-[302px] w-full"
                  >
                    <Image
                      src={heroe.producto.imagen}
                      alt={heroe.producto.nombre}
                      fill
                      sizes="302px"
                      loading="eager"
                      fetchPriority="high"
                      className="object-contain"
                    />
                  </Link>
                ) : (
                  <span className="block h-[302px]">
                    <FotoEnCamino />
                  </span>
                )}
                <MascotaTrasCarga momento="saluda" tamano={96} className="-right-6 -top-8 h-24 w-24" />
                <figcaption className="absolute -bottom-px -left-px -right-px bg-tinta px-2 py-[7px] text-center text-[11px] uppercase tracking-[0.2em] text-[#F4ECE0]">
                  {heroe?.serie ? `Colección destacada · ${heroe.serie}` : "Colección destacada"}
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* DOS PUERTAS */}
        <nav
          aria-label="Comprar por tipo"
          className="mx-auto grid max-w-[1180px] grid-cols-1 gap-4 px-7 pt-12 md:grid-cols-2"
        >
          {PUERTAS.map((p) => (
            <Link
              key={p.href}
              href={p.href}
              className="flex min-h-[72px] flex-col justify-center rounded-[18px] border border-linea bg-crema px-6 py-5 text-center transition-colors duration-200 hover:bg-white md:text-left"
            >
              <span className="font-serif text-[20px] text-tinta">{p.titulo}</span>
              <span className="text-[13px] text-gris">{p.texto}</span>
            </Link>
          ))}
        </nav>

        <SeccionProductos
          kicker="Recién llegado"
          titulo="Lo más nuevo"
          productos={portada.nuevos}
          verTodo="/catalogo"
          avisoPrivacidadActivo={config.pedidoConfiableActivo}
        />
        <SeccionProductos
          kicker="Quedan pocas"
          titulo="Últimas piezas"
          productos={portada.ultimas}
          avisoPrivacidadActivo={config.pedidoConfiableActivo}
        />

        {/* PREVENTAS: «Preventas por cerrar» (M3, 7 días, solo abiertas); si no hay, «En preventa». */}
        {portada.porCerrar.length > 0 ? (
          <SeccionProductos
            kicker="Últimos días para apartar"
            titulo="Preventas por cerrar"
            productos={portada.porCerrar}
            verTodo="/catalogo?preventa=1&orden=cierre"
            cierre
            avisoPrivacidadActivo={config.pedidoConfiableActivo}
          />
        ) : (
          <SeccionProductos
            kicker="Aparta la tuya"
            titulo="En preventa"
            productos={portada.preventas}
            verTodo="/catalogo?preventa=1"
            avisoPrivacidadActivo={config.pedidoConfiableActivo}
          />
        )}

        {/* COLECCIONES POR SERIE; con menos de 2 series con piezas, POR CATEGORÍA (como antes) */}
        {portada.colecciones.length > 0 ? (
          <section className="sk-aparece bg-rosa-suave py-16">
            <div className="mx-auto max-w-[1180px] px-7">
              <EncabezadoSeccion kicker="Explora" titulo="Colecciones por serie" />
              <ul className="grid grid-cols-2 gap-[18px] md:grid-cols-3">
                {portada.colecciones.map((s) => (
                  <li key={s.slug}>
                    <Link
                      prefetch={false}
                      href={`/catalogo?franquicia=${s.slug}`}
                      className="block overflow-hidden rounded-[18px] border border-linea bg-crema transition-colors duration-200 hover:bg-white"
                    >
                      {s.imagen && (
                        <span className="relative block aspect-[4/3]">
                          <Image
                            src={s.imagen}
                            alt=""
                            fill
                            sizes="(min-width: 1180px) 368px, (min-width: 768px) 33vw, calc(50vw - 41px)"
                            className="object-cover"
                          />
                        </span>
                      )}
                      <span className="block px-[18px] pt-4 text-center font-serif text-[18px]">{s.nombre}</span>
                      <span className="block pb-4 text-center text-[12.5px] text-gris">
                        {s.n} {s.n === 1 ? "pieza" : "piezas"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ) : (
          categorias.length > 0 && (
            <section className="sk-aparece bg-rosa-suave py-16">
              <div className="mx-auto max-w-[1180px] px-7">
                <EncabezadoSeccion kicker="Explora" titulo="Por categoría" />
                <div className="grid grid-cols-2 gap-[18px] md:grid-cols-4">
                  {categorias.slice(0, 4).map((categoria) => (
                    <Link
                      key={categoria.id}
                      href={`/catalogo?categoria=${categoria.slug}`}
                      className="rounded-[18px] border border-linea bg-crema px-[18px] py-[34px] text-center transition-colors duration-200 hover:bg-white"
                    >
                      <IconoCategoria slug={categoria.slug} className="mx-auto h-11 w-11 text-rosa-vivo" />
                      <div className="mt-3 font-serif text-[18px]">{categoria.nombre}</div>
                    </Link>
                  ))}
                </div>
              </div>
            </section>
          )
        )}

        {/* FRANJA DE CONFIANZA */}
        <div className="mx-auto max-w-[1180px] px-7">
          <div className="grid grid-cols-1 gap-[30px] border-y border-linea py-[50px] text-center md:grid-cols-3">
            {bloquesConfianza.map((bloque) => (
              <div key={bloque.titulo}>
                <div className="text-[26px] text-rosa-vivo">♥</div>
                <h3 className="mb-1 mt-2 font-serif text-[17px]">
                  {bloque.titulo}
                </h3>
                <p className="text-[13px] text-gris">{bloque.texto}</p>
              </div>
            ))}
          </div>
        </div>
    </>
  );
}
