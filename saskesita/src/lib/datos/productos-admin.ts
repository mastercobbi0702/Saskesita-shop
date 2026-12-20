import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyEnTienda } from "@/lib/checkout/entrega";
import { createClient } from "@/lib/supabase/server";
import type { ClasificacionInput } from "@/lib/datos/clasificacion-producto";
import type {
  AnticipoPct,
  AtributoFicha,
  CategoriaRow,
  EstadoProducto,
} from "@/types/database";

/** Lee de forma tolerante el jsonb `atributos` (arreglo de {etiqueta, valor}). */
function leerAtributos(v: unknown): AtributoFicha[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (a): a is { etiqueta?: unknown; valor?: unknown } =>
        typeof a === "object" && a !== null,
    )
    .map((a) => ({
      etiqueta: typeof a.etiqueta === "string" ? a.etiqueta : "",
      valor: typeof a.valor === "string" ? a.valor : "",
    }))
    .filter((a) => a.etiqueta !== "" || a.valor !== "");
}

/**
 * Lecturas para el alta/edición de productos del panel (lado servidor).
 *
 * El admin autenticado lee todo vía las políticas RLS `*_admin_all`, así que
 * basta con el cliente normal de servidor (anon key + sesión). Solo lecturas;
 * las escrituras viven en `acciones-productos.ts`.
 */

// ---------------------------------------------------------------------------
// Categorías (para el selector del formulario)
// ---------------------------------------------------------------------------

/** Categoría reducida para poblar el selector del formulario. */
export interface CategoriaOpcion {
  id: string;
  nombre: string;
}

/** Lista de categorías ordenadas (por `orden`, luego nombre) para el selector. */
export async function listarCategorias(): Promise<CategoriaOpcion[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("categorias")
    .select("id, nombre, orden")
    .order("orden", { ascending: true })
    .order("nombre", { ascending: true });

  if (error || !data) return [];

  return (data as Pick<CategoriaRow, "id" | "nombre" | "orden">[]).map((c) => ({
    id: c.id,
    nombre: c.nombre,
  }));
}

// ---------------------------------------------------------------------------
// Producto + variantes + stock (para precargar el formulario de edición)
// ---------------------------------------------------------------------------

/** Variante con su stock, lista para precargar una fila del formulario. */
export interface VarianteParaEditar {
  id: string;
  talla: string | null;
  color: string | null;
  sku: string | null;
  precioOverride: number | null;
  stock: number;
  /** RL-13: «caja con esquina golpeada»; consta en la ficha, el carrito y el ticket. */
  detallesEmpaque: string | null;
}

/** Producto completo (datos + variantes + stock) para el formulario de edición. */
export interface ProductoParaEditar {
  id: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  marca: string | null;
  atributos: AtributoFicha[];
  categoriaId: string | null;
  precioBase: number;
  estado: EstadoProducto;
  esPreventa: boolean;
  anticipoPct: AnticipoPct | null;
  /** Anticipo mínimo por pieza (alternativa al porcentaje, 0036). */
  anticipoMinimoMonto: number | null;
  fechaEstimadaLlegada: string | null;
  paisOrigen: string | null;
  /** Fase 5 (spec preventas §1): cierre, cupo y límite por persona. */
  preventaCierreEn: string | null;
  preventaCupo: number | null;
  preventaLimitePorPersona: number | null;
  /** URLs públicas de las imágenes del producto (bucket `productos`). */
  imagenes: string[];
  variantes: VarianteParaEditar[];
  /** Fabricante, serie y especificaciones (M1). */
  clasificacion: ClasificacionInput;
  /**
   * B5 T3 (B/PV-02): piezas de preventa por llegar. Con alguna, el editor
   * bloquea la fecha: se mueve con «Cambiar fecha y avisar».
   */
  preventasPorLlegar: number;
  /** B5-bis T15 (3): la preventa se canceló (`preventa_cancelada_en`). */
  preventaCancelada: boolean;
}

interface ProductoEdicionRow {
  id: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  marca: string | null;
  atributos: unknown;
  categoria_id: string | null;
  precio_base: number;
  estado: EstadoProducto;
  es_preventa: boolean;
  anticipo_pct: AnticipoPct | null;
  anticipo_minimo_monto: number | string | null;
  fecha_estimada_llegada: string | null;
  pais_origen: string | null;
  preventa_cierre_en: string | null;
  preventa_cupo: number | null;
  preventa_limite_por_persona: number | null;
  preventa_cancelada_en: string | null;
  imagenes: string[] | null;
  fabricante_id: string | null;
  franquicia_id: string | null;
  escala: string | null;
  altura_cm: number | null;
  material: string | null;
  variantes:
    | {
        id: string;
        talla: string | null;
        color: string | null;
        sku: string | null;
        precio_override: number | null;
        detalles_empaque: string | null;
        creado_en: string;
        activo: boolean;
        inventario: { stock_actual: number } | null;
      }[]
    | null;
}

/**
 * Carga un producto con sus variantes y el stock de cada una. Devuelve `null`
 * si no existe. Las variantes salen en orden de creación (estable con el alta).
 * B7 T5: solo las activas. Una retirada (la dueña la quitó y ya había vendido:
 * C-011 la desactiva en vez de borrarla) ya no se vende; antes volvía al editor
 * como cualquier otra y parecía que «Quitar variante» no había funcionado.
 */
export async function obtenerProductoParaEditar(
  id: string,
): Promise<ProductoParaEditar | null> {
  const supabase = await createClient();

  const [{ data, error }, porLlegar] = await Promise.all([
    supabase
      .from("productos")
      .select(
        "id, nombre, slug, descripcion, marca, atributos, categoria_id, precio_base, estado, es_preventa, anticipo_pct, " +
          "anticipo_minimo_monto, fecha_estimada_llegada, pais_origen, " +
          "preventa_cierre_en, preventa_cupo, preventa_limite_por_persona, preventa_cancelada_en, imagenes, " +
          "fabricante_id, franquicia_id, escala, altura_cm, material, " +
          "variantes(id, talla, color, sku, precio_override, detalles_empaque, creado_en, activo, inventario(stock_actual))",
      )
      .eq("id", id)
      .maybeSingle(),
    contarPreventasPorLlegar(supabase, id),
  ]);

  if (error || !data) return null;

  const fila = data as unknown as ProductoEdicionRow;

  const variantes: VarianteParaEditar[] = (fila.variantes ?? [])
    .filter((v) => v.activo)
    .sort((a, b) => a.creado_en.localeCompare(b.creado_en))
    .map((v) => ({
      id: v.id,
      talla: v.talla,
      color: v.color,
      sku: v.sku,
      precioOverride: v.precio_override,
      stock: v.inventario?.stock_actual ?? 0,
      detallesEmpaque: v.detalles_empaque,
    }));

  return {
    id: fila.id,
    nombre: fila.nombre,
    slug: fila.slug,
    descripcion: fila.descripcion,
    marca: fila.marca,
    atributos: leerAtributos(fila.atributos),
    categoriaId: fila.categoria_id,
    precioBase: fila.precio_base,
    estado: fila.estado,
    esPreventa: fila.es_preventa,
    anticipoPct: fila.anticipo_pct,
    anticipoMinimoMonto: fila.anticipo_minimo_monto === null ? null : Number(fila.anticipo_minimo_monto),
    fechaEstimadaLlegada: fila.fecha_estimada_llegada,
    paisOrigen: fila.pais_origen,
    preventaCierreEn: fila.preventa_cierre_en,
    preventaCupo: fila.preventa_cupo,
    preventaLimitePorPersona: fila.preventa_limite_por_persona,
    imagenes: fila.imagenes ?? [],
    variantes,
    clasificacion: {
      fabricanteId: fila.fabricante_id,
      franquiciaId: fila.franquicia_id,
      escala: fila.escala,
      alturaCm: fila.altura_cm,
      material: fila.material,
    },
    // Si la lectura falla, el campo queda libre: la acción lo vuelve a revisar al guardar.
    preventasPorLlegar: fila.es_preventa ? (porLlegar ?? 0) : 0,
    preventaCancelada: fila.preventa_cancelada_en !== null,
  };
}

/**
 * §8.6: renglones de preventa de este producto sin llegar ni cancelar, en
 * pedidos que no están cancelados ni entregados. Con alguno, el producto no
 * puede pasar a contado. `null` si la lectura falla.
 */
export async function contarPreventasAbiertas(sb: SupabaseClient, productoId: string): Promise<number | null> {
  const { count, error } = await sb
    .from("pedido_items")
    .select("id, variantes!inner(producto_id), pedidos!inner(estado)", { count: "exact", head: true })
    .eq("variantes.producto_id", productoId)
    .eq("es_preventa", true)
    .is("cancelado_en", null)
    .is("llegada_registrada_en", null)
    .not("pedidos.estado", "in", "(cancelado,entregado)");
  return error ? null : (count ?? 0);
}

/**
 * B5 T3 (B/PV-02; T&C 6.1): piezas de preventa de este producto que siguen por
 * llegar (renglón sin llegada ni cancelar) en pedidos `pendiente_pago`,
 * `por_validar` o `preventa_anticipo`: la misma lista que el candado de la BD
 * (`trg_productos_fecha_con_pedidos`, 0049) y que los correos de
 * `cambiar_fecha_estimada`. Con alguna, la fecha solo se mueve con «Cambiar
 * fecha y avisar». No confundir con `contarPreventasAbiertas`, que también
 * cuenta lo pagado o enviado. Suma piezas, no renglones. `null` si la lectura falla.
 */
export async function contarPreventasPorLlegar(sb: SupabaseClient, productoId: string): Promise<number | null> {
  const { data, error } = await sb
    .from("pedido_items")
    .select("cantidad, variantes!inner(producto_id), pedidos!inner(estado)")
    .eq("variantes.producto_id", productoId)
    .eq("es_preventa", true)
    .is("cancelado_en", null)
    .is("llegada_registrada_en", null)
    .in("pedidos.estado", ["pendiente_pago", "por_validar", "preventa_anticipo"]);
  if (error || !data) return null;
  return (data as { cantidad: number }[]).reduce((suma, r) => suma + Number(r.cantidad), 0);
}

/** §8.6 (A.5 RL-14): preventas activas sin fecha o con la fecha ya vencida. */
export async function preventasConFechaVencida(): Promise<{ id: string; nombre: string; fecha: string | null }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("productos")
    .select("id, nombre, fecha_estimada_llegada")
    .eq("es_preventa", true)
    .eq("estado", "activo")
    .or(`fecha_estimada_llegada.is.null,fecha_estimada_llegada.lte.${hoyEnTienda()}`)
    .order("nombre")
    .limit(50);
  if (error || !data) return [];
  return (data as { id: string; nombre: string; fecha_estimada_llegada: string | null }[]).map((p) => ({
    id: p.id,
    nombre: p.nombre,
    fecha: p.fecha_estimada_llegada,
  }));
}
