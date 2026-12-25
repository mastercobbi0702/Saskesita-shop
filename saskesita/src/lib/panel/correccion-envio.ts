/**
 * Parte 2 (0052) · Corregir los datos de entrega de un pedido desde el panel. Módulo PURO (sin
 * `server-only`): lo usan la Server Action y el formulario. Revisa lo mismo que
 * `corregir_envio_pedido` y en el mismo orden; la BD lo vuelve a revisar con el método de pago real.
 */
import { esPuntoEntregaValido } from "@/lib/constantes";
import { mensajeDeError } from "@/lib/errores/codigos";
import { esCpAcapulco, telefonoMx } from "@/lib/validacion";
import type { EstadoPedido } from "@/types/database";

/** Lo que escribe la dueña en el formulario (texto tal cual). `type` y no `interface`: va como `Json` a la RPC. */
export type DatosEntrega = {
  nombre_destinatario: string;
  calle: string;
  ciudad: string;
  estado: string;
  cp: string;
  telefono: string;
  punto_entrega: string;
};

export type CodigoEntrega =
  | "DIRECCION_REQUERIDA"
  | "TELEFONO_INVALIDO"
  | "CONTRA_ENTREGA_FUERA_ZONA"
  | "PUNTO_INVALIDO"
  | "MOTIVO_CORRECCION_INVALIDO";

export type EntregaRevisada = { ok: true; datos: DatosEntrega; motivo: string } | { ok: false; codigo: CodigoEntrega };

/** Los estados en que el pedido todavía no sale (los mismos de la 0052). */
export const ESTADOS_ENTREGA_EDITABLE: readonly EstadoPedido[] = [
  "pendiente_pago",
  "por_validar",
  "pagado",
  "preventa_anticipo",
  "en_preparacion",
];

/** Texto del panel para CONTRA_ENTREGA_FUERA_ZONA (el de codigos.ts es el de la clienta en el checkout). */
export const FUERA_DE_ZONA_PANEL =
  "La contra entrega solo es en Acapulco: para mandarlo a otra ciudad, cancela este pedido y que la clienta haga uno nuevo.";

/** Texto del panel para DIRECCION_REQUERIDA (el de codigos.ts le habla a la clienta: «Completa tu dirección…»). */
export const INCOMPLETA_PANEL = "Completa quién recibe, la calle y número, la ciudad y el código postal.";

export function entregaEditable(p: { estado: EstadoPedido; existencia_enviada_en: string | null }): boolean {
  return ESTADOS_ENTREGA_EDITABLE.includes(p.estado) && p.existencia_enviada_en === null;
}

const recortado = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * Normaliza y revisa. `contraEntrega`: true/false si se conoce el método (el formulario); null si no
 * (la Server Action: lo de contra entrega lo revisa la BD con el método real).
 */
export function revisarEntrega(datos: DatosEntrega, motivo: string, contraEntrega: boolean | null): EntregaRevisada {
  // Como la BD (jsonb_typeof <> 'object'): la Server Action se puede llamar a mano con cualquier cosa.
  if (!datos || typeof datos !== "object") return { ok: false, codigo: "DIRECCION_REQUERIDA" };
  const limpio: DatosEntrega = {
    nombre_destinatario: recortado(datos.nombre_destinatario),
    calle: recortado(datos.calle),
    ciudad: recortado(datos.ciudad),
    estado: recortado(datos.estado),
    cp: recortado(datos.cp),
    telefono: "",
    punto_entrega: recortado(datos.punto_entrega),
  };
  if (!limpio.nombre_destinatario || !limpio.calle || !limpio.ciudad || !limpio.cp)
    return { ok: false, codigo: "DIRECCION_REQUERIDA" };
  const crudo = recortado(datos.telefono);
  if (crudo) {
    const tel = telefonoMx(crudo);
    if (!tel) return { ok: false, codigo: "TELEFONO_INVALIDO" };
    limpio.telefono = tel;
  } else if (contraEntrega === true) {
    return { ok: false, codigo: "TELEFONO_INVALIDO" };
  }
  if (contraEntrega === true) {
    if (!esCpAcapulco(limpio.cp)) return { ok: false, codigo: "CONTRA_ENTREGA_FUERA_ZONA" };
    if (!esPuntoEntregaValido(limpio.punto_entrega)) return { ok: false, codigo: "PUNTO_INVALIDO" };
  }
  const m = recortado(motivo);
  if (m.length < 5 || m.length > 500) return { ok: false, codigo: "MOTIVO_CORRECCION_INVALIDO" };
  return { ok: true, datos: limpio, motivo: m };
}

/** El texto que ve la dueña para un código de la corrección. */
export function mensajeEntregaPanel(codigo: string): string {
  if (codigo === "CONTRA_ENTREGA_FUERA_ZONA") return FUERA_DE_ZONA_PANEL;
  if (codigo === "DIRECCION_REQUERIDA") return INCOMPLETA_PANEL;
  return mensajeDeError(codigo);
}
