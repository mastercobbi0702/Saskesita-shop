import Link from "next/link";
import Image from "next/image";
import Etiqueta from "@/components/ui/Etiqueta";
import BotonFavorito from "@/components/tienda/BotonFavorito";

/**
 * Datos de un producto tal como se muestran en las tarjetas.
 * Las fotos son emojis (marcador), igual que en las maquetas.
 */
export interface Producto {
  /** Identificador único (para keys y futuras rutas). */
  id: string;
  /** Emoji que hace de imagen del producto. */
  emoji: string;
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
  /** Nota de anticipo opcional, junto al precio (ej. "anticipo 50%"). */
  anticipo?: string;
  /** Destino del enlace de la tarjeta. Por defecto la ficha de producto. */
  href?: string;
  /** URL de la imagen principal del producto (si tiene); si no, se usa el emoji. */
  imagen?: string | null;
}

interface PropsTarjetaProducto {
  producto: Producto;
  /** Si la tarjeta está sobre el pliegue (candidata a LCP): carga la imagen de
   *  inmediato (`eager` + `fetchPriority=high`) en vez de diferirla. */
  prioridad?: boolean;
}

/**
 * Tarjeta de producto reutilizable, replicando `.card` de las maquetas:
 * marco con emoji, etiqueta de preventa opcional, botón de favorito,
 * categoría, nombre, precio (con nota de anticipo opcional) y CTA.
 */
export default function TarjetaProducto({
  producto,
  prioridad = false,
}: PropsTarjetaProducto) {
  const {
    emoji,
    categoria,
    marca,
    nombre,
    precio,
    preventa = false,
    agotado = false,
    anticipo,
    href = "#",
    imagen,
  } = producto;

  return (
    <div className="group relative overflow-hidden rounded-[12px] border border-linea bg-white transition-all duration-[250ms] hover:-translate-y-1 hover:shadow-[0_16px_38px_rgba(228,132,168,0.14)]">
      {/* ♡ funcional: va FUERA del enlace para no anidar un botón dentro de <a>. */}
      <BotonFavorito
        producto={producto}
        className="absolute right-[14px] top-3 z-[2]"
      />

      {/* El enlace solo NAVEGA a la ficha (no agrega al carrito); el aria-label
          describe la acción real para no engañar a los lectores de pantalla,
          aunque el texto visible conserve "Agregar al carrito"/"Reservar". */}
      <Link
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
        {/* Imagen: foto real si existe, si no el emoji en marco */}
        {imagen ? (
          <div className="relative aspect-square overflow-hidden rounded-t-[12px] border-b border-linea">
            <Image
              src={imagen}
              alt={nombre}
              fill
              sizes="(max-width:768px) 50vw, 25vw"
              className="object-cover"
              loading={prioridad ? "eager" : undefined}
              fetchPriority={prioridad ? "high" : undefined}
            />
          </div>
        ) : (
          <div className="flex aspect-square items-center justify-center rounded-t-[12px] border-b border-linea bg-gradient-to-b from-crema to-beige text-[74px]">
            {emoji}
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
            {preventa ? "Reservar" : agotado ? "Agotado" : "Agregar al carrito"}
          </span>
        </div>
      </Link>
    </div>
  );
}
