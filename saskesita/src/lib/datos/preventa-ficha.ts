import { unstable_cache } from "next/cache";
import { crearClientePublico } from "@/lib/supabase/publico";
import { log } from "@/lib/log";
import { REVALIDATE_CATALOGO_S } from "@/lib/constantes";

/**
 * Fase 5 · cierre, cupo y límite de la ficha (spec preventas §1). Módulo aparte de
 * `catalogo.ts` a propósito: el Header y el Footer importan `catalogo.ts`, y un
 * `unstable_cache(...)` de nivel de módulo no se elimina por tree-shaking: viviendo allí
 * engordaría el servidor de TODAS las rutas (trinquete de rendimiento, /legal/terminos).
 * No se tocan `RowProducto`, `ProductoDetalle` ni los select de la ficha: si el merge
 * llegara antes del SQL, un select con una columna inexistente mandaría todas las
 * fichas a `error.tsx`. Si estas lecturas fallan, la ficha sigue (`crear_pedido` decide).
 */
export interface CamposPreventa {
  cierreEn: string | null;
  cupo: number | null;
  limitePorPersona: number | null;
}

const SIN_CAMPOS: CamposPreventa = { cierreEn: null, cupo: null, limitePorPersona: null };

async function obtenerCamposPreventaImpl(productoId: string): Promise<CamposPreventa> {
  const supabase = crearClientePublico();
  if (!supabase) return SIN_CAMPOS;
  const { data, error } = await supabase
    .from("productos")
    .select("preventa_cierre_en,preventa_cupo,preventa_limite_por_persona")
    .eq("id", productoId)
    .maybeSingle();
  if (error) {
    // shortcut: si la base aún no tiene las columnas de la fase 5 (42703; SQL pendiente en producción), la ficha
    // sale sin cierre ni cupo en vez de caerse; crear_pedido decide igual. Se quita cuando la fase 5 esté aplicada.
    log("error", "catalogo.preventa_campos", { codigo: error.code });
    return SIN_CAMPOS;
  }
  return {
    cierreEn: data?.preventa_cierre_en ?? null,
    cupo: data?.preventa_cupo ?? null,
    limitePorPersona: data?.preventa_limite_por_persona ?? null,
  };
}

/** Cierre, cupo y límite de una preventa (60 s, etiqueta `productos`). */
export const obtenerCamposPreventa = unstable_cache(obtenerCamposPreventaImpl, ["preventa-campos"], {
  tags: ["catalogo", "productos"],
  revalidate: REVALIDATE_CATALOGO_S,
});

export interface ResumenPreventa {
  productoId: string;
  apartadas: number;
  cupo: number | null;
  lugaresRestantes: number | null;
}

async function obtenerResumenPreventasImpl(ids: string[]): Promise<ResumenPreventa[]> {
  const supabase = crearClientePublico();
  if (!supabase || ids.length === 0) return [];
  const { data, error } = await supabase.rpc("preventa_resumen", { p_producto_ids: ids });
  // Informativo: si falla, la ficha no muestra lugares y crear_pedido sigue decidiendo.
  if (error || !data) {
    if (error) log("error", "catalogo.preventa_resumen", { codigo: error.code });
    return [];
  }
  return (data as { producto_id: string; piezas_apartadas: number; cupo: number | null; lugares_restantes: number | null }[]).map(
    (r) => ({ productoId: r.producto_id, apartadas: r.piezas_apartadas, cupo: r.cupo, lugaresRestantes: r.lugares_restantes }),
  );
}

/** Lugares de las preventas (60 s, etiqueta `productos`): «quedan N» es informativo. */
export const obtenerResumenPreventas = unstable_cache(obtenerResumenPreventasImpl, ["preventa-resumen"], {
  tags: ["catalogo", "productos"],
  revalidate: REVALIDATE_CATALOGO_S,
});
