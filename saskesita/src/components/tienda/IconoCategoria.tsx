import type { ReactNode } from "react";

/**
 * Íconos line-art por categoría (estilo kawaii). Reemplazan a los emoji en las
 * secciones de categoría. El color se hereda con `currentColor`.
 */
const ICONOS: Record<string, ReactNode> = {
  figuras: (
    <>
      <circle cx="12" cy="5.5" r="2.5" />
      <path d="M12 8v6" />
      <path d="M7.5 11.5 12 10l4.5 1.5" />
      <path d="M12 14l-2.5 4.5M12 14l2.5 4.5" />
      <path d="M5.5 19.5h13" />
    </>
  ),
  "blind-box": (
    <>
      <rect x="4.5" y="9" width="15" height="10.5" rx="1.5" />
      <path d="M3.5 9 6 5.5h12L20.5 9" />
      <text
        x="12"
        y="16.4"
        fontSize="7"
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
        fontWeight="700"
      >
        ?
      </text>
    </>
  ),
  peluches: (
    <>
      <circle cx="7.5" cy="8" r="2" />
      <circle cx="16.5" cy="8" r="2" />
      <circle cx="12" cy="13.5" r="5.5" />
      <circle cx="10" cy="12.5" r=".7" fill="currentColor" stroke="none" />
      <circle cx="14" cy="12.5" r=".7" fill="currentColor" stroke="none" />
      <path d="M10.5 15.4c.9.6 2.1.6 3 0" />
    </>
  ),
  ternurines: (
    <>
      <path d="M6.5 14.5c0-3.6 2.5-6 5.5-6s5.5 2.4 5.5 6a5.5 5.5 0 0 1-11 0z" />
      <path d="M8.7 9 7.6 5.5M15.3 9l1.1-3.5" />
      <circle cx="10" cy="13" r=".7" fill="currentColor" stroke="none" />
      <circle cx="14" cy="13" r=".7" fill="currentColor" stroke="none" />
      <path d="M11 15c.6.4 1.4.4 2 0" />
    </>
  ),
  mangas: (
    <>
      <path d="M12 7c-2.2-1.2-4.8-1.2-7.5 0v11c2.7-1.2 5.3-1.2 7.5 0 2.2-1.2 4.8-1.2 7.5 0V7c-2.7-1.2-5.3-1.2-7.5 0z" />
      <path d="M12 7v11" />
    </>
  ),
  accesorios: (
    <>
      <path d="M12 12c-2.4-2.5-6.5-2.5-6.5.4S9 14.8 12 12z" />
      <path d="M12 12c2.4-2.5 6.5-2.5 6.5.4S15 14.8 12 12z" />
      <circle cx="12" cy="12" r="1.2" />
      <path d="M12 13.2 10.6 18.5M12 13.2 13.4 18.5" />
    </>
  ),
  snacks: (
    <>
      <path d="M4 20 9 15" />
      <circle cx="10" cy="14" r="2" />
      <circle cx="13" cy="11" r="2" />
      <circle cx="16" cy="8" r="2" />
    </>
  ),
  ropa: (
    <path d="M8.5 4.5 5 6.5l1.9 2.8L9 8.2V19.5h6V8.2l2.1 1.1L19 6.5l-3.5-2-1.4 1.4a3 3 0 0 1-4.2 0z" />
  ),
};

const POR_DEFECTO: ReactNode = (
  <path d="M12 20s-6-4.3-8.2-8C2.3 9.4 3.8 6 7 6c2 0 3.2 1.4 5 3 1.8-1.6 3-3 5-3 3.2 0 4.7 3.4 3.2 6-2.2 3.7-8.2 8-8.2 8z" />
);

export default function IconoCategoria({
  slug,
  className = "h-10 w-10",
}: {
  slug?: string | null;
  className?: string;
}) {
  const contenido = (slug && ICONOS[slug]) || POR_DEFECTO;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {contenido}
    </svg>
  );
}
