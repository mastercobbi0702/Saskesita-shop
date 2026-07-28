"use server";

import { revalidateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import type {
  AnticipoPct,
  AtributoFicha,
  EstadoProducto,
} from "@/types/database";
import type { Json } from "@/types/supabase";

/**
 * Server Actions del alta y edición de productos (catálogo del panel).
 *
 * El admin autenticado escribe gracias a las políticas RLS `*_admin_all`
 * (no se usa service_role). Aun así, cada acción valida primero que quien la
 * invoca sea personal administrativo, y traduce los errores de la base a
 * mensajes claros para el cliente.
 */

// ---------------------------------------------------------------------------
// Tipos de entrada (compartidos con el formulario cliente)
// ---------------------------------------------------------------------------

/** Datos de una variante tal como llegan del formulario. */
export interface VarianteInput {
  /** Id de la variante existente; `null`/ausente si es nueva. */
  id?: string | null;
  talla: string | null;
  color: string | null;
  sku: string | null;
  precioOverride: number | null;
  stock: number;
}

/** Datos completos del producto que envía el formulario. */
export interface ProductoInput {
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
  fechaEstimadaLlegada: string | null;
  /** URLs públicas de las imágenes (bucket `productos`). Vacío si no hay. */
  imagenes: string[];
  variantes: VarianteInput[];
}

export type ResultadoCrear =
  | { ok: true; id: string }
  | { ok: false; error: string };

export type ResultadoActualizar = { ok: true } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

/**
 * Genera un slug a partir de un texto: minúsculas, sin acentos, espacios y
 * separadores → guiones, sin caracteres raros. Igual que el del formulario,
 * pero replicado en el servidor para no confiar en la entrada del cliente.
 */
export async function generarSlug(texto: string): Promise<string> {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // quita los diacríticos (acentos)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "") // solo letras/números/espacios/guiones
    .replace(/[\s_-]+/g, "-") // espacios y guiones repetidos → uno
    .replace(/^-+|-+$/g, ""); // sin guiones al inicio/fin
}

/** Código Postgres de violación de UNIQUE. */
const ERR_UNIQUE = "23505";

/** Valida y normaliza la entrada del producto. */
function validarProducto(datos: ProductoInput): string | null {
  if (!datos.nombre.trim()) return "El nombre del producto es obligatorio.";
  if (!Number.isFinite(datos.precioBase) || datos.precioBase < 0) {
    return "El precio base debe ser un número mayor o igual a 0.";
  }
  if (datos.esPreventa && datos.anticipoPct == null) {
    return "Una preventa necesita un porcentaje de anticipo (30, 50 o 100).";
  }
  if (datos.variantes.length === 0) {
    return "El producto necesita al menos una variante.";
  }
  for (const v of datos.variantes) {
    if (!Number.isInteger(v.stock) || v.stock < 0) {
      return "El stock de cada variante debe ser un entero mayor o igual a 0.";
    }
    if (
      v.precioOverride != null &&
      (!Number.isFinite(v.precioOverride) || v.precioOverride < 0)
    ) {
      return "El precio de cada variante debe ser un número mayor o igual a 0.";
    }
  }
  // SKUs duplicados dentro del mismo formulario (la BD también lo rechaza).
  const skus = datos.variantes
    .map((v) => v.sku?.trim())
    .filter((s): s is string => !!s);
  if (new Set(skus).size !== skus.length) {
    return "Hay SKUs repetidos entre las variantes; cada SKU debe ser único.";
  }
  return null;
}

/** Normaliza una cadena opcional: vacía → null, recortada en otro caso. */
function textoOpcional(valor: string | null): string | null {
  if (valor == null) return null;
  const limpio = valor.trim();
  return limpio === "" ? null : limpio;
}

// ---------------------------------------------------------------------------
// Alta de producto
// ---------------------------------------------------------------------------

/**
 * Crea un producto con sus variantes y el inventario inicial de cada una.
 *
 * Inserta en `productos` (returning id); luego, por cada variante, inserta en
 * `variantes` (returning id) y su fila 1:1 en `inventario` con el stock dado.
 * Si el slug ya existe, devuelve un error claro. Si algo falla a mitad, intenta
 * limpiar el producto recién creado para no dejar basura.
 */
/**
 * Sanea los atributos de la ficha técnica que llegan del cliente: recorta,
 * descarta filas vacías y acota cantidad/longitud (no confiamos en la entrada).
 */
function sanearAtributos(atributos: AtributoFicha[] | undefined): Json {
  if (!Array.isArray(atributos)) return [];
  const limpios = atributos
    .map((a) => ({
      etiqueta: String(a?.etiqueta ?? "")
        .trim()
        .slice(0, 80),
      valor: String(a?.valor ?? "")
        .trim()
        .slice(0, 400),
    }))
    .filter((a) => a.etiqueta !== "" || a.valor !== "")
    .slice(0, 30);
  // El cliente tipado espera `Json` para la columna jsonb; el arreglo de
  // {etiqueta, valor} es JSON válido (el cast salva la falta de index signature).
  return limpios as unknown as Json;
}

export async function crearProductoAction(
  datos: ProductoInput,
): Promise<ResultadoCrear> {
  // Productos es una sección exclusiva de la administradora: exigimos rol y
  // cuenta activa (defensa en profundidad, además de las políticas RLS).
  const admin = await obtenerUsuarioAdmin();
  if (!admin || !admin.activo || admin.rol !== "administradora") {
    return { ok: false, error: "No autorizado." };
  }

  const errorValidacion = validarProducto(datos);
  if (errorValidacion) return { ok: false, error: errorValidacion };

  const supabase = await createClient();

  const slug = datos.slug.trim()
    ? await generarSlug(datos.slug)
    : await generarSlug(datos.nombre);
  if (!slug) {
    return {
      ok: false,
      error: "No se pudo generar un slug válido del nombre.",
    };
  }

  const anticipoPct = datos.esPreventa ? datos.anticipoPct : null;
  const fechaLlegada = datos.esPreventa ? datos.fechaEstimadaLlegada : null;

  // 1) Insertar producto.
  const { data: prodCreado, error: errProd } = await supabase
    .from("productos")
    .insert({
      nombre: datos.nombre.trim(),
      slug,
      descripcion: textoOpcional(datos.descripcion),
      categoria_id: datos.categoriaId,
      precio_base: datos.precioBase,
      estado: datos.estado,
      es_preventa: datos.esPreventa,
      anticipo_pct: anticipoPct,
      fecha_estimada_llegada: fechaLlegada,
      imagenes: datos.imagenes ?? [],
      marca: textoOpcional(datos.marca),
      atributos: sanearAtributos(datos.atributos),
    })
    .select("id")
    .single<{ id: string }>();

  if (errProd || !prodCreado) {
    if (errProd?.code === ERR_UNIQUE) {
      return {
        ok: false,
        error: `Ya existe un producto con el slug "${slug}". Cambia el nombre o el slug.`,
      };
    }
    return { ok: false, error: "No se pudo crear el producto." };
  }

  const productoId = prodCreado.id;

  // 2) Insertar variantes + inventario.
  for (const v of datos.variantes) {
    const { data: varCreada, error: errVar } = await supabase
      .from("variantes")
      .insert({
        producto_id: productoId,
        talla: textoOpcional(v.talla),
        color: textoOpcional(v.color),
        sku: textoOpcional(v.sku),
        precio_override: v.precioOverride,
        activo: true,
      })
      .select("id")
      .single<{ id: string }>();

    if (errVar || !varCreada) {
      // Limpieza: borrar el producto (cascada elimina variantes/inventario).
      await supabase.from("productos").delete().eq("id", productoId);
      if (errVar?.code === ERR_UNIQUE) {
        return {
          ok: false,
          error: `El SKU "${v.sku}" ya está en uso por otra variante.`,
        };
      }
      return { ok: false, error: "No se pudo crear una de las variantes." };
    }

    const { error: errInv } = await supabase.from("inventario").insert({
      variante_id: varCreada.id,
      stock_actual: v.stock,
    });

    if (errInv) {
      await supabase.from("productos").delete().eq("id", productoId);
      return {
        ok: false,
        error: "No se pudo registrar el inventario inicial.",
      };
    }
  }

  // El catálogo público está cacheado (unstable_cache); invalidamos para que el
  // producto nuevo aparezca de inmediato y no en hasta 60 s.
  revalidateTag("productos", "max");
  return { ok: true, id: productoId };
}

// ---------------------------------------------------------------------------
// Edición de producto
// ---------------------------------------------------------------------------

/**
 * Actualiza un producto y reconcilia sus variantes:
 * - variantes con `id` existente → se actualizan (datos + stock),
 * - variantes sin `id` → se crean (variante + inventario),
 * - variantes que ya no están en el formulario → se eliminan (la cascada de
 *   `variantes → inventario` evita filas huérfanas).
 *
 * No es transaccional perfecto (suficiente para el MVP), pero evita dejar
 * variantes/inventario sin su contraparte.
 */
export async function actualizarProductoAction(
  id: string,
  datos: ProductoInput,
): Promise<ResultadoActualizar> {
  // Productos es una sección exclusiva de la administradora: exigimos rol y
  // cuenta activa (defensa en profundidad, además de las políticas RLS).
  const admin = await obtenerUsuarioAdmin();
  if (!admin || !admin.activo || admin.rol !== "administradora") {
    return { ok: false, error: "No autorizado." };
  }

  const errorValidacion = validarProducto(datos);
  if (errorValidacion) return { ok: false, error: errorValidacion };

  const supabase = await createClient();

  const slug = datos.slug.trim()
    ? await generarSlug(datos.slug)
    : await generarSlug(datos.nombre);
  if (!slug) {
    return {
      ok: false,
      error: "No se pudo generar un slug válido del nombre.",
    };
  }

  const anticipoPct = datos.esPreventa ? datos.anticipoPct : null;
  const fechaLlegada = datos.esPreventa ? datos.fechaEstimadaLlegada : null;

  // 1) Actualizar producto.
  const { error: errProd } = await supabase
    .from("productos")
    .update({
      nombre: datos.nombre.trim(),
      slug,
      descripcion: textoOpcional(datos.descripcion),
      categoria_id: datos.categoriaId,
      precio_base: datos.precioBase,
      estado: datos.estado,
      es_preventa: datos.esPreventa,
      anticipo_pct: anticipoPct,
      fecha_estimada_llegada: fechaLlegada,
      imagenes: datos.imagenes ?? [],
      marca: textoOpcional(datos.marca),
      atributos: sanearAtributos(datos.atributos),
    })
    .eq("id", id);

  if (errProd) {
    if (errProd.code === ERR_UNIQUE) {
      return {
        ok: false,
        error: `Ya existe otro producto con el slug "${slug}". Cambia el nombre o el slug.`,
      };
    }
    return { ok: false, error: "No se pudo actualizar el producto." };
  }

  // 2) Determinar qué variantes hay que borrar (existían y ya no se enviaron).
  const { data: existentes, error: errExist } = await supabase
    .from("variantes")
    .select("id")
    .eq("producto_id", id);

  if (errExist) {
    return { ok: false, error: "No se pudieron leer las variantes actuales." };
  }

  const idsEnviados = new Set(
    datos.variantes.map((v) => v.id).filter((v): v is string => !!v),
  );
  const idsABorrar = (existentes as { id: string }[])
    .map((v) => v.id)
    .filter((vid) => !idsEnviados.has(vid));

  if (idsABorrar.length > 0) {
    // C-011: NO borrar físicamente variantes con historial. El FK de
    // movimientos_inventario es ON DELETE CASCADE (borrar la variante destruye
    // su historial de ventas) y el de pedido_items es SET NULL (desliga pedidos
    // pasados). Las que tienen historial se DESACTIVAN (activo=false); solo se
    // borran de verdad las que no tienen ninguna referencia.
    const [{ data: conMov }, { data: conItems }] = await Promise.all([
      supabase
        .from("movimientos_inventario")
        .select("variante_id")
        .in("variante_id", idsABorrar),
      supabase
        .from("pedido_items")
        .select("variante_id")
        .in("variante_id", idsABorrar),
    ]);
    const conHistorial = new Set(
      [
        ...(conMov ?? []).map((m) => m.variante_id),
        ...(conItems ?? []).map((i) => i.variante_id),
      ].filter((vid): vid is string => !!vid),
    );
    const aDesactivar = idsABorrar.filter((vid) => conHistorial.has(vid));
    const aBorrar = idsABorrar.filter((vid) => !conHistorial.has(vid));

    if (aDesactivar.length > 0) {
      const { error } = await supabase
        .from("variantes")
        .update({ activo: false })
        .in("id", aDesactivar);
      if (error) {
        return {
          ok: false,
          error: "No se pudieron retirar variantes con historial.",
        };
      }
    }
    if (aBorrar.length > 0) {
      const { error } = await supabase
        .from("variantes")
        .delete()
        .in("id", aBorrar);
      if (error) {
        return {
          ok: false,
          error: "No se pudieron eliminar variantes retiradas.",
        };
      }
    }
  }

  // 3) Crear/actualizar las variantes enviadas (+ su inventario).
  for (const v of datos.variantes) {
    if (v.id) {
      // Actualizar variante existente.
      const { error: errUpd } = await supabase
        .from("variantes")
        .update({
          talla: textoOpcional(v.talla),
          color: textoOpcional(v.color),
          sku: textoOpcional(v.sku),
          precio_override: v.precioOverride,
        })
        .eq("id", v.id);

      if (errUpd) {
        if (errUpd.code === ERR_UNIQUE) {
          return {
            ok: false,
            error: `El SKU "${v.sku}" ya está en uso por otra variante.`,
          };
        }
        return { ok: false, error: "No se pudo actualizar una variante." };
      }

      // C-034: ajustar stock DEJANDO TRAZA. Antes se sobrescribía stock_actual
      // con un valor absoluto sin registrar el movimiento, rompiendo la
      // auditoría append-only (0017). Leemos el stock actual, calculamos el
      // delta y, si cambió, registramos un movimiento 'ajuste'.
      const { data: invPrev } = await supabase
        .from("inventario")
        .select("stock_actual")
        .eq("variante_id", v.id)
        .maybeSingle();
      const stockPrevio = invPrev?.stock_actual ?? 0;
      const delta = v.stock - stockPrevio;

      const { error: errInv } = await supabase.from("inventario").upsert(
        {
          variante_id: v.id,
          stock_actual: v.stock,
          actualizado_en: new Date().toISOString(),
        },
        { onConflict: "variante_id" },
      );
      if (errInv) {
        return { ok: false, error: "No se pudo actualizar el inventario." };
      }
      if (delta !== 0) {
        // El movimiento es la bitácora, no la fuente de verdad del stock: un
        // fallo aquí no debe abortar la edición ya aplicada (best-effort).
        await supabase.from("movimientos_inventario").insert({
          variante_id: v.id,
          delta,
          motivo: "ajuste",
          nota: "ajuste_manual_editor",
        });
      }
    } else {
      // Crear variante nueva + inventario.
      const { data: varCreada, error: errVar } = await supabase
        .from("variantes")
        .insert({
          producto_id: id,
          talla: textoOpcional(v.talla),
          color: textoOpcional(v.color),
          sku: textoOpcional(v.sku),
          precio_override: v.precioOverride,
          activo: true,
        })
        .select("id")
        .single<{ id: string }>();

      if (errVar || !varCreada) {
        if (errVar?.code === ERR_UNIQUE) {
          return {
            ok: false,
            error: `El SKU "${v.sku}" ya está en uso por otra variante.`,
          };
        }
        return { ok: false, error: "No se pudo crear una nueva variante." };
      }

      const { error: errInv } = await supabase.from("inventario").insert({
        variante_id: varCreada.id,
        stock_actual: v.stock,
      });
      if (errInv) {
        // Revertir la variante recién creada para no dejarla sin inventario.
        await supabase.from("variantes").delete().eq("id", varCreada.id);
        return {
          ok: false,
          error: "No se pudo registrar el inventario de la nueva variante.",
        };
      }
    }
  }

  // Invalida la caché del catálogo público para reflejar los cambios al instante.
  revalidateTag("productos", "max");
  return { ok: true };
}
