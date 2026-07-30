import type { Paqueteria } from "@/types/database";

/**
 * Enlaces de rastreo por paquetería (módulo puro, sin acceso a servidor).
 *
 * OJO con `directo`: solo FedEx documenta un enlace profundo que acepta el
 * número de guía en la URL (`?trknbr=`) y aterriza al cliente en SU envío.
 * Estafeta y Correos de México son aplicaciones de JavaScript que responden
 * 200 a cualquier parámetro, así que inventarles uno daría un enlace que
 * *parece* funcionar y no lleva a ningún lado: para ellas mandamos a la página
 * oficial de rastreo y ofrecemos copiar la guía al portapapeles.
 */
export interface Rastreador {
  /** Nombre comercial para mostrar. */
  nombre: string;
  /** URL de rastreo; recibe la guía por si la paquetería la acepta en la URL. */
  url: (guia: string) => string;
  /** true si la URL lleva la guía y abre directo el envío del cliente. */
  directo: boolean;
}

export const RASTREADORES: Record<Paqueteria, Rastreador> = {
  fedex: {
    nombre: "FedEx",
    url: (guia) =>
      `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(guia)}`,
    directo: true,
  },
  estafeta: {
    nombre: "Estafeta",
    url: () => "https://www.estafeta.com/rastrear-envio",
    directo: false,
  },
  correos: {
    nombre: "Correos de México",
    url: () =>
      "https://www.correosdemexico.gob.mx/SSLServicios/SeguimientoEnvio/Seguimiento.aspx",
    directo: false,
  },
};

/** Devuelve el rastreador de una paquetería, o null si no la conocemos. */
export function rastreadorDe(
  paqueteria: Paqueteria | null | undefined,
): Rastreador | null {
  if (!paqueteria) return null;
  return RASTREADORES[paqueteria] ?? null;
}

/**
 * Nombre comercial de una paquetería (Estafeta / FedEx / Correos de México),
 * fuente única para las etiquetas que antes se duplicaban en la confirmación,
 * el detalle de pedido y el ticket. Si la clave no se conoce, la devuelve tal cual.
 */
export function nombrePaqueteria(
  paqueteria: Paqueteria | string | null | undefined,
): string {
  if (!paqueteria) return "";
  return RASTREADORES[paqueteria as Paqueteria]?.nombre ?? String(paqueteria);
}
