/**
 * El aviso que se anuncia después de la recarga dura del panel (bug de Next #86055), guardado en
 * sessionStorage. Lleva el `performance.timeOrigin` del documento que lo guardó: antes de que llegue el
 * documento recargado, React puede pintar en el viejo el árbol revalidado con otra instancia de
 * AvisoTrasRecarga, y esa no debe consumirlo (se perdía y la dueña no veía «Aprobado SK-…»).
 */

/** Pasado este tiempo, el aviso ya no es de esta acción (la recarga nunca llegó): se descarta. */
export const VIGENCIA_AVISO_MS = 60_000;

type Guardado = { t: string; o: number; g: number };

export function empaquetarAviso(texto: string, origen: number, ahora: number): string {
  const g: Guardado = { t: texto, o: origen, g: ahora };
  return JSON.stringify(g);
}

/** `borrar`: si hay que quitarlo de sessionStorage (ya se mostró o ya no sirve). */
export function leerAviso(
  crudo: string | null,
  origenActual: number,
  ahora: number,
): { texto: string | null; borrar: boolean } {
  if (crudo === null) return { texto: null, borrar: false };
  let dato: unknown;
  try {
    dato = JSON.parse(crudo);
  } catch {
    // Formato de antes: el texto suelto.
    return crudo ? { texto: crudo, borrar: true } : { texto: null, borrar: true };
  }
  if (typeof dato !== "object" || dato === null || Array.isArray(dato)) return { texto: null, borrar: true };
  const { t, o, g } = dato as Partial<Guardado>;
  if (typeof t !== "string" || !t || typeof o !== "number" || typeof g !== "number") {
    return { texto: null, borrar: true };
  }
  if (o === origenActual) return { texto: null, borrar: false };
  if (ahora - g > VIGENCIA_AVISO_MS) return { texto: null, borrar: true };
  return { texto: t, borrar: true };
}
