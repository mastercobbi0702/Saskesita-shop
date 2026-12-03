import Link from "next/link";
import Image from "next/image";
import { obtenerCategorias } from "@/lib/datos/catalogo";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { obtenerMarquesina } from "@/lib/datos/marquesina";
import { capturarError } from "@/lib/observabilidad";
import { UMBRAL_ENVIO_GRATIS_DEFECTO } from "@/lib/constantes";
import { pesos } from "@/lib/formato";
import IconoCarrito from "@/components/tienda/IconoCarrito";
import Marquesina from "@/components/tienda/Marquesina";
import IconoFavoritos from "@/components/tienda/IconoFavoritos";
import IconoCategoria from "@/components/tienda/IconoCategoria";
import BuscadorHeader from "@/components/tienda/BuscadorHeader";
import MenuMovil from "@/components/tienda/MenuMovil";
import ReiniciarAlNavegar from "@/components/tienda/ReiniciarAlNavegar";
import Icono from "@/components/ui/Icono";

/** Clase compartida de cada enlace del menú (ícono + texto en una fila). */
const ENLACE_NAV =
  "inline-flex items-center gap-1.5 text-gris transition-colors duration-200 hover:text-tinta";
const ICONO_NAV = "h-[18px] w-[18px] shrink-0 text-rosa-vivo";

/**
 * Encabezado global de la tienda: barra superior de aviso, header con logo,
 * buscador e iconos, y barra de navegación de categorías (desde la base).
 * Es un Server Component: carga las categorías reales de Supabase.
 */
export default async function Header() {
  // Categorías y configuración pública en paralelo (ambas cacheadas). Si la
  // config falla, la barra cae al umbral por defecto sin romper el header.
  const [categorias, config, marquesina] = await Promise.all([
    obtenerCategorias().catch((e: unknown) => {
      capturarError("encabezado.categorias", e);
      return [];
    }),
    obtenerConfigCheckout().catch(() => null),
    obtenerMarquesina().catch(() => null),
  ]);
  const umbralEnvioGratis =
    config?.umbralEnvioGratis ?? UMBRAL_ENVIO_GRATIS_DEFECTO;

  return (
    <header className="sticky top-0 z-10">
      {/* Marquesina (Sección 3, pieza 6): lo que la dueña guardó en «Portada»
          (fase 6). Sin configurar, los avisos de siempre; el umbral sale de la
          misma configuración que cobra el checkout. */}
      <Marquesina
        avisos={
          marquesina ?? [
            `Envío gratis en compras desde ${pesos(umbralEnvioGratis)}`,
            "Preventas abiertas cada mes",
          ]
        }
      />

      {/* Header principal */}
      <div className="border-b border-linea bg-crema">
        <div className="mx-auto flex max-w-[1180px] items-center gap-[28px] px-7 py-[22px]">
          {/* Logo */}
          <Link
            href="/"
            className="leading-none"
            aria-label="Saskesita · Inicio"
          >
            <Image
              src="/logo.png"
              alt="Saskesita · Tiendita online"
              width={54}
              height={54}
              loading="eager"
              className="h-[54px] w-auto"
            />
          </Link>

          {/* Buscador (oculto en móvil, como en la maqueta) */}
          <ReiniciarAlNavegar>
            <BuscadorHeader />
          </ReiniciarAlNavegar>

          {/* Iconos */}
          <div className="flex gap-5 text-[19px] text-tinta">
            <IconoFavoritos />
            <Link
              prefetch={false}
              href="/cuenta"
              title="Mi cuenta"
              aria-label="Mi cuenta"
              /* WCAG 2.2 · A11Y-03 (SC 2.5.8): control solo-ícono con área
                 táctil mínima de 24×24px. inline-flex centrado para no alterar
                 la alineación de la fila de iconos. */
              className="inline-flex min-h-6 min-w-6 items-center justify-center transition-colors hover:text-dorado"
            >
              <Icono nombre="persona" />
            </Link>
            <IconoCarrito />
          </div>

          {/* Menú hamburguesa (solo móvil): drawer con categorías y accesos */}
          <ReiniciarAlNavegar>
            <MenuMovil categorias={categorias} />
          </ReiniciarAlNavegar>
        </div>

        {/* Navegación de categorías (solo escritorio; en móvil vive en el
            drawer de MenuMovil para no apretar la fila con flex-wrap) */}
        <nav
          className="hidden border-t border-linea bg-crema md:block"
          aria-label="Categorías"
        >
          <ul className="mx-auto flex max-w-[1180px] flex-wrap justify-center gap-x-[30px] gap-y-2 px-7 py-[13px] text-[13.5px] tracking-[0.04em]">
            <li>
              <Link href="/catalogo" className={ENLACE_NAV}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={ICONO_NAV}
                  aria-hidden
                >
                  <rect x="4" y="4" width="6" height="6" rx="1.2" />
                  <rect x="14" y="4" width="6" height="6" rx="1.2" />
                  <rect x="4" y="14" width="6" height="6" rx="1.2" />
                  <rect x="14" y="14" width="6" height="6" rx="1.2" />
                </svg>
                Catálogo
              </Link>
            </li>
            {categorias.map((categoria) => (
              <li key={categoria.id}>
                <Link
                  href={`/catalogo?categoria=${categoria.slug}`}
                  className={ENLACE_NAV}
                >
                  <IconoCategoria slug={categoria.slug} className={ICONO_NAV} />
                  {categoria.nombre}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/catalogo?preventa=1" className={ENLACE_NAV}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={ICONO_NAV}
                  aria-hidden
                >
                  <path d="M12 3.2l1.9 4.9 4.9 1.9-4.9 1.9L12 16.8l-1.9-4.9L5.2 10l4.9-1.9z" />
                </svg>
                Preventas
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
