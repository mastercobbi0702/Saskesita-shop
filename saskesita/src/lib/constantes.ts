/**
 * Constantes de negocio compartidas (sin dependencias de servidor ni de tipos
 * de Supabase). Centraliza valores que antes vivían como literales repetidos en
 * la capa de datos para evitar "magic numbers" desincronizados (CQ-06/2.5).
 */

/** Stock que se considera "bajo" en el inventario (≤ este valor). */
export const UMBRAL_STOCK_BAJO = 3;

/**
 * Tope de piezas por artículo en PREVENTA: como no hay stock físico que limite,
 * se acota a un máximo razonable por pedido. Lo comparten la ficha de producto
 * y el carrito para que no se desincronicen.
 */
export const TOPE_CANTIDAD_PREVENTA = 99;

/**
 * Tope de piezas por pedido (T&C 3.7). Es el mismo número que `crear_pedido`
 * (LIMITE_PIEZAS_EXCEDIDO, desde la 0040): el carrito no deja pasar de aquí
 * (B2 T7) y la prueba `carrito-tope-piezas` vigila que sigan iguales.
 */
export const LIMITE_PIEZAS_PEDIDO = 20;

/**
 * Monto a partir del cual el envío es gratis cuando la configuración pública
 * no trae un umbral propio. Es solo un valor por defecto: la fuente de verdad
 * sigue siendo la tabla `configuracion` (ver `obtenerConfigCheckout`).
 */
export const UMBRAL_ENVIO_GRATIS_DEFECTO = 5000;

/**
 * Tarifas de envío por paquetería usadas como respaldo cuando la configuración
 * pública no las trae (build sin secretos o config incompleta). La fuente de
 * verdad es la tabla `configuracion`.
 */
export const TARIFAS_ENVIO_DEFECTO = {
  estafeta: 200,
  fedex: 250,
  correos: 100,
} as const;

/** Segundos de revalidación de la caché del catálogo público (`unstable_cache`). */
export const REVALIDATE_CATALOGO_S = 60;

/**
 * Caché de lo que casi no cambia y ya se invalida por etiqueta al editarlo en
 * el panel: configuración, categorías y textos legales (Sección 6 · E1). El
 * aviso automático externo pide páginas cada pocos minutos; con 60 s cada
 * visita reescribía esas entradas. Tras un cambio hecho por SQL en
 * `configuracion`, guarda de nuevo la Configuración en el panel.
 */
export const REVALIDATE_ESTABLE_S = 3600;

/**
 * Puntos de entrega personal en Acapulco para el pago CONTRA ENTREGA.
 * Nombres EXACTOS a los publicados en los T&C (sección "E) Entregas
 * personales", `/legal/terminos`): si cambian ahí, deben cambiar aquí.
 */
export const PUNTOS_ENTREGA_ACAPULCO = [
  "Walmart Las Palmas Diamante (Colosio)",
  "Zócalo de Acapulco",
  "Galerías Acapulco",
  "Galerías Diana",
] as const;

/** Uno de los 4 puntos oficiales de entrega personal en Acapulco. */
export type PuntoEntregaAcapulco = (typeof PUNTOS_ENTREGA_ACAPULCO)[number];

/**
 * ¿Es `punto` uno de los 4 puntos oficiales de entrega en Acapulco?
 * Compara el texto exacto tras recortar espacios: el `<select>` del checkout
 * envía el valor tal cual, pero el servidor no confía en la UI.
 */
export function esPuntoEntregaValido(
  punto: unknown,
): punto is PuntoEntregaAcapulco {
  return (
    typeof punto === "string" &&
    (PUNTOS_ENTREGA_ACAPULCO as readonly string[]).includes(punto.trim())
  );
}
