import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";

/**
 * Variantes visuales del botón, replicando las maquetas:
 * - `solido`: fondo tinta, texto crema (CTA principal, ej. "Ver catálogo").
 * - `contorno`: borde dorado, texto dorado-osc, fondo transparente (CTA secundario).
 */
type VarianteBoton = "solido" | "contorno";

const ESTILO_BASE =
  "inline-block cursor-pointer rounded-[2px] text-center font-sans text-[13.5px] uppercase tracking-[0.12em] transition-all duration-200";

const ESTILOS_VARIANTE: Record<VarianteBoton, string> = {
  solido:
    "border border-tinta bg-tinta text-crema hover:bg-black",
  contorno:
    "border border-dorado bg-transparent text-dorado-osc hover:bg-dorado hover:text-white",
};

interface PropsBase {
  /** Variante visual del botón. Por defecto `solido`. */
  variante?: VarianteBoton;
  /** Contenido del botón (texto en mayúsculas, como en las maquetas). */
  children: ReactNode;
  /** Clases adicionales para ajustes puntuales de layout. */
  className?: string;
}

type PropsEnlace = PropsBase &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "children"> & {
    /** Si se pasa `href`, el botón se renderiza como enlace de navegación. */
    href: string;
  };

type PropsBoton = PropsBase &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> & {
    href?: undefined;
  };

type PropsBotonComponente = PropsEnlace | PropsBoton;

/** Padding por defecto de las maquetas; se puede sobreescribir vía `className`. */
const PADDING_DEFECTO = "px-[34px] py-[14px]";

/**
 * Botón de Saskesita. Renderiza un `<Link>` cuando recibe `href`
 * (navegación con prefetch de Next.js) o un `<button>` en caso contrario.
 */
export default function Boton(props: PropsBotonComponente) {
  const { variante = "solido", children, className = "", ...resto } = props;
  const clases = `${ESTILO_BASE} ${ESTILOS_VARIANTE[variante]} ${PADDING_DEFECTO} ${className}`.trim();

  if ("href" in props && props.href !== undefined) {
    const { href, ...restoEnlace } = resto as PropsEnlace;
    return (
      <Link href={href} className={clases} {...restoEnlace}>
        {children}
      </Link>
    );
  }

  return (
    <button className={clases} {...(resto as PropsBoton)}>
      {children}
    </button>
  );
}
