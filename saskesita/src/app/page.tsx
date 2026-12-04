import type { Metadata } from "next";
import { OG_BASE } from "@/lib/seo";
import Link from "next/link";
import Image from "next/image";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import TarjetaProducto from "@/components/tienda/TarjetaProducto";
import EncabezadoSeccion from "@/components/ui/EncabezadoSeccion";
import Boton from "@/components/ui/Boton";
import IconoCategoria from "@/components/tienda/IconoCategoria";
import { stickerPorClave } from "@/lib/stickers";
import {
  listarNovedades,
  listarPreventas,
  obtenerCategorias,
} from "@/lib/datos/catalogo";
import { mercadoPagoActivo } from "@/lib/pagos/mercadopago";

/**
 * Bloques de la franja de confianza. El texto de "Pagos seguros" depende de si
 * Mercado Pago está activo, para no prometer tarjeta/OXXO/MSI cuando la tienda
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
        ? "Tarjeta, MSI, OXXO y transferencia"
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
  const [novedades, preventas, categorias] = await Promise.all([
    listarNovedades(4),
    listarPreventas(4),
    obtenerCategorias(),
  ]);
  const bloquesConfianza = confianza(mercadoPagoActivo());

  return (
    <>
      <Header />

      <main id="contenido" tabIndex={-1} className="flex-1">
        {/* HERO */}
        <section className="overflow-hidden border-b border-linea bg-[linear-gradient(135deg,var(--rosa-suave)_0%,var(--crema)_55%,var(--beige)_130%)]">
          <div className="mx-auto flex min-h-[430px] max-w-[1180px] flex-col items-center gap-10 px-7 py-[30px] text-center md:flex-row md:text-left">
            <div className="md:flex-[1.05]">
              {/* Guiño tierno de marca (Camino A) */}
              <span className="mb-3 inline-block italic text-rosa-vivo">
                hecho con cariño ♥
              </span>
              <div className="mb-4 font-sans text-xs uppercase tracking-[0.3em] text-dorado-osc">
                Coleccionables japoneses · Acapulco
              </div>
              <h1 className="mb-[18px] font-serif text-[38px] font-semibold leading-[1.12] md:text-[52px]">
                Piezas que se{" "}
                <em className="italic text-rosa-palo">atesoran</em>,
                <br />
                elegidas con cariño.
              </h1>
              <p className="mx-auto mb-7 max-w-[430px] text-base text-gris md:mx-0">
                Figuras, blind box, peluches y más, directo de Japón a tu
                colección. Preventas, envíos a todo México y atención de verdad.
              </p>
              <Boton href="/catalogo" variante="solido">
                Ver catálogo
              </Boton>
            </div>

            {/* Marco destacado */}
            <div className="flex justify-center md:flex-[0.95]">
              <div className="relative flex h-[360px] w-[330px] items-center justify-center border border-dorado bg-white/45 before:absolute before:inset-[10px] before:border before:border-[rgba(201,168,106,0.4)] before:content-['']">
                <span className="text-[120px] [filter:saturate(.9)]">🎎</span>
                {/* Mascota decorativa que asoma en la esquina para dar vida al
                    marco (decorativa: aria-hidden, sin valor semántico). */}
                <Image
                  src={stickerPorClave("hero")}
                  alt=""
                  aria-hidden
                  width={96}
                  height={96}
                  className="pointer-events-none absolute -right-5 -top-6 h-24 w-24 rotate-6 object-contain drop-shadow-[0_6px_14px_rgba(228,132,168,0.35)]"
                />
                <span className="absolute -bottom-px -left-px -right-px bg-tinta px-2 py-[7px] text-center text-[11px] uppercase tracking-[0.2em] text-[#F4ECE0]">
                  Colección destacada
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* NOVEDADES */}
        {novedades.length > 0 && (
          <section className="py-16">
            <div className="mx-auto max-w-[1180px] px-7">
              <EncabezadoSeccion kicker="Recién llegado" titulo="Novedades" />
              <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
                {novedades.map((producto, i) => (
                  <TarjetaProducto
                    key={producto.id}
                    producto={producto}
                    prioridad={i === 0}
                  />
                ))}
              </div>
            </div>
          </section>
        )}

        {/* POR CATEGORÍA */}
        {categorias.length > 0 && (
          <section className="bg-rosa-suave py-16">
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
          <section className="py-16">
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
      </main>

      <Footer />
    </>
  );
}
