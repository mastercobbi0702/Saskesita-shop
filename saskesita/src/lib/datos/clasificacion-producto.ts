/**
 * Fabricante, serie y especificaciones de un producto (M1, Sección 6 §2.9):
 * validación PURA que usan el editor (cliente) y sus Server Actions. Los
 * límites son los CHECK de M1, para que la base nunca rechace lo que el
 * formulario aceptó. El país de origen lo valida y escribe el editor de la
 * fase 3 (`paisOrigen` de ProductoInput), una sola vez.
 */

export interface ClasificacionInput {
  fabricanteId: string | null;
  franquiciaId: string | null;
  escala: string | null;
  alturaCm: number | null;
  material: string | null;
}

export interface ColumnasClasificacion {
  fabricante_id: string | null;
  franquicia_id: string | null;
  escala: string | null;
  altura_cm: number | null;
  material: string | null;
}

export function prepararClasificacion(
  d: ClasificacionInput,
): { ok: true; valor: ColumnasClasificacion } | { ok: false; error: string } {
  const escala = (d.escala ?? "").trim();
  if (escala.length > 20) {
    return { ok: false, error: "La escala admite hasta 20 caracteres (ej. 1/7)." };
  }
  const material = (d.material ?? "").trim();
  if (material.length > 80) {
    return { ok: false, error: "El material admite hasta 80 caracteres." };
  }
  let altura: number | null = null;
  if (d.alturaCm != null) {
    // numeric(5,1): se redondea ANTES de validar el rango.
    altura = Math.round(d.alturaCm * 10) / 10;
    if (!Number.isFinite(altura) || altura <= 0 || altura >= 1000) {
      return { ok: false, error: "La altura debe ser mayor que 0 y menor que 1000 cm." };
    }
  }
  return {
    ok: true,
    valor: {
      fabricante_id: d.fabricanteId || null,
      franquicia_id: d.franquiciaId || null,
      escala: escala || null,
      altura_cm: altura,
      material: material || null,
    },
  };
}
