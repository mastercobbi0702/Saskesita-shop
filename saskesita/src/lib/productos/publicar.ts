import type { EstadoProducto } from "@/types/database";

/**
 * Publicar un producto (spec panel-hoy §6): sin foto ni país de origen se puede
 * guardar como borrador, pero no pasar a «Activo». Así «Foto en camino» de la
 * tienda queda solo de respaldo y la ficha siempre dice el país (LFPC 33). La
 * usan la Server Action (la regla) y el formulario (el aviso).
 */

export function faltaParaPublicar(d: { imagenes: string[]; paisOrigen: string | null }): string[] {
  const falta: string[] = [];
  if (d.imagenes.length === 0) falta.push("una foto");
  if (!d.paisOrigen?.trim()) falta.push("el país de origen");
  return falta;
}

/** ["una foto", "el país de origen"] → «una foto y el país de origen». */
export function textoFaltantes(falta: string[]): string {
  return falta.length > 1 ? `${falta.slice(0, -1).join(", ")} y ${falta[falta.length - 1]}` : (falta[0] ?? "");
}

/**
 * Error al guardar: solo cuando el producto se crea activo o pasa a activo. Uno
 * que ya estaba activo se deja editar (supuesto 7): sale en «Hoy» hasta que se complete.
 */
export function errorAlPublicar(
  d: { estado: EstadoProducto; imagenes: string[]; paisOrigen: string | null },
  estadoAnterior: EstadoProducto | null,
): string | null {
  if (d.estado !== "activo" || estadoAnterior === "activo") return null;
  const falta = faltaParaPublicar(d);
  return falta.length > 0
    ? `Para publicarlo falta ${textoFaltantes(falta)}. Guárdalo como borrador y complétalo.`
    : null;
}
