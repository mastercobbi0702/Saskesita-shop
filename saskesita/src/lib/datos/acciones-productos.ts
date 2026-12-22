"use server";

import { updateTag } from "next/cache";
import { errorAlPublicar } from "@/lib/productos/publicar";
import { createClient } from "@/lib/supabase/server";
import { codigoDe, mensajeDeError } from "@/lib/errores/codigos";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import { hoyEnTienda } from "@/lib/checkout/entrega";
import {
  ERROR_FECHA_FUTURA,
  ERROR_RECARGAR_FECHA,
  validarProducto as validarDatosProducto,
  type OpcionesValidar,
} from "@/lib/productos/validar";
import { contarPreventasAbiertas, contarPreventasPorLlegar } from "./productos-admin";
import type {
  AnticipoPct,
  AtributoFicha,
  EstadoProducto,
} from "@/types/database";
import type { Json } from "@/types/supabase";
import {
  prepararClasificacion,
  type ClasificacionInput,
} from "@/lib/datos/clasificacion-producto";

/**
 * Server Actions del alta y edición de productos (catálogo del panel).
 *
 * La administradora escribe gracias a las políticas RLS `*_escribe_administradora`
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
  /**
   * Stock que la variante tenía cuando se ABRIÓ el editor (solo variantes
   * existentes). Al guardar se aplica la DIFERENCIA `stock − stockOriginal`
   * sobre el stock actual: así una venta aprobada mientras el editor estaba
   * abierto no se pierde.
   */
  stockOriginal?: number | null;
  /** RL-13: texto libre de 3 a 300 caracteres, o null. */
  detallesEmpaque: string | null;
}

/** Datos completos del producto que envía el formulario. */
export interface ProductoInput {
  nombre: string;
  slug: string;
  descripcion: string | null;
  /**
   * Fabricante, serie y especificaciones (M1). La marca ya no se escribe a
   * mano: solo se copia del fabricante al elegirlo (Sección 6 §2.9).
   */
  clasificacion: ClasificacionInput;
  atributos: AtributoFicha[];
  categoriaId: string | null;
  precioBase: number;
  estado: EstadoProducto;
  esPreventa: boolean;
  anticipoPct: AnticipoPct | null;
  /** Monto fijo por pieza; excluye `anticipoPct` (chk_preventa_anticipo, 0036). */
  anticipoMinimoMonto: number | null;
  fechaEstimadaLlegada: string | null;
  /** LFPC 33 (COH-05): «País de origen: {país}» en la ficha. */
  paisOrigen: string | null;
  /** Fase 5 (spec preventas §6): cierre (instante ISO), cupo y límite por persona; null = sin. */
  preventaCierreEn?: string | null;
  preventaCupo?: number | null;
  preventaLimitePorPersona?: number | null;
  /** URLs públicas de las imágenes (bucket `productos`). Vacío si no hay. */
  imagenes: string[];
  variantes: VarianteInput[];
  /**
   * B5-bis T15 (3): el editor se abrió con la fecha bloqueada (había piezas por llegar), así que
   * su campo de fecha no se puede editar. Si al guardar ya no hay piezas por llegar y la fecha ya
   * pasó, se le pide recargar en vez de pedirle una fecha que no puede escribir.
   */
  fechaBloqueadaAlAbrir?: boolean;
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

/**
 * Valida la entrada del producto con las reglas de la fase 3
 * (src/lib/productos/validar.ts) y, aparte, que cada variante existente traiga
 * el stock con el que se abrió el editor (el stock se guarda como diferencia).
 */
function validarProducto(datos: ProductoInput, opciones: OpcionesValidar = {}): string | null {
  const error = validarDatosProducto(datos, hoyEnTienda(), opciones);
  if (error) return error;
  for (const v of datos.variantes) {
    if (
      v.id &&
      (typeof v.stockOriginal !== "number" ||
        !Number.isInteger(v.stockOriginal) ||
        v.stockOriginal < 0)
    ) {
      return "Recarga la página para editar el stock: falta el stock con el que se abrió el editor.";
    }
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

/**
 * Aviso de SKU repetido. El editor ya no muestra las variantes retiradas (las que se quitaron
 * después de tener ventas): si el SKU es de una de ellas, el aviso dice por qué no la ve.
 */
async function avisoSkuEnUso(
  supabase: Awaited<ReturnType<typeof createClient>>,
  sku: string | null,
): Promise<string> {
  const { data } = await supabase
    .from("variantes")
    .select("activo")
    .eq("sku", textoOpcional(sku) ?? "")
    .maybeSingle<{ activo: boolean }>();
  return data?.activo === false
    ? `El SKU "${sku}" es de una variante que se quitó después de tener ventas: se guarda para el historial de sus pedidos y no sale en el editor. Usa otro SKU.`
    : `El SKU "${sku}" ya está en uso por otra variante.`;
}

/**
 * Marca espejo (Sección 6 §2.9): solo se escribe `marca` cuando se elige un
 * fabricante; sin fabricante, la marca heredada no se toca.
 */
async function marcaDeFabricante(
  supabase: Awaited<ReturnType<typeof createClient>>,
  fabricanteId: string | null,
): Promise<{ ok: true; marca?: string } | { ok: false; error: string }> {
  if (!fabricanteId) return { ok: true };
  const { data } = await supabase
    .from("fabricantes")
    .select("nombre")
    .eq("id", fabricanteId)
    .maybeSingle();
  if (!data) {
    return { ok: false, error: "El fabricante elegido ya no existe. Recarga la página." };
  }
  return { ok: true, marca: data.nombre };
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
  // Spec panel-hoy §6: no se crea activo sin foto ni país de origen.
  const errorPublicacion = errorAlPublicar(
    { estado: datos.estado, imagenes: datos.imagenes ?? [], paisOrigen: datos.paisOrigen },
    null,
  );
  if (errorPublicacion) return { ok: false, error: errorPublicacion };

  const clasificacion = prepararClasificacion(datos.clasificacion);
  if (!clasificacion.ok) return { ok: false, error: clasificacion.error };

  const supabase = await createClient();
  const espejo = await marcaDeFabricante(
    supabase,
    clasificacion.valor.fabricante_id,
  );
  if (!espejo.ok) return { ok: false, error: espejo.error };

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
  const anticipoMonto = datos.esPreventa ? datos.anticipoMinimoMonto : null;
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
      anticipo_minimo_monto: anticipoMonto,
      fecha_estimada_llegada: fechaLlegada,
      pais_origen: textoOpcional(datos.paisOrigen),
      // Fase 5 (spec preventas §6): opcionales y solo en preventa.
      preventa_cierre_en: datos.esPreventa ? (datos.preventaCierreEn ?? null) : null,
      preventa_cupo: datos.esPreventa ? (datos.preventaCupo ?? null) : null,
      preventa_limite_por_persona: datos.esPreventa ? (datos.preventaLimitePorPersona ?? null) : null,
      imagenes: datos.imagenes ?? [],
      atributos: sanearAtributos(datos.atributos),
      ...clasificacion.valor,
      // Sin fabricante, `marca` no va en el insert/update (§2.9).
      ...(espejo.marca ? { marca: espejo.marca } : {}),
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
        detalles_empaque: textoOpcional(v.detallesEmpaque),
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
          error: await avisoSkuEnUso(supabase, v.sku),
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
  updateTag("productos");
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

  const supabase = await createClient();
  const { data: previo, error: errPrevio } = await supabase
    .from("productos")
    .select("estado, es_preventa, fecha_estimada_llegada, preventa_cancelada_en")
    .eq("id", id)
    .maybeSingle<{
      estado: EstadoProducto;
      es_preventa: boolean;
      fecha_estimada_llegada: string | null;
      preventa_cancelada_en: string | null;
    }>();
  if (errPrevio) return { ok: false, error: "No se pudo leer el producto." };

  // B5 T3 (B/PV-02; T&C 6.1): con piezas por llegar, la fecha solo se mueve con
  // «Cambiar fecha y avisar», que les avisa por correo. Lo demás sí se guarda,
  // aunque la fecha que ya tenía haya pasado (D5). El candado de la BD
  // (trg_productos_fecha_con_pedidos, 0049) cubre la carrera.
  let porLlegar = 0;
  if (previo?.es_preventa && datos.esPreventa) {
    const piezas = await contarPreventasPorLlegar(supabase, id);
    if (piezas === null) {
      return { ok: false, error: "No se pudo revisar si la preventa tiene pedidos por llegar." };
    }
    porLlegar = piezas;
    if (porLlegar > 0 && datos.fechaEstimadaLlegada !== previo.fecha_estimada_llegada) {
      return {
        ok: false,
        error: `Este producto tiene ${porLlegar} pieza(s) en preventa por llegar. Para cambiar la fecha usa «Cambiar fecha y avisar» en Preventas: les avisa por correo.`,
      };
    }
  }

  // B5-bis T15 (3): la fecha bloqueada solo se perdona si el producto ya estaba activo.
  const errorValidacion = validarProducto(datos, {
    fechaBloqueada: porLlegar > 0,
    estadoPrevio: previo?.estado ?? null,
    // B6 T10 (7): sin «Cambiar fecha y avisar» para una preventa cancelada.
    ...(previo?.preventa_cancelada_en ? { preventaCancelada: true } : {}),
  });
  if (errorValidacion) {
    if (datos.fechaBloqueadaAlAbrir && porLlegar === 0 && errorValidacion === ERROR_FECHA_FUTURA) {
      return { ok: false, error: ERROR_RECARGAR_FECHA };
    }
    return { ok: false, error: errorValidacion };
  }

  const clasificacion = prepararClasificacion(datos.clasificacion);
  if (!clasificacion.ok) return { ok: false, error: clasificacion.error };

  const espejo = await marcaDeFabricante(
    supabase,
    clasificacion.valor.fabricante_id,
  );
  if (!espejo.ok) return { ok: false, error: espejo.error };

  // Spec panel-hoy §6: no pasa a activo sin foto ni país de origen. Si ya estaba
  // activo se deja editar sin foto (sale en «Hoy» hasta que se complete), pero no
  // sin país (A/H13; con la tienda encendida la BD también lo exige, 0046).
  const errorPublicacion = errorAlPublicar(
    { estado: datos.estado, imagenes: datos.imagenes ?? [], paisOrigen: datos.paisOrigen },
    previo?.estado ?? null,
  );
  if (errorPublicacion) return { ok: false, error: errorPublicacion };

  // §8.6: no pasa a contado un producto con preventas abiertas.
  if (!datos.esPreventa) {
    const abiertas = await contarPreventasAbiertas(supabase, id);
    if (abiertas === null) {
      return { ok: false, error: "No se pudo revisar si el producto tiene preventas abiertas." };
    }
    if (abiertas > 0) {
      return {
        ok: false,
        error: `Este producto tiene ${abiertas} pieza(s) en preventa sin entregar: no puede pasar a contado hasta que lleguen o se cancelen.`,
      };
    }
  }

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
  const anticipoMonto = datos.esPreventa ? datos.anticipoMinimoMonto : null;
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
      anticipo_minimo_monto: anticipoMonto,
      fecha_estimada_llegada: fechaLlegada,
      pais_origen: textoOpcional(datos.paisOrigen),
      // Fase 5 (spec preventas §6): opcionales y solo en preventa.
      preventa_cierre_en: datos.esPreventa ? (datos.preventaCierreEn ?? null) : null,
      preventa_cupo: datos.esPreventa ? (datos.preventaCupo ?? null) : null,
      preventa_limite_por_persona: datos.esPreventa ? (datos.preventaLimitePorPersona ?? null) : null,
      imagenes: datos.imagenes ?? [],
      atributos: sanearAtributos(datos.atributos),
      ...clasificacion.valor,
      // Sin fabricante, `marca` no va en el insert/update (§2.9).
      ...(espejo.marca ? { marca: espejo.marca } : {}),
    })
    .eq("id", id);

  if (errProd) {
    if (errProd.code === ERR_UNIQUE) {
      return {
        ok: false,
        error: `Ya existe otro producto con el slug "${slug}". Cambia el nombre o el slug.`,
      };
    }
    // B5 T3: entre el conteo y el guardado entró un pedido y el candado de la BD paró la fecha.
    if (codigoDe(errProd.message) === "FECHA_CON_PEDIDOS") {
      return { ok: false, error: mensajeDeError("FECHA_CON_PEDIDOS") };
    }
    return { ok: false, error: "No se pudo actualizar el producto." };
  }

  // 2) Determinar qué variantes hay que borrar (existían y ya no se enviaron).
  // B7 T5: solo entre las activas, que son las que carga el editor; las ya
  // retiradas (C-011, abajo) no se vuelven a tocar.
  const { data: existentes, error: errExist } = await supabase
    .from("variantes")
    .select("id")
    .eq("producto_id", id)
    .eq("activo", true);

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
          detalles_empaque: textoOpcional(v.detallesEmpaque),
        })
        .eq("id", v.id);

      if (errUpd) {
        if (errUpd.code === ERR_UNIQUE) {
          return {
            ok: false,
            error: await avisoSkuEnUso(supabase, v.sku),
          };
        }
        return { ok: false, error: "No se pudo actualizar una variante." };
      }

      // Stock: se aplica SOLO la diferencia que hizo la dueña (lo que escribió
      // menos lo que veía al abrir el editor), de forma atómica y con bitácora a
      // su nombre (RPC `ajustar_inventario`). Antes se escribía el valor
      // ABSOLUTO del formulario: una venta aprobada mientras el editor estaba
      // abierto "revivía" al guardar (pieza fantasma → sobreventa).
      const delta = v.stock - (v.stockOriginal as number);
      if (delta !== 0) {
        const { error: errInv } = await supabase.rpc("ajustar_inventario", {
          p_variante_id: v.id,
          p_delta: delta,
          p_motivo: "ajuste",
          p_nota: "ajuste_manual_editor",
        });
        if (errInv) {
          // La 0048 ya no recorta a 0: si la resta no cabe (se vendió con el
          // editor abierto) o deja menos de lo apartado, avisa con su código.
          const codigo = codigoDe(errInv.message);
          return {
            ok: false,
            error:
              codigo === "STOCK_APARTADO" || codigo === "STOCK_INSUFICIENTE"
                ? mensajeDeError(codigo)
                : "No se pudo actualizar el inventario.",
          };
        }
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
          detalles_empaque: textoOpcional(v.detallesEmpaque),
          activo: true,
        })
        .select("id")
        .single<{ id: string }>();

      if (errVar || !varCreada) {
        if (errVar?.code === ERR_UNIQUE) {
          return {
            ok: false,
            error: await avisoSkuEnUso(supabase, v.sku),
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
  updateTag("productos");
  return { ok: true };
}
