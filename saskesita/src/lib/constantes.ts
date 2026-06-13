/**
 * Constantes de negocio compartidas (sin dependencias de servidor ni de tipos
 * de Supabase). Centraliza valores que antes vivían como literales repetidos en
 * la capa de datos para evitar "magic numbers" desincronizados (CQ-06/2.5).
 */

/** Stock que se considera "bajo" en el inventario (≤ este valor). */
export const UMBRAL_STOCK_BAJO = 3;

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
  estafeta: 250,
  fedex: 300,
  correos: 100,
} as const;

/** Segundos de revalidación de la caché del catálogo público (`unstable_cache`). */
export const REVALIDATE_CATALOGO_S = 60;
