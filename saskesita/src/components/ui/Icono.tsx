import type { ReactNode } from "react";

/**
 * Iconos de interfaz en SVG en línea (Sección 3 §6): reemplazan a los emojis
 * 🚚 💬 🎟️ 🔍 🛒 👤… Heredan el color con `currentColor` y miden 1.1em por
 * omisión. Siempre decorativos: el texto o el aria-label del control dice qué es.
 */
export type NombreIcono =
  | "camion"
  | "mensaje"
  | "cupon"
  | "lupa"
  | "bolsa"
  | "persona"
  | "tarjeta"
  | "enlace"
  | "ticket"
  | "candado"
  | "clip"
  | "caja"
  | "reloj"
  | "estrella"
  | "regalo"
  | "ampliar"
  | "copiar"
  | "palomita";

const TRAZOS: Record<NombreIcono, ReactNode> = {
  camion: (
    <>
      <path d="M3 6.5h11v9H3z" />
      <path d="M14 9.5h3.5l3 3v3H14z" />
      <circle cx="7" cy="17.5" r="1.6" />
      <circle cx="17" cy="17.5" r="1.6" />
    </>
  ),
  mensaje: <path d="M4 5.5h16v10H9l-4 3.5v-3.5H4z" />,
  cupon: (
    <>
      <path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z" />
      <path d="M14 7.5v9" strokeDasharray="1.5 2" />
    </>
  ),
  lupa: (
    <>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="m15 15 4.5 4.5" />
    </>
  ),
  bolsa: (
    <>
      <path d="M5.5 8h13l-1 11.5h-11z" />
      <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
    </>
  ),
  persona: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 19.5c1.2-3.6 3.8-5.5 7-5.5s5.8 1.9 7 5.5" />
    </>
  ),
  tarjeta: (
    <>
      <rect x="3.5" y="6" width="17" height="12" rx="2" />
      <path d="M3.5 10h17" />
    </>
  ),
  enlace: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  ticket: (
    <>
      <path d="M6 3.5h12v17l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5z" />
      <path d="M9 8.5h6M9 12h6" />
    </>
  ),
  candado: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  clip: <path d="M8.5 12.5 14 7a2.5 2.5 0 0 1 3.5 3.5l-7 7a4 4 0 0 1-5.7-5.7l6.5-6.5" />,
  caja: (
    <>
      <path d="M4 8l8-4 8 4v8.5l-8 4-8-4z" />
      <path d="M4 8l8 4 8-4M12 12v8.5" />
    </>
  ),
  reloj: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  estrella: <path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z" />,
  regalo: (
    <>
      <rect x="4" y="9" width="16" height="4" rx="1" />
      <path d="M5.5 13v7h13v-7M12 9v11" />
      <path d="M12 9c-1.5-3-5-3-5-1s3 1 5 1c2 0 5 1 5-1s-3.5-2-5 1" />
    </>
  ),
  ampliar: (
    <>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="m15 15 4.5 4.5M10.5 8v5M8 10.5h5" />
    </>
  ),
  copiar: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </>
  ),
  palomita: <path d="m5 12.5 4.5 4.5L19 7.5" />,
};

export default function Icono({
  nombre,
  className = "h-[1.1em] w-[1.1em]",
}: {
  nombre: NombreIcono;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      className={`inline-block shrink-0 ${className}`}
    >
      {TRAZOS[nombre]}
    </svg>
  );
}
