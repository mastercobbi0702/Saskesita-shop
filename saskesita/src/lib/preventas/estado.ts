/**
 * Fase 5 · funciones puras de las preventas (spec preventas §1, §2, §6, §7;
 * docs/legal §3.1). Sin imports de servidor: las usan la ficha, el checkout,
 * el editor y el panel. La hora del Centro no tiene horario de verano desde 2022.
 */
import { formatearInstante, ZONA_TIENDA } from "@/lib/fechas";
import type { AjustePreventa } from "./ajuste";

export { ajustarCarrito, type AjustePreventa } from "./ajuste";

export type EstadoPreventa = "abierta" | "cupo_lleno" | "cerrada";
export type EstadoPanel = EstadoPreventa | "llegando" | "cancelada" | "terminada";

export const TEXTO_ESTADO: Record<EstadoPanel, string> = {
  abierta: "Abierta",
  cupo_lleno: "Cupo lleno",
  cerrada: "Preventa cerrada",
  llegando: "Llegando",
  cancelada: "Cancelada por el proveedor",
  terminada: "Terminada",
};

/** Estado de la ficha (spec §1). Cerrada gana a cupo lleno; `now() >= cierre` es cerrada. */
export function estadoPreventa(
  p: { cierreEn: string | null; lugaresRestantes: number | null },
  ahora: Date,
): EstadoPreventa {
  if (p.cierreEn && ahora.getTime() >= new Date(p.cierreEn).getTime()) return "cerrada";
  if (p.lugaresRestantes !== null && p.lugaresRestantes <= 0) return "cupo_lleno";
  return "abierta";
}

/**
 * «Cerrar ahora» (spec §5/§6): vale mientras la tienda siga apartando, o sea, sin cancelar y con
 * el cierre aún por llegar. NO usa el estado derivado: `llegando` gana a `abierta` y a `cupo_lleno`
 * (0040), pero `crear_pedido` no mira las llegadas.
 */
export function puedeCerrarAhora(p: { estado: EstadoPanel; cierre_en: string | null }, ahora: Date): boolean {
  return p.estado !== "cancelada" && (!p.cierre_en || ahora.getTime() < new Date(p.cierre_en).getTime());
}

/** docs/legal §3.1: «Cierra el {día} de {mes} a las {hora} (hora del Centro)». */
export function textoCierre(cierreEn: string): string {
  const dia = formatearInstante(cierreEn, { day: "numeric", month: "long" });
  const hora = formatearInstante(cierreEn, { hour: "numeric", minute: "2-digit" });
  return `Cierra el ${dia} a las ${hora} (hora del Centro)`;
}

/** Spec §7: «Quedan N lugares» con 10 o menos; «Cupo limitado» con más; sin cupo o lleno, nada. */
export function textoCupo(lugares: number | null): string | null {
  if (lugares === null || lugares <= 0) return null;
  if (lugares > 10) return "Cupo limitado";
  return lugares === 1 ? "Queda 1 lugar" : `Quedan ${lugares} lugares`;
}

export function textoLimite(limite: number | null): string | null {
  return limite ? `Hasta ${limite} por persona` : null;
}

/** Lo que falta para el cierre, por minuto y sin segundos (look-and-feel §4, fila 7). */
export function faltaPara(cierreEn: string, ahora: Date): string | null {
  const min = Math.floor((new Date(cierreEn).getTime() - ahora.getTime()) / 60_000);
  if (min <= 0) return null;
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return `${d} d ${h} h`;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

/** Día (AAAA-MM-DD) de un instante en hora del Centro. */
function diaCentro(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_TIENDA }).format(new Date(iso));
}

/** Spec §6: aviso del editor (no bloquea) si el cierre queda después de la fecha estimada. */
export function avisoCierreTardio(cierreEn: string | null, fechaEstimada: string | null): string | null {
  if (!cierreEn || !fechaEstimada) return null;
  return diaCentro(cierreEn) > fechaEstimada ? "Ojo: el cierre queda después de la fecha estimada de llegada." : null;
}

/**
 * Spec §1 y §6: reglas del editor de productos para fecha, cierre, cupo y límite.
 * `preventaCierreEn` llega YA convertido a instante (el campo ilegible lo rechaza el formulario);
 * en un producto de contado nada de esto se revisa. Variante de la base (3j no está): en 3j estas
 * reglas viven en `validarProducto` y esta función se retira. Los textos son los del plan.
 */
export function validarCamposPreventa(d: {
  esPreventa: boolean;
  fechaEstimadaLlegada: string | null;
  preventaCierreEn?: string | null;
  preventaCupo?: number | null;
  preventaLimitePorPersona?: number | null;
}): string | null {
  if (!d.esPreventa) return null;
  // Toda preventa lleva fecha (chk_productos_preventa_fecha), también en borrador.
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
  return null;
}

/**
 * `<input type="datetime-local">` (hora del Centro) → instante ISO. Vacío o ilegible da `null`
 * (nunca lanza: corre en cada tecla); el editor debe tratar «no vacío y null» como error, no como «sin cierre».
 * El patrón exige año de 4 dígitos y sin segundos: `new Date` acepta basura como «mañana» (año 2000).
 */
const CAMPO_FECHA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export function cierreDesdeCampo(valor: string): string | null {
  if (!CAMPO_FECHA_HORA.test(valor)) return null;
  const d = new Date(`${valor}:00-06:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Instante ISO → valor de `<input type="datetime-local">` en hora del Centro. */
export function cierreACampo(iso: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: ZONA_TIENDA,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/**
 * Spec §2, «Mensajes en el checkout». `detalle` es el `error.details` de crear_pedido
 * (JSON `{producto, variantes, lugares | limite, ya}`); sin él, el mensaje va sin números.
 */
export function errorDePreventa(
  codigo: string,
  detalle: string | null | undefined,
): { mensaje: string; ajuste: AjustePreventa } | null {
  if (codigo !== "PREVENTA_CERRADA" && codigo !== "PREVENTA_SIN_CUPO" && codigo !== "PREVENTA_LIMITE_PERSONA") {
    return null;
  }
  let d: { producto?: unknown; variantes?: unknown; lugares?: unknown; limite?: unknown; ya?: unknown } = {};
  try {
    d = JSON.parse(detalle ?? "{}");
  } catch {
    /* sin detalle legible: mensaje sin números */
  }
  const producto = typeof d.producto === "string" ? ` (${d.producto})` : "";
  const varianteIds = Array.isArray(d.variantes) ? d.variantes.filter((v): v is string => typeof v === "string") : [];
  const num = (x: unknown) => (typeof x === "number" && x > 0 ? Math.floor(x) : 0);

  if (codigo === "PREVENTA_CERRADA") {
    return { mensaje: `Esta preventa ya cerró${producto}.`, ajuste: { varianteIds, maximo: 0 } };
  }
  if (codigo === "PREVENTA_SIN_CUPO") {
    const n = num(d.lugares);
    const mensaje =
      n === 0
        ? `Ya no quedan lugares en esta preventa${producto}.`
        : n === 1
          ? `Solo queda 1 lugar en esta preventa${producto}.`
          : `Solo quedan ${n} lugares en esta preventa${producto}.`;
    return { mensaje, ajuste: { varianteIds, maximo: n } };
  }
  const limite = num(d.limite);
  const ya = num(d.ya);
  return {
    mensaje: `Puedes apartar hasta ${limite} piezas de este producto${producto}; ya tienes ${ya}.`,
    ajuste: { varianteIds, maximo: Math.max(0, limite - ya) },
  };
}

/** Lo que el panel necesita de un renglón de la fila (panel_fila_preventa). */
export interface PasoFila {
  verificado: boolean;
  en_revision: boolean;
  saltado_en: string | null;
  llegada_registrada_en: string | null;
  piezas_apartadas: number;
  cantidad: number;
  saldo: number;
  saldo_vence: string | null;
}

/** Spec §6: el «paso» de cada pedido en la fila. */
export function pasoEnFila(r: PasoFila, ahora: Date): string {
  if (!r.verificado) return r.en_revision ? "Revísalo primero" : "Esperando anticipo";
  if (!r.llegada_registrada_en) {
    if (r.saltado_en) return "Saltada: conserva su lugar para la próxima llegada";
    return r.piezas_apartadas > 0 ? `Guardadas ${r.piezas_apartadas} de ${r.cantidad}` : "En fila";
  }
  if (r.saldo <= 0) return "Pagada";
  if (!r.saldo_vence) return "Llegó · esperando el aviso";
  return ahora.getTime() <= new Date(r.saldo_vence).getTime() ? "Por liquidar" : "En gracia";
}
