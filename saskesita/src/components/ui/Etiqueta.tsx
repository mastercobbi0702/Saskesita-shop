import type { ReactNode } from "react";

/**
 * Variantes de etiqueta (badge), replicando las maquetas:
 * - `preventa`: fondo rosa vivo (acento de marca, Camino A), texto blanco —
 *   usada en la esquina de tarjetas y junto al precio en la ficha de producto.
 * - `suave`: fondo rosa-suave, texto dorado-osc con borde — variante discreta
 *   usada en el carrito ("Preventa · anticipo 50%").
 */
type VarianteEtiqueta = "preventa" | "suave";

const ESTILO_BASE = "inline-block font-sans uppercase tracking-[0.16em]";

const ESTILOS_VARIANTE: Record<VarianteEtiqueta, string> = {
  preventa: "bg-rosa-vivo text-white text-[10.5px] px-[11px] py-[5px]",
  suave:
    "bg-rosa-suave text-dorado-osc text-[11px] tracking-[0.1em] px-[9px] py-[3px] border border-[#E6CDD4]",
};

interface PropsEtiqueta {
  /** Variante visual. Por defecto `preventa`. */
  variante?: VarianteEtiqueta;
  /** Texto de la etiqueta. Por defecto "Preventa". */
  children?: ReactNode;
  /** Clases adicionales (p. ej. posicionamiento absoluto en una tarjeta). */
  className?: string;
}

/**
 * Badge reutilizable. Para colocarla en la esquina de una tarjeta,
 * pásale clases de posicionamiento vía `className`
 * (ej. `absolute top-[14px] left-[14px]`).
 */
export default function Etiqueta({
  variante = "preventa",
  children = "Preventa",
  className = "",
}: PropsEtiqueta) {
  return (
    <span
      className={`${ESTILO_BASE} ${ESTILOS_VARIANTE[variante]} ${className}`.trim()}
    >
      {children}
    </span>
  );
}
