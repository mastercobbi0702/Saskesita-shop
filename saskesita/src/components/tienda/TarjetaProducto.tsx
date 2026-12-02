import Link from "next/link";
import Image from "next/image";
import Etiqueta from "@/components/ui/Etiqueta";
import FotoEnCamino from "@/components/tienda/FotoEnCamino";
import BotonFavorito from "@/components/tienda/BotonFavorito";
import { UMBRAL_STOCK_BAJO } from "@/lib/constantes";
import { SIZES_REJILLA_4 } from "@/components/tienda/rejillas";
import type { MotivoNoComprable } from "@/lib/tienda/avisame";

/** Datos de un producto tal como se muestran en las tarjetas. */
export interface Producto {
  /** Identificador único (para keys y futuras rutas). */
  id: string;
  /** Categoría en mayúsculas pequeñas (ej. "Figura", "Blind box"). */
  categoria: string;
  /** Nombre del producto. */
  nombre: string;
  /** Precio formateado sin símbolo (ej. "499.00"). */
  precio: string;
  /** Marca del producto (opcional), mostrada bajo la categoría. */
  marca?: string | null;
  /** Si es preventa, muestra la etiqueta y cambia el CTA a "Reservar". */
  preventa?: boolean;
  /** Si está agotado (contado sin stock): muestra el badge y el CTA "Agotado". */
  agotado?: boolean;
  /** Stock total disponible (suma de variantes). Si viene y es ≤ el umbral de
   *  stock bajo, la tarjeta muestra el badge "¡Últimas piezas!" (solo contado). */
  stockTotal?: number | null;
  /** Nota de anticipo opcional, junto al precio (ej. "anticipo 50%"). */
  anticipo?: string;
  /** Destino del enlace de la tarjeta. Por defecto la ficha de producto. */
  href?: string;
  /** URL de la imagen principal del producto (si tiene); si no, «Foto en camino». */
  imagen?: string | null;
  /** Por qué no se puede comprar (Sección 6, A.4). Manda sobre `agotado`. */
  motivoNoComprable?: MotivoNoComprable | null;
  /** Segunda foto: se monta al pasar el cursor (Sección 3 §6). */
  imagen2?: string | null;
  /** Fecha estimada de llegada de la preventa (YYYY-MM-DD). */
  fechaEstimada?: string | null;
}

interface PropsTarjetaProducto {
  producto: Producto;
  /** Si la tarjeta está sobre el pliegue (candidata a LCP): carga la imagen de
   *  inmediato (`eager` + `fetchPriority=high`) en vez de diferirla. */
  prioridad?: boolean;
  /** `sizes` de la foto según la rejilla (ver `rejillas.ts`). */
  sizes?: string;
}

/**
 * Tarjeta de producto reutilizable, replicando `.card` de las maquetas:
 * marco con emoji, etiqueta de preventa opcional, botón de favorito,
 * categoría, nombre, precio (con nota de anticipo opcional) y CTA.
 */
export default function TarjetaProducto({
  producto,
  prioridad = false,
  sizes = SIZES_REJILLA_4,
}: PropsTarjetaProducto) {
  const {
    categoria,
    marca,
    nombre,
    precio,
    preventa = false,
    agotado = false,
    stockTotal,
    anticipo,
    href = "#",
    imagen,
  } = producto;

  // Urgencia honesta: solo para productos de contado con stock real y bajo.
  // Las preventas no tienen stock físico y los agotados ya llevan su badge.
  const pocasPiezas =
    !preventa &&
    !agotado &&
    stockTotal != null &&
    stockTotal > 0 &&
    stockTotal <= UMBRAL_STOCK_BAJO;

  return (
    <div className="group relative overflow-hidden rounded-[12px] border border-linea bg-white transition-all duration-[250ms] hover:-translate-y-1 hover:shadow-[0_16px_38px_rgba(228,132,168,0.14)]">
      {/* ♡ funcional: va FUERA del enlace para no anidar un botón dentro de <a>. */}
      <BotonFavorito
        producto={producto}
        className="absolute right-[14px] top-3 z-[2]"
      />

      {/* El enlace solo NAVEGA a la ficha (no agrega al carrito); el texto
          visible del CTA ("Ver producto"/"Reservar") y el aria-label describen
          esa misma acción para no engañar a nadie, con o sin lector de pantalla. */}
      <Link
        prefetch={false}
        href={href}
        className="block"
        aria-label={
          preventa ? `Ver preventa: ${nombre}` : `Ver producto: ${nombre}`
        }
      >
        {preventa && (
          <Etiqueta className="absolute left-[14px] top-[14px] z-[1]" />
        )}
        {!preventa && agotado && (
          <span className="absolute left-[14px] top-[14px] z-[1] rounded-full bg-tinta/85 px-3 py-1 text-[11px] uppercase tracking-[0.08em] text-white">
            Agotado
          </span>
        )}
        {/* Urgencia real de stock: mismo formato que "Agotado" pero en dorado
            (tono suave de la paleta); texto real, no solo color (a11y). */}
        {pocasPiezas && (
          <span className="absolute left-[14px] top-[14px] z-[1] rounded-full bg-dorado px-3 py-1 text-[11px] uppercase tracking-[0.08em] text-tinta">
            ¡Últimas piezas!
          </span>
        )}
        {/* Foto real; sin foto, «Foto en camino». */}
        {imagen ? (
          <div className="relative aspect-square overflow-hidden rounded-t-[12px] border-b border-linea">
            <Image
              src={imagen}
              alt={nombre}
              fill
              sizes={sizes}
              className="object-cover"
              loading={prioridad ? "eager" : undefined}
              fetchPriority={prioridad ? "high" : undefined}
            />
          </div>
        ) : (
          <div className="aspect-square overflow-hidden rounded-t-[12px] border-b border-linea">
            <FotoEnCamino />
          </div>
        )}

        {/* Información */}
        <div className="px-5 pb-6 pt-5 text-center">
          <div className="text-[11px] uppercase tracking-[0.18em] text-gris">
            {categoria}
          </div>
          {marca && (
            <div className="mt-[2px] text-[12px] font-medium text-dorado-osc">
              {marca}
            </div>
          )}
          <h3 className="mb-[10px] mt-[6px] font-serif text-[18px] font-semibold">
            {nombre}
          </h3>
          <div className="mb-4 text-[17px] text-tinta">
            ${precio}
            {anticipo && (
              <small className="text-[13px] text-gris"> · {anticipo}</small>
            )}
          </div>
          <span className="inline-block border-b border-dorado pb-[3px] text-xs uppercase tracking-[0.12em] text-dorado-osc transition-colors group-hover:border-tinta group-hover:text-tinta">
            {preventa ? "Reservar" : agotado ? "Agotado" : "Ver producto"}
          </span>
        </div>
      </Link>
    </div>
  );
}
