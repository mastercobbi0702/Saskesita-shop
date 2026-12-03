import Link from "next/link";
import Image from "next/image";
import BotonFavorito from "@/components/tienda/BotonFavorito";
import EtiquetaEstado from "@/components/tienda/EtiquetaEstado";
import FotoEnCamino from "@/components/tienda/FotoEnCamino";
import SegundaFoto from "@/components/tienda/SegundaFoto";
import { SIZES_REJILLA_4 } from "@/components/tienda/rejillas";
import IndicadorPendiente from "@/components/ui/IndicadorPendiente";
import { TEXTO_AVISAME, TEXTO_MOTIVO, type MotivoNoComprable } from "@/lib/tienda/avisame";
import { estadoTarjeta } from "@/lib/tienda/estado-tarjeta";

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
  /** Contado sin disponible (los favoritos guardados antes de la fase 4 solo traen esto). */
  agotado?: boolean;
  /** Stock total disponible; con 1 a 3 piezas, «¡Últimas N piezas!» (solo contado). */
  stockTotal?: number | null;
  /** Nota de anticipo opcional, junto al precio (ej. "anticipo 50%"). */
  anticipo?: string;
  /** Destino del enlace de la tarjeta. Por defecto la ficha de producto. */
  href?: string;
  /** Foto principal; sin foto, «Foto en camino». */
  imagen?: string | null;
  /** Por qué no se puede comprar (Sección 6, A.4). Manda sobre `agotado`. */
  motivoNoComprable?: MotivoNoComprable | null;
  /** Segunda foto: se monta al pasar el cursor (Sección 3 §6). */
  imagen2?: string | null;
  /** Fecha estimada de llegada de la preventa (YYYY-MM-DD). */
  fechaEstimada?: string | null;
  /** Anexo A.4: false = no se puede comprar (se lista marcado y al final). */
  comprable?: boolean;
  /** Llegada estimada de la preventa (YYYY-MM-DD), para agrupar por mes. */
  llegada?: string | null;
  /** Cierre de la preventa (ISO, M3): «Cierra el …» en la portada. */
  cierreEn?: string | null;
}

interface PropsTarjetaProducto {
  producto: Producto;
  /** Sobre el pliegue (candidata a LCP): `eager` + `fetchPriority=high`. */
  prioridad?: boolean;
  /** `sizes` de la foto según la rejilla (ver `rejillas.ts`). */
  sizes?: string;
  /** Aparece al desplazar (pieza 12). Nunca en las que están sobre el pliegue. */
  aparece?: boolean;
  /** Tienda encendida (`pedidoConfiableActivo`): solo así existe «Avísame» (S21). Sin el dato, «Agotado». */
  avisoPrivacidadActivo?: boolean;
}

/**
 * Tarjeta de producto (Sección 3 §6 y §7): foto real sobre crema con la
 * segunda foto al pasar el cursor, etiqueta de estado con punto, y lo que no
 * se puede comprar en gris con la banda «AGOTADO» y su motivo en texto.
 */
export default function TarjetaProducto({
  producto,
  prioridad = false,
  sizes = SIZES_REJILLA_4,
  aparece = false,
  avisoPrivacidadActivo = false,
}: PropsTarjetaProducto) {
  const { categoria, marca, nombre, precio, preventa = false, anticipo, href = "#", imagen, imagen2 } = producto;
  const estado = estadoTarjeta(producto);
  const motivo = estado.tipo === "no_comprable" ? estado.motivo : null;
  // Apagada no se piden correos (sin aviso de privacidad): el «Agotado» de siempre, como la ficha.
  const cta = motivo
    ? avisoPrivacidadActivo
      ? TEXTO_AVISAME[motivo]
      : "Agotado"
    : preventa
      ? "Reservar"
      : "Ver producto";
  // El enlace lleva aria-label: el motivo va en él para que el lector lo diga.
  const etiquetaEnlace = `${preventa ? "Ver preventa" : "Ver producto"}: ${nombre}${motivo ? ` (${TEXTO_MOTIVO[motivo]})` : ""}`;

  return (
    <div
      className={`group relative overflow-hidden rounded-[12px] border border-linea bg-white transition-all duration-[250ms] hover:-translate-y-1 hover:shadow-[0_16px_38px_rgba(228,132,168,0.14)]${aparece ? " sk-aparece" : ""}`}
    >
      {/* ♡ funcional: va FUERA del enlace para no anidar un botón dentro de <a>. */}
      <BotonFavorito producto={producto} className="absolute right-[14px] top-3 z-[2]" />

      {/* El enlace solo NAVEGA a la ficha; el CTA visible dice esa misma acción. */}
      <Link prefetch={false} href={href} className="block" aria-label={etiquetaEnlace}>
        {/* Tope de ancho: deja libre el ♡ (right 14 + ~24 de ancho) y el texto envuelve. */}
        <EtiquetaEstado
          estado={estado}
          className="absolute left-[12px] top-[12px] z-[2] max-w-[calc(100%-56px)] [overflow-wrap:anywhere]"
        />
        <div
          className={`relative aspect-square overflow-hidden rounded-t-[12px] border-b border-linea bg-crema${motivo ? " sk-agotado" : ""}`}
        >
          {imagen ? (
            <>
              <Image
                src={imagen}
                alt={nombre}
                fill
                sizes={sizes}
                className="object-contain p-[6%]"
                loading={prioridad ? "eager" : undefined}
                fetchPriority={prioridad ? "high" : undefined}
              />
              {imagen2 && !motivo ? <SegundaFoto src={imagen2} sizes={sizes} /> : null}
            </>
          ) : (
            <FotoEnCamino />
          )}
          {motivo ? (
            <span aria-hidden className="sk-banda">
              Agotado
            </span>
          ) : null}
        </div>

        <div className="px-5 pb-6 pt-5 text-center">
          <div className="text-[11px] uppercase tracking-[0.18em] text-gris">{categoria}</div>
          {marca && <div className="mt-[2px] text-[12px] font-medium text-dorado-osc">{marca}</div>}
          <h3 className="mb-[10px] mt-[6px] font-serif text-[18px] font-semibold">{nombre}</h3>
          <div className="mb-4 text-[17px] text-tinta">
            ${precio}
            {anticipo && <small className="text-[13px] text-gris"> · {anticipo}</small>}
          </div>
          <span className="inline-block border-b border-dorado pb-[3px] text-xs uppercase tracking-[0.12em] text-dorado-osc transition-colors group-hover:border-tinta group-hover:text-tinta">
            {cta}
            <IndicadorPendiente />
          </span>
        </div>
      </Link>
    </div>
  );
}
