import type { EstadoProducto } from "@/types/database";

/**
 * Publicar un producto (spec panel-hoy §6): sin foto ni país de origen se puede
 * guardar como borrador, pero no pasar a «Activo». Así «Foto en camino» de la
 * tienda queda solo de respaldo y la ficha siempre dice el país (LFPC 33; T&C
 * 3.5). La usan la Server Action (la regla) y el formulario (el aviso).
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
 * Error al guardar un producto activo. Al crearlo activo o pasarlo a activo
 * faltan foto y país. Uno que ya estaba activo se deja editar sin foto
 * (supuesto 7: sale en «Hoy» hasta que se complete), pero no sin país (A/H13,
 * T&C 3.5: «Cada ficha indica el país de origen del producto»). El texto es el
 * de PAIS_ORIGEN_REQUERIDO, el código de la BD (trg_productos_pais_activo, 0046).
 */
export function errorAlPublicar(
  d: { estado: EstadoProducto; imagenes: string[]; paisOrigen: string | null },
  estadoAnterior: EstadoProducto | null,
): string | null {
  if (d.estado !== "activo") return null;
  if (estadoAnterior === "activo") {
    return d.paisOrigen?.trim() ? null : "Para publicar el producto, escribe su país de origen.";
  }
  const falta = faltaParaPublicar(d);
  return falta.length > 0
    ? `Para publicarlo falta ${textoFaltantes(falta)}. Guárdalo como borrador y complétalo.`
    : null;
}
