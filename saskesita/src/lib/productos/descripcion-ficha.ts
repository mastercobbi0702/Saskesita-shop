// Archivo propio (no en `seo.ts`): `seo.ts` lo cargan casi todas las rutas y el trinquete de rendimiento deja poco margen.
/** Descripción de respaldo de una ficha sin texto propio: nombra el país de origen solo si el producto lo tiene. */
export function descripcionDeRespaldo(nombre: string, paisOrigen: string | null): string {
  const pais = paisOrigen?.trim();
  return `${nombre} · Coleccionable original${pais ? ` importado de ${pais}` : ""} en Saskesita.`;
}
