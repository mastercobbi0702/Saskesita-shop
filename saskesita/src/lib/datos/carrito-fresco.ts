import "server-only";
import { crearClientePublico } from "@/lib/supabase/publico";
import { LIMITE_PIEZAS_PEDIDO } from "@/lib/constantes";
import type { VarianteFresca } from "@/lib/carrito/refresco";

/**
 * B2 T7 · A/H1 · Lo que hoy dice la BD de las piezas de un carrito, para
 * ponerlo al día (`aplicarRefresco`). Con la llave anon y SIN `unstable_cache`:
 * la caché del catálogo (60 s) es justo lo que no sirve aquí. Solo datos de
 * catálogo, nada personal (el RLS anon solo ve productos activos).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids de un carrito: arreglo de UUID, como mucho 20 (el carrito no lleva más piezas). */
export function sonIdsDeCarrito(ids: unknown): ids is string[] {
  return (
    Array.isArray(ids) &&
    ids.length <= LIMITE_PIEZAS_PEDIDO &&
    ids.every((id) => typeof id === "string" && UUID.test(id))
  );
}

interface Fila {
  id: string;
  activo: boolean;
  precio_override: number | null;
  productos: {
    estado: string;
    precio_base: number;
    es_preventa: boolean;
    anticipo_pct: number | null;
    anticipo_minimo_monto: number | null;
    fecha_estimada_llegada: string | null;
  } | null;
  inventario: { stock_actual: number; stock_reservado: number } | { stock_actual: number; stock_reservado: number }[] | null;
}

const NO_DISPONIBLE = {
  disponible: false,
  precio: 0,
  stock: 0,
  esPreventa: false,
  anticipoPct: null,
  anticipoMinimoMonto: null,
  fechaEstimada: null,
} as const;

/** Una entrada por id pedido; las que no se encuentran o están inactivas, `disponible:false`. Ids inválidos: lanza. */
export async function leerVariantesFrescas(ids: string[]): Promise<VarianteFresca[]> {
  if (!sonIdsDeCarrito(ids)) throw new Error("leerVariantesFrescas: ids inválidos");
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return [];

  const supabase = crearClientePublico();
  if (!supabase) throw new Error("leerVariantesFrescas: sin Supabase");
  const { data, error } = await supabase
    .from("variantes")
    .select(
      "id,activo,precio_override,productos!inner(estado,precio_base,es_preventa,anticipo_pct,anticipo_minimo_monto,fecha_estimada_llegada),inventario(stock_actual,stock_reservado)",
    )
    .in("id", unicos);
  if (error) throw new Error(`leerVariantesFrescas: ${error.code ?? ""} ${error.message}`);

  const porId = new Map(((data ?? []) as unknown as Fila[]).map((f) => [f.id, f]));
  return unicos.map((varianteId): VarianteFresca => {
    const f = porId.get(varianteId.toLowerCase());
    const p = f?.productos;
    if (!f || !p || !f.activo || p.estado !== "activo") return { varianteId, ...NO_DISPONIBLE };
    const inv = Array.isArray(f.inventario) ? f.inventario[0] : f.inventario;
    return {
      varianteId,
      disponible: true,
      precio: Number(f.precio_override ?? p.precio_base),
      stock: Math.max(0, (inv?.stock_actual ?? 0) - (inv?.stock_reservado ?? 0)),
      esPreventa: p.es_preventa,
      anticipoPct: p.anticipo_pct == null ? null : Number(p.anticipo_pct),
      anticipoMinimoMonto: p.anticipo_minimo_monto == null ? null : Number(p.anticipo_minimo_monto),
      fechaEstimada: p.fecha_estimada_llegada ?? null,
    };
  });
}
