import Link from "next/link";
import Image from "next/image";
import { obtenerCategorias } from "@/lib/datos/catalogo";
import IconoCarrito from "@/components/tienda/IconoCarrito";

/**
 * Encabezado global de la tienda: barra superior de aviso, header con logo,
 * buscador e iconos, y barra de navegación de categorías (desde la base).
 * Es un Server Component: carga las categorías reales de Supabase.
 */
export default async function Header() {
  const categorias = await obtenerCategorias();

  return (
    <header className="sticky top-0 z-10">
      {/* Barra superior */}
      <div className="bg-tinta py-[9px] text-center text-[12.5px] uppercase tracking-[0.08em] text-[#F4ECE0]">
        Envío gratis en compras desde <span className="text-dorado">$5,000</span>
        &nbsp;·&nbsp; Preventas abiertas cada mes
      </div>

      {/* Header principal */}
      <div className="border-b border-linea bg-crema">
        <div className="mx-auto flex max-w-[1180px] items-center gap-[28px] px-7 py-[22px]">
          {/* Logo */}
          <Link href="/" className="leading-none" aria-label="Saskesita · Inicio">
            <Image
              src="/logo.png"
              alt="Saskesita · Tiendita online"
              width={54}
              height={54}
              priority
              className="h-[54px] w-auto"
            />
          </Link>

          {/* Buscador (oculto en móvil, como en la maqueta) */}
          <div className="hidden flex-1 items-center gap-2 rounded-[2px] border border-linea bg-white px-[14px] py-[10px] text-gris md:flex">
            <input
              type="text"
              placeholder="Buscar figuras, peluches, blind box…"
              className="flex-1 border-0 bg-transparent font-sans text-sm text-tinta outline-none placeholder:text-gris"
              aria-label="Buscar productos"
            />
            <span aria-hidden>🔍</span>
          </div>

          {/* Iconos */}
          <div className="flex gap-5 text-[19px] text-tinta">
            <Link
              href="#"
              title="Favoritos"
              aria-label="Favoritos"
              className="transition-colors hover:text-dorado"
            >
              ♡
            </Link>
            <Link
              href="/cuenta"
              title="Mi cuenta"
              aria-label="Mi cuenta"
              className="transition-colors hover:text-dorado"
            >
              👤
            </Link>
            <IconoCarrito />
          </div>
        </div>

        {/* Navegación de categorías */}
        <nav className="border-t border-linea bg-crema" aria-label="Categorías">
          <ul className="mx-auto flex max-w-[1180px] flex-wrap justify-center gap-x-[30px] gap-y-2 px-7 py-[13px] text-[13.5px] tracking-[0.04em]">
            <li>
              <Link href="/catalogo" className="text-gris transition-colors duration-200 hover:text-tinta">
                Catálogo
              </Link>
            </li>
            {categorias.map((categoria) => (
              <li key={categoria.id}>
                <Link
                  href={`/catalogo?categoria=${categoria.slug}`}
                  className="text-gris transition-colors duration-200 hover:text-tinta"
                >
                  {categoria.nombre}
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/catalogo?preventa=1"
                className="text-gris transition-colors duration-200 hover:text-tinta"
              >
                Preventas
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
