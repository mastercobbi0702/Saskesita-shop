import type { ReactNode } from "react";

/**
 * Sellos de los métodos de pago disponibles, como pequeños SVG inline
 * monocromos. Heredan el color del texto (`currentColor`), así combinan igual
 * sobre fondo claro (checkout) que oscuro (footer), sin depender de assets
 * externos ni de las marcas oficiales a color. Componente presentacional puro.
 *
 * `mpActivo` decide QUÉ sellos se muestran, para no prometer métodos que no se
 * ofrecen: con Mercado Pago activo se muestran Visa/Mastercard/OXXO/Mercado
 * Pago; sin él, solo Transferencia y Contra entrega (lo que realmente acepta la
 * tienda). Quien lo renderiza pasa el flag (`mercadoPagoActivo()` en servidor).
 */

/** Pill base de cada sello: marco redondeado + contenido centrado. */
function Sello({
  ancho,
  nombre,
  children,
}: {
  ancho: number;
  nombre: string;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox={`0 0 ${ancho} 20`}
      role="img"
      aria-label={nombre}
      className="h-4 w-auto"
    >
      <rect
        x="0.5"
        y="0.5"
        width={ancho - 1}
        height="19"
        rx="4"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.4"
      />
      {children}
    </svg>
  );
}

/** Wordmark simple centrado dentro del pill. `largo` fija el ancho exacto del
 *  texto (via `textLength`) para que no dependa de la fuente del sistema. */
function TextoSello({
  ancho,
  texto,
  largo,
  tamano = 7.5,
  cursiva = false,
}: {
  ancho: number;
  texto: string;
  largo: number;
  tamano?: number;
  cursiva?: boolean;
}) {
  return (
    <text
      x={ancho / 2}
      y="13"
      textAnchor="middle"
      textLength={largo}
      lengthAdjust="spacingAndGlyphs"
      fontSize={tamano}
      fontWeight="700"
      fontStyle={cursiva ? "italic" : undefined}
      fontFamily="ui-sans-serif, system-ui, sans-serif"
      fill="currentColor"
      fillOpacity="0.75"
    >
      {texto}
    </text>
  );
}

/**
 * Fila discreta de sellos de pago. El contenedor no lleva etiqueta propia:
 * cada sello ya se anuncia por su `aria-label`.
 */
export default function SellosPago({
  mpActivo,
  className,
}: {
  mpActivo: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex flex-wrap items-center gap-[6px] ${className ?? ""}`.trim()}
    >
      {mpActivo ? (
        <>
          <Sello ancho={38} nombre="Visa">
            <TextoSello ancho={38} texto="VISA" largo={22} cursiva />
          </Sello>
          <Sello ancho={38} nombre="Mastercard">
            {/* Emblema de círculos entrelazados, versión monocroma. */}
            <circle
              cx="15.5"
              cy="10"
              r="5.5"
              fill="currentColor"
              fillOpacity="0.5"
            />
            <circle
              cx="22.5"
              cy="10"
              r="5.5"
              fill="currentColor"
              fillOpacity="0.3"
            />
          </Sello>
          <Sello ancho={40} nombre="OXXO">
            <TextoSello ancho={40} texto="OXXO" largo={24} />
          </Sello>
          <Sello ancho={72} nombre="Mercado Pago">
            <TextoSello ancho={72} texto="MERCADO PAGO" largo={58} tamano={7} />
          </Sello>
        </>
      ) : (
        <>
          <Sello ancho={80} nombre="Transferencia bancaria">
            <TextoSello ancho={80} texto="TRANSFERENCIA" largo={64} tamano={7} />
          </Sello>
          <Sello ancho={84} nombre="Pago contra entrega">
            <TextoSello
              ancho={84}
              texto="CONTRA ENTREGA"
              largo={68}
              tamano={7}
            />
          </Sello>
        </>
      )}
    </span>
  );
}
