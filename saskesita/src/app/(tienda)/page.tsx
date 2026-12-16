import type { Metadata } from "next";
import { OG_BASE } from "@/lib/seo";
import Link from "next/link";
import Image from "next/image";
import TarjetaProducto from "@/components/tienda/TarjetaProducto";
import EncabezadoSeccion from "@/components/ui/EncabezadoSeccion";
import Boton from "@/components/ui/Boton";
import IconoCategoria from "@/components/tienda/IconoCategoria";
import FondoRespira from "@/components/tienda/FondoRespira";
import FotoEnCamino from "@/components/tienda/FotoEnCamino";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import {
  listarNovedades,
  listarPreventas,
  obtenerCategorias,
  obtenerDestacadoPortada,
} from "@/lib/datos/catalogo";
import { mercadoPagoActivo } from "@/lib/pagos/mercadopago";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";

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
  const [novedades, preventas, categorias, config, destacado] = await Promise.all([
    listarNovedades(4),
    listarPreventas(4),
    obtenerCategorias(),
    obtenerConfigCheckout(),
    obtenerDestacadoPortada(),
  ]);
  // Panel «Hoy» §5: sin destacado con foto, el producto comprable más nuevo con foto.
  const conFoto = novedades.find((p) => p.imagen);
  const heroe = destacado ?? (conFoto ? { producto: conFoto, serie: null } : null);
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
                  {heroe?.serie ?? "Colección destacada"}
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* NOVEDADES */}
        {novedades.length > 0 && (
          <section className="sk-aparece py-16">
            <div className="mx-auto max-w-[1180px] px-7">
              <EncabezadoSeccion kicker="Recién llegado" titulo="Novedades" />
              <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
                {novedades.map((producto) => (
                  <TarjetaProducto key={producto.id} producto={producto} />
                ))}
              </div>
            </div>
          </section>
        )}

        {/* POR CATEGORÍA */}
        {categorias.length > 0 && (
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
                    <IconoCategoria
                      slug={categoria.slug}
                      className="mx-auto h-11 w-11 text-rosa-vivo"
                    />
                    <div className="mt-3 font-serif text-[18px]">
                      {categoria.nombre}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* EN PREVENTA */}
        {preventas.length > 0 && (
          <section className="sk-aparece py-16">
            <div className="mx-auto max-w-[1180px] px-7">
              <EncabezadoSeccion kicker="Aparta la tuya" titulo="En preventa" />
              <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
                {preventas.map((producto) => (
                  <TarjetaProducto key={producto.id} producto={producto} />
                ))}
              </div>
            </div>
          </section>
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
