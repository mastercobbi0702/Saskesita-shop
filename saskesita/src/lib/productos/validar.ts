import type { EstadoProducto } from "@/types/database";

/**
 * Validación del alta y edición de productos (spec pedido confiable §8.6; A.5).
 * La comparten la Server Action (fuente de verdad) y el formulario. Los CHECK de
 * 0036 (`chk_anticipo_pct`, `chk_preventa_anticipo`, `pais_origen`,
 * `detalles_empaque`) refuerzan lo mismo en la BD.
 */

export interface DatosProductoValidar {
  nombre: string;
  precioBase: number;
  estado: EstadoProducto;
  esPreventa: boolean;
  anticipoPct: number | null;
  anticipoMinimoMonto: number | null;
  fechaEstimadaLlegada: string | null;
  paisOrigen: string | null;
  variantes: {
    /** D2: dos variantes no repiten talla y color (ver `varianteRepetida`). */
    talla: string | null;
    color: string | null;
    stock: number;
    /** Stock con el que se abrió el editor (variante existente); null o ausente si es nueva. */
    stockOriginal?: number | null;
    precioOverride: number | null;
    sku: string | null;
    detallesEmpaque: string | null;
  }[];
  /** Fase 5 (spec preventas §1): opcionales; null o ausente = sin cierre, sin cupo, sin límite. */
  preventaCierreEn?: string | null;
  preventaCupo?: number | null;
  preventaLimitePorPersona?: number | null;
}

/**
 * Tope de `ajustar_inventario` (0048 §2.1): el editor guarda el stock como la diferencia
 * con lo que había al abrirlo, y la RPC rechaza más de 9,999 piezas de una vez.
 */
export const TOPE_CAMBIO_STOCK = 9999;

export interface OpcionesValidar {
  /**
   * B5 T3 (B/PV-02; T&C 6.1): la preventa tiene pedidos por llegar, así que la
   * fecha no se mueve desde el editor (solo con «Cambiar fecha y avisar»). La
   * fecha que trae es la que ya tenía: aunque haya pasado, no impide guardar lo
   * demás (D5), pero solo si el producto ya estaba activo (`estadoPrevio`).
   */
  fechaBloqueada?: boolean;
  /**
   * B5-bis T15 (3): el estado con el que estaba guardado el producto (null o
   * ausente = alta). Con la fecha bloqueada, activarlo desde borrador o inactivo
   * sigue exigiendo una fecha futura.
   */
  estadoPrevio?: EstadoProducto | null;
  /**
   * B6 T10 (7): la preventa se canceló (`preventa_cancelada_en`). Para ella no
   * existe «Cambiar fecha y avisar»: activarla con la fecha bloqueada y vencida
   * tiene su propio mensaje.
   */
  preventaCancelada?: boolean;
}

/** RL-14: una preventa activa lleva fecha estimada futura. */
export const ERROR_FECHA_FUTURA = "Una preventa activa necesita una fecha estimada de llegada futura.";

/**
 * B5-bis T15 (3): el editor se abrió con la fecha bloqueada y al guardar ya no hay piezas por
 * llegar; su campo de fecha sigue deshabilitado en pantalla. Lo responde la Server Action.
 */
export const ERROR_RECARGAR_FECHA =
  "Esta preventa ya no tiene piezas por llegar y su fecha estimada ya pasó: recarga la página para poder cambiar la fecha aquí.";

/** B5-bis T15 (3): la fecha bloqueada no se perdona al activarla; se cambia avisando. */
export const ERROR_ACTIVAR_FECHA_VENCIDA =
  "Para activar esta preventa necesita una fecha estimada de llegada futura. Como tiene piezas por llegar, cámbiala primero con «Cambiar fecha y avisar» en Preventas (les avisa por correo) y después actívala.";

/** B6 T10 (7): lo mismo con la preventa cancelada, que no tiene «Cambiar fecha y avisar». */
export const ERROR_ACTIVAR_PREVENTA_CANCELADA =
  "Esta preventa está cancelada y todavía tiene piezas por llegar: no se puede activar con su fecha vencida. Termina de cancelarla en Preventas («Cancelar la preventa a todas», después de revisar sus comprobantes) y luego ponle una fecha futura.";

/** D2 (decisión del usuario, 2026-12-23): dos variantes del mismo producto con la misma talla y el mismo color. */
export const ERROR_VARIANTE_REPETIDA = "Ya hay una variante con esa talla y ese color.";

/** Talla o color comparable: sin acentos, sin mayúsculas y sin espacios de sobra; el vacío es un valor más. */
function claveVariante(texto: string | null | undefined): string {
  return (texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * D2: índice de la primera variante que repite la talla y el color de una anterior, o -1. Aplica al
 * guardar (no hay índice único en la BD: los productos que ya tengan repetidas siguen como están). El
 * formulario lo usa para marcar la fila.
 */
export function varianteRepetida(variantes: readonly { talla?: string | null; color?: string | null }[]): number {
  const vistas = new Set<string>();
  for (const [i, v] of variantes.entries()) {
    const clave = JSON.stringify([claveVariante(v.talla), claveVariante(v.color)]);
    if (vistas.has(clave)) return i;
    vistas.add(clave);
  }
  return -1;
}

/** `hoy` = YYYY-MM-DD en hora del Centro. Devuelve el primer error o null. */
export function validarProducto(
  d: DatosProductoValidar,
  hoy: string,
  opciones: OpcionesValidar = {},
): string | null {
  if (!d.nombre.trim()) return "El nombre del producto es obligatorio.";
  if (!Number.isFinite(d.precioBase) || d.precioBase < 0) {
    return "El precio base debe ser un número mayor o igual a 0.";
  }
  if (d.esPreventa) {
    const conPct = d.anticipoPct != null;
    const conMonto = d.anticipoMinimoMonto != null;
    if (conPct === conMonto) {
      return "Una preventa necesita su anticipo mínimo: un porcentaje o un monto fijo por pieza (solo uno).";
    }
    if (conPct && (!Number.isInteger(d.anticipoPct) || (d.anticipoPct as number) < 1 || (d.anticipoPct as number) > 100)) {
      return "El porcentaje de anticipo debe ser un entero de 1 a 100.";
    }
    if (conMonto) {
      const monto = d.anticipoMinimoMonto as number;
      if (!Number.isFinite(monto) || monto <= 0) return "El anticipo por pieza debe ser mayor que 0.";
      if (monto > d.precioBase) return "El anticipo por pieza no puede ser mayor que el precio.";
    }
    if (d.fechaEstimadaLlegada && !/^\d{4}-\d{2}-\d{2}$/.test(d.fechaEstimadaLlegada)) {
      return "La fecha estimada de llegada no es válida.";
    }
    // RL-14: ninguna preventa activa sin fecha, y la fecha es futura (salvo la bloqueada de una
    // preventa que ya estaba activa, B5 T3 y B5-bis T15).
    if (d.estado === "activo" && (!d.fechaEstimadaLlegada || d.fechaEstimadaLlegada <= hoy)) {
      if (!opciones.fechaBloqueada) return ERROR_FECHA_FUTURA;
      if (opciones.estadoPrevio !== "activo") {
        return opciones.preventaCancelada ? ERROR_ACTIVAR_PREVENTA_CANCELADA : ERROR_ACTIVAR_FECHA_VENCIDA;
      }
    }
    // Fase 5 (spec preventas §1): toda preventa lleva fecha (chk_productos_preventa_fecha), también en borrador.
    if (!d.fechaEstimadaLlegada) {
      return "Una preventa necesita su fecha estimada de llegada, aunque esté en borrador.";
    }
    const enteroPositivo = (n: number | null | undefined) => n == null || (Number.isInteger(n) && n > 0);
    if (!enteroPositivo(d.preventaCupo)) return "El cupo debe ser un número entero de piezas mayor que 0.";
    if (!enteroPositivo(d.preventaLimitePorPersona)) {
      return "El límite por persona debe ser un número entero de piezas mayor que 0.";
    }
    if (d.preventaCierreEn && Number.isNaN(Date.parse(d.preventaCierreEn))) {
      return "La fecha y hora de cierre no son válidas.";
    }
  }
  if (d.paisOrigen != null) {
    const pais = d.paisOrigen.trim();
    if (pais.length < 2 || pais.length > 60) return "El país de origen debe tener de 2 a 60 caracteres.";
  }
  if (d.variantes.length === 0) return "El producto necesita al menos una variante.";
  for (const v of d.variantes) {
    if (!Number.isInteger(v.stock) || v.stock < 0) {
      return "El stock de cada variante debe ser un entero mayor o igual a 0.";
    }
    // B4 T11: el mismo tope que ajustar_inventario; una variante nueva cuenta desde 0.
    if (Math.abs(v.stock - (typeof v.stockOriginal === "number" ? v.stockOriginal : 0)) > TOPE_CAMBIO_STOCK) {
      return "El stock de una variante puede cambiar como máximo 9,999 piezas cada vez que guardas; si necesitas más, hazlo en dos pasos.";
    }
    if (v.precioOverride != null && (!Number.isFinite(v.precioOverride) || v.precioOverride < 0)) {
      return "El precio de cada variante debe ser un número mayor o igual a 0.";
    }
    if (v.detallesEmpaque != null) {
      const largo = v.detallesEmpaque.trim().length;
      if (largo < 3 || largo > 300) return "Los detalles del empaque deben tener de 3 a 300 caracteres.";
    }
  }
  // SKUs duplicados dentro del mismo formulario (la BD también lo rechaza).
  const skus = d.variantes.map((v) => v.sku?.trim()).filter((s): s is string => !!s);
  if (new Set(skus).size !== skus.length) {
    return "Hay SKUs repetidos entre las variantes; cada SKU debe ser único.";
  }
  if (varianteRepetida(d.variantes) !== -1) return ERROR_VARIANTE_REPETIDA;
  return null;
}
