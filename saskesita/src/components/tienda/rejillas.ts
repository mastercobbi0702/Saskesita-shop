/**
 * `sizes` de las tarjetas según la rejilla donde viven (Sección 6 · E4).
 * Calculados con la rejilla de hoy: contenedor de 1180 px con `px-7` (28 px por
 * lado) y separación de 26 px. En el celular: (100vw − 56 − 26) / 2 =
 * 50vw − 41px (154 px a 390). Si la rejilla cambia (Sección 1), se recalculan.
 * Cada preset lleva un « NNvw» suelto para que Next recorte el srcset.
 */

/** Portada, favoritos y relacionados: 2 columnas; 4 desde md. */
export const SIZES_REJILLA_4 =
  "(min-width: 1180px) 262px, (min-width: 768px) 25vw, calc(50vw - 41px)";

/** Catálogo: filtro de 230 px a la izquierda; 2 columnas; 3 desde lg. */
export const SIZES_REJILLA_CATALOGO =
  "(min-width: 1180px) 268px, (min-width: 1024px) 33vw, (min-width: 768px) 50vw, calc(50vw - 41px)";
