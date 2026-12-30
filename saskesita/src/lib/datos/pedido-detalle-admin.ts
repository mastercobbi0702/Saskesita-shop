import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyEnTienda } from "@/lib/checkout/entrega";
import { preventaCaida } from "@/lib/datos/comprobantes-admin";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { pesos } from "@/lib/formato";
import { recibidoVigente } from "@/lib/mi-pedido/reglas";
import { fechaDia, masDias } from "@/lib/plazos/formato";
import { nombrePaqueteria } from "@/lib/rastreo";

/**
 * Lo que el detalle del pedido agrega en la fase 3 (spec §8.4): rondas, avisos
 * (también los descartados y su motivo), bitácora, compensaciones y accesos.
 * Recibe el cliente con la sesión de quien mira; `null` = error de lectura.
 */

export interface ComprobanteDetalle {
  id: string;
  pago_id: string;
  ronda: number;
  estado_revision: string;
  motivo_rechazo: string | null;
  tipo_rechazo: string | null;
  faltante: number | null;
  /** B4 T14 (0048 §10.0): lo que llegó en una ronda de «monto incompleto», fijado al rechazarla. */
  recibido: number | null;
  revisado_en: string | null;
  subido_en: string;
  origen: string;
  mime: string | null;
  archivo_url: string | null;
  nota: string | null;
}

export interface AvisoDetalle {
  id: number;
  tipo: string;
  para: "clienta" | "tienda";
  creado_en: string;
  enviado_en: string | null;
  descartado_en: string | null;
  ultimo_error: string | null;
  rebotado_en: string | null;
  intentos: number;
}

export interface EntradaBitacora {
  id: number;
  tabla: string;
  accion: string;
  creado_en: string;
  datos_antes: Record<string, unknown> | null;
  datos_despues: Record<string, unknown> | null;
}

export interface CompensacionDetalle {
  id: string;
  causa: string;
  estado: string;
  monto_de_pago: number;
  monto_de_saldo: number;
  creado_en: string;
  /** B4 T9 (0048 §1): solo en una bonificación. */
  bonificacion_supuesto: string | null;
  /** B7-bis T5: el envío no prestado sin pago es el que nació al vencer (casoSaldoVencido). */
  pago_id: string | null;
}

/** B4-bis T16: las piezas de cada devolución, para la base de la bonificación (lo pagado por ellas). */
export interface DevolucionDetalle {
  estado: string;
  pedido_item_ids: string[] | null;
}

export interface ExtrasPedido {
  comprobantes: ComprobanteDetalle[];
  avisos: AvisoDetalle[];
  bitacora: EntradaBitacora[];
  compensaciones: CompensacionDetalle[];
  devoluciones: DevolucionDetalle[];
  /**
   * B5 T8 (D9): la regla que aplicó el vencimiento de la preventa (`datos.regla` del aviso
   * `vencida:<pedido>`, la misma que mira `dar_plazo_nuevo_preventa`); null si no venció. B7-ter T1 (1):
   * sin ese aviso (se borra a los 180 días), el respaldo de `_regla_vencida_aplicada` (0047 §9).
   */
  reglaVencimiento: string | null;
  /**
   * B5-bis T16 (2): ya se le ofreció devolver lo adelantado sin pena (`SIN_PENA_PREVENTA` de un saldo,
   * 0049 §PV-06). Se lee aparte: en las 50 entradas de la bitácora podía quedar fuera.
   */
  sinPenaPreventa: boolean;
  /**
   * B7-ter T2 ([17]): la clienta ya eligió lo que nació al vencer la preventa
   * (clientaEligioLoDelVencimiento). Con service role (`servidor`): la auxiliar no lee compensaciones
   * (RLS) y con su sesión casoSaldoVencido nunca lo veía.
   */
  yaEligioVencimiento: boolean;
}

export interface ResumenAccesos {
  total: number;
  vigentes: number;
  ultimoUsoEn: string | null;
}

// Un uuid que nunca existe: evita un `.in()` vacío cuando el pedido no tiene pagos.
const NINGUNO = "00000000-0000-0000-0000-000000000000";

/**
 * `servidor` (opcional): cliente con service role, creado DESPUÉS de `requiereRol`. Solo lee el respaldo
 * de la regla del vencimiento (si hay una compensación «no_liquidado» viva del sistema; solo su id): la
 * auxiliar no lee compensaciones (RLS) y con su sesión el respaldo daba «retener» en lugar de «saldo a
 * favor» (revisión de B7-ter T1). B7-ter T2 ([17]): y si la clienta ya eligió lo que nació al vencer
 * (solo causa, estado y pago de esas compensaciones; sale como sí/no). Sin él, se lee con `sb`.
 */
export async function cargarExtrasPedido(
  sb: SupabaseClient,
  pedidoId: string,
  pagoIds: string[],
  servidor?: SupabaseClient | null,
): Promise<ExtrasPedido | null> {
  const pagos = pagoIds.length > 0 ? pagoIds : [NINGUNO];
  const [comprobantes, avisos, bitacora, compensaciones, devoluciones, vencida, sinPena, respaldo, delVencimiento] = await Promise.all([
    sb
      .from("comprobantes")
      .select("id, pago_id, ronda, estado_revision, motivo_rechazo, tipo_rechazo, faltante, recibido, revisado_en, subido_en, origen, mime, archivo_url, nota")
      .in("pago_id", pagos)
      .order("ronda")
      .order("subido_en"),
    sb
      .from("avisos")
      .select("id, tipo, para, creado_en, enviado_en, descartado_en, ultimo_error, rebotado_en, intentos")
      .eq("pedido_id", pedidoId)
      .order("creado_en", { ascending: false })
      .limit(50),
    sb
      .from("auditoria_pedidos")
      .select("id, tabla, accion, creado_en, datos_antes, datos_despues")
      .in("registro_id", [pedidoId, ...pagoIds])
      .order("creado_en", { ascending: false })
      .limit(50),
    sb
      .from("compensaciones")
      .select("id, causa, estado, monto_de_pago, monto_de_saldo, creado_en, bonificacion_supuesto, pago_id")
      .eq("pedido_id", pedidoId)
      .order("creado_en"),
    sb.from("devoluciones").select("estado, pedido_item_ids").eq("pedido_id", pedidoId),
    // Aparte de la lista de avisos (tope de 50): el del vencimiento podría quedar fuera.
    sb.from("avisos").select("regla:datos->>regla").eq("clave_idem", `vencida:${pedidoId}`).maybeSingle(),
    // B5-bis T16 (2): aparte de la bitácora (tope de 50), como lo mira dar_plazo_nuevo_preventa.
    sb.from("auditoria_pedidos").select("id").eq("accion", "SIN_PENA_PREVENTA").in("registro_id", pagos).limit(1),
    // B7-ter T1 (1; [1]): el respaldo de _regla_vencida_aplicada (0047 §9) para cuando mantenimiento_diario
    // ya borró el aviso del vencimiento (180 días): ¿hay renglones que cayeron por no liquidar y una
    // compensación «no_liquidado» viva que eligió el sistema (la regla «saldo a favor»)?
    Promise.all([
      sb.from("pedido_items").select("id").eq("pedido_id", pedidoId).eq("cancelacion_causa", "no_liquidado").limit(1),
      (servidor ?? sb)
        .from("compensaciones")
        .select("id")
        .eq("pedido_id", pedidoId)
        .eq("causa", "no_liquidado")
        .eq("elegido_por", "sistema")
        .not("estado", "in", "(propuesta,cancelada,sin_efecto)")
        .limit(1),
    ]),
    // B7-ter T2 ([17]): lo que nació al vencer y si la clienta ya lo eligió, también con la auxiliar.
    (servidor ?? sb)
      .from("compensaciones")
      .select("causa, estado, pago_id")
      .eq("pedido_id", pedidoId)
      .in("causa", ["no_liquidado", "envio_no_prestado"]),
  ]);
  if (comprobantes.error || avisos.error || bitacora.error || compensaciones.error || devoluciones.error) return null;
  if (vencida.error || sinPena.error || respaldo[0].error || respaldo[1].error || delVencimiento.error) return null;
  const regla = (vencida.data as { regla: string | null } | null)?.regla ?? null;
  return {
    comprobantes: (comprobantes.data ?? []) as ComprobanteDetalle[],
    avisos: (avisos.data ?? []) as AvisoDetalle[],
    bitacora: (bitacora.data ?? []) as EntradaBitacora[],
    compensaciones: (compensaciones.data ?? []) as CompensacionDetalle[],
    devoluciones: (devoluciones.data ?? []) as DevolucionDetalle[],
    reglaVencimiento:
      regla ?? ((respaldo[0].data ?? []).length === 0 ? null : (respaldo[1].data ?? []).length > 0 ? "saldo_a_favor" : "retener"),
    sinPenaPreventa: (sinPena.data ?? []).length > 0,
    yaEligioVencimiento: clientaEligioLoDelVencimiento(
      (delVencimiento.data ?? []) as { causa: string; estado: string; pago_id: string | null }[],
    ),
  };
}

/**
 * La clienta ya eligió lo que nació al vencer la preventa: una compensación «no_liquidado» (o el envío no
 * prestado sin pago, el que nació al vencer) fuera de esperando_eleccion, cancelada y sin_efecto. La misma
 * condición que _revertir_pena_preventa (0049): con ella la pena ya no se quita.
 */
export function clientaEligioLoDelVencimiento(
  compensaciones: { causa: string; estado: string; pago_id: string | null }[],
): boolean {
  return compensaciones.some(
    (k) =>
      (k.causa === "no_liquidado" || (k.causa === "envio_no_prestado" && k.pago_id === null)) &&
      !["esperando_eleccion", "cancelada", "sin_efecto"].includes(k.estado),
  );
}

/**
 * Cuántos enlaces privados tiene el pedido y su último uso. `pedido_accesos` no
 * tiene SELECT para authenticated (3a): se lee con service role DESPUÉS de
 * `requiereRol`, y solo fechas, nunca `token_hash`.
 */
export async function resumirAccesos(
  sbServicio: SupabaseClient | null,
  pedidoId: string,
  ahora: number = Date.now(),
): Promise<ResumenAccesos | null> {
  if (!sbServicio) return null;
  const { data, error } = await sbServicio
    .from("pedido_accesos")
    .select("expira_en, ultimo_uso_en, revocado_en")
    .eq("pedido_id", pedidoId);
  if (error || !data) return null;
  const filas = data as { expira_en: string; ultimo_uso_en: string | null; revocado_en: string | null }[];
  const usos = filas.map((f) => f.ultimo_uso_en).filter((u): u is string => !!u).sort();
  return {
    total: filas.length,
    vigentes: filas.filter((f) => !f.revocado_en && Date.parse(f.expira_en) > ahora).length,
    ultimoUsoEn: usos.at(-1) ?? null,
  };
}

export function estadoAviso(a: AvisoDetalle): string {
  if (a.rebotado_en) return "Rebotó";
  if (a.enviado_en) return "Enviado";
  if (a.descartado_en) return `Descartado · ${a.ultimo_error ?? "sin motivo"}`;
  return a.intentos > 0 ? `Pendiente · ${a.intentos} intento(s)` : "Pendiente";
}

/** Causas cerradas de `cancelar_preventa_renglones` (B4 T13, 0048 §9.2), como las lee la bitácora. */
const CAUSA_PREVENTA_PANEL: Record<string, string> = {
  proveedor: "el proveedor la canceló",
  retraso: "retraso de más de 90 días",
};
/** Causas cerradas de `cancelar_pedido_panel` (B4 T3, 0048 §3), como las lee la bitácora. */
const CAUSA_CANCELACION_PANEL: Record<string, string> = {
  danada_antes_envio: "se dañó o se perdió antes de enviarla",
  error_inventario: "error de inventario",
  paquete_perdido: "la paquetería perdió o dañó el paquete y la clienta eligió cancelar",
  paquete_regreso: "el paquete regresó y la clienta eligió cancelar",
};

// P6 (diseño 17.6): la constancia por mensaje guarda el medio «chat».
const MEDIO_CONSTANCIA: Record<string, string> = {
  whatsapp: "WhatsApp",
  correo: "correo",
  chat: "mensaje en la tienda web",
};
/** En qué momento se canceló solo la preventa (cancelar_solo_preventa_panel, B5-bis T14). */
const MOMENTO_SOLO_PREVENTA: Record<string, string> = {
  comprobante_en_revision: "con el comprobante del saldo en revisión: se registró lo que llegó",
  saldo_aprobado: "con el saldo ya aprobado",
  paquete_regreso: "su paquete en camino o de vuelta",
  antes_del_saldo: "antes del saldo",
};

/** Causas de `dar_plazo_nuevo_preventa` (B5 T8, 0049 §PV-06), como las lee la bitácora. */
const CAUSA_PLAZO_NUEVO: Record<string, string> = {
  falla_nuestra: "falla nuestra",
  fuerza_mayor: "caso fortuito o fuerza mayor",
  // B7-ter T1 (D-d; 0049): «Registrar el pago y compensar» del saldo de un mixto vivo que entró a tiempo.
  saldo_a_tiempo: "el saldo se transfirió a tiempo",
};

/**
 * B5 T8 (B/PV-06; T&C 6.9): ¿el detalle ofrece «Dar plazo nuevo y avisarle»? El mismo criterio que
 * `dar_plazo_nuevo_preventa` (0049 §PV-06), con el saldo más reciente:
 *  - antes de la pena (`conPena: false`): el saldo sigue abierto con su plazo y el pedido en
 *    `preventa_anticipo`;
 *  - después (`conPena: true`): la preventa se canceló por no liquidar (saldo cerrado por
 *    `preventa_vencida` o `mixto_vencido`) o el panel ya lo adjuntó como tardío (pedido cancelado
 *    por la preventa vencida y el saldo reabierto, o registrado y compensado), con un renglón
 *    `no_liquidado`; el vencimiento retuvo lo adelantado (`reglaVencimiento` «retener»; con «saldo a
 *    favor», la de omisión, no hubo pena y la RPC da SIN_PENA, D9); y no se le ofreció ya devolver
 *    lo adelantado (`sinPenaPreventa`: `SIN_PENA_PREVENTA` del saldo, leído aparte de la bitácora en
 *    `cargarExtrasPedido`, B5-bis T16).
 * Revisión de B7-ter T1 (D-d): «tardío» también es el saldo reabierto (o registrado) de un mixto que
 * sigue vivo con lo de existencia y cuya preventa cayó (`preventaCaida`, el `_preventa_caida` que mira la
 * RPC): la falla nuestra o la fuerza mayor siguen valiendo.
 * Si sigue la pieza lo decide la BD.
 */
export function casoPlazoNuevo(
  pedido: {
    estado: string;
    cancelado_origen: string | null;
    pedido_items: {
      es_preventa: boolean;
      cancelacion_causa: string | null;
      cancelado_en?: string | null;
      saldo_monto?: number | string | null;
    }[];
    pagos: {
      concepto: string;
      estado: string;
      creado_en: string;
      vence_en: string | null;
      cerrado_en: string | null;
      cerrado_motivo: string | null;
    }[];
  },
  sinPenaPreventa = false,
  reglaVencimiento: string | null = null,
): { conPena: boolean } | null {
  const saldo = pedido.pagos
    .filter((g) => g.concepto === "saldo")
    .sort((a, b) => Date.parse(b.creado_en) - Date.parse(a.creado_en))[0];
  if (!saldo) return null;
  if (saldo.estado === "pendiente" && !saldo.cerrado_en && saldo.vence_en && pedido.estado === "preventa_anticipo") {
    return { conPena: false };
  }
  const noLiquidado = pedido.pedido_items.some((i) => i.es_preventa && i.cancelacion_causa === "no_liquidado");
  if (!noLiquidado || reglaVencimiento !== "retener" || sinPenaPreventa) {
    return null;
  }
  const vencido =
    saldo.estado === "pendiente" && ["preventa_vencida", "mixto_vencido"].includes(saldo.cerrado_motivo ?? "");
  const tardio =
    ((pedido.estado === "cancelado" && pedido.cancelado_origen === "preventa_vencida") ||
      preventaCaida(pedido)) && // B7-ter T1 (revisión, D-d): o un mixto vivo cuya preventa cayó
    !saldo.cerrado_motivo &&
    (saldo.estado === "aprobado" || (saldo.estado === "pendiente" && !saldo.cerrado_en));
  return vencido || tardio ? { conPena: true } : null;
}

/** Lo que el detalle muestra para el saldo que cerró el vencimiento de la preventa (casoSaldoVencido). */
export interface SaldoVencidoDetalle {
  pagoId: string;
  /** ¿Se ofrecen «Adjuntar comprobante de WhatsApp» y «Lo vi en mi banco»? */
  adjuntar: boolean;
  /** Lo que lee la dueña (arriba de los botones o, sin ellos, por qué no se ofrecen). */
  texto: string;
  /** La fecha de la transferencia decide si se quita la pena: sin ella no se adjunta. */
  pideFecha: boolean;
  /**
   * Revisión 2 de B7-ter T1 (D-d): el saldo caído de un mixto vivo ya reabierto como tardío (su ronda se
   * rechazó). No sale en «Esperando pago»: el detalle no enlaza allá.
   */
  reabierto?: true;
}

const PREGUNTA_SALDO = "¿Te mandó por WhatsApp el comprobante de su saldo?";
/** Revisión 2 de B7-ter T1 (D-d): el saldo caído ya se adjuntó una vez y esa ronda se rechazó. */
const PREGUNTA_OTRO = "¿Te mandó otro comprobante de su saldo?";
const NO_SE_QUITA = "Esta pena ya no se puede quitar desde aquí";
/** B7-ter T1 (D-d): la salida del saldo que entra como tardío con el pedido vivo. */
const COMPENSAR = "en «Comprobantes», «Registrar el pago y compensar» le devuelve lo que transfirió";
const COMPENSAR_MAYUS = "En «Comprobantes», «Registrar el pago y compensar» le devuelve lo que transfirió";

/**
 * B7-bis T5 (T&C 6.9: «si tu pago entró a tiempo, no aplicamos la pena»): el saldo que cerró el
 * vencimiento (`preventa_vencida` o `mixto_vencido`) no sale en «Esperando pago»; el comprobante que la
 * clienta mandó por WhatsApp se adjunta en el detalle. Lo resuelve `adjuntar_comprobante_panel` →
 * `_revertir_pena_preventa` (0049), y aquí se repiten sus condiciones para no ofrecer lo que la BD
 * rechaza: se quita la pena si hubo pena (regla «retener» del aviso `vencida:<pedido>`), el pedido está
 * pagado, cancelado por el vencimiento o enviado/en reparto/entregado con la guía de lo de existencia
 * (n.º 20), queda un renglón `no_liquidado` y la clienta no eligió ya lo que nació al vencer; además la
 * fecha de la transferencia cae dentro de la gracia (la escribe la dueña). Si no, el comprobante entra
 * como tardío: con el pedido cancelado, a «Pagos tardíos»; con un mixto vivo (B7-ter T1, D-d), a «Por
 * revisar», donde «Registrar el pago y compensar» lo devuelve sin cancelar el pedido (y, si fue a
 * tiempo, también lo adelantado: sin pena). Sin un renglón `no_liquidado` no se ofrece y se dice por
 * qué (con la fecha a tiempo la BD no lo acepta; B7-ter T2, [19]). `graciaDias`: `plazos.gracia_liquidar_dias` (null si no se pudo leer: el
 * texto no da la fecha y decide la BD). Revisión 2 de B7-ter T1 (D-d): también el saldo caído de un mixto
 * vivo ya reabierto como tardío cuya ronda se rechazó (`reabierto`): se vuelve a adjuntar con la fecha.
 */
export function casoSaldoVencido(
  pedido: {
    estado: string;
    cancelado_origen: string | null;
    existencia_enviada_en: string | null;
    guia_tracking: string | null;
    guia_existencia: string | null;
    pedido_items: {
      es_preventa: boolean;
      cancelacion_causa: string | null;
      cancelado_en?: string | null;
      saldo_monto?: number | string | null;
    }[];
    pagos: {
      id: string;
      tipo: string;
      concepto: string;
      estado: string;
      creado_en: string;
      vence_en: string | null;
      cerrado_en: string | null;
      cerrado_motivo: string | null;
    }[];
  },
  extras: { reglaVencimiento: string | null; yaEligioVencimiento: boolean },
  graciaDias: number | null,
): SaldoVencidoDetalle | null {
  const saldo = pedido.pagos
    .filter(
      (g) =>
        g.tipo === "transferencia_manual" &&
        g.concepto === "saldo" &&
        g.estado === "pendiente" &&
        !!g.cerrado_en &&
        ["preventa_vencida", "mixto_vencido"].includes(g.cerrado_motivo ?? ""),
    )
    .sort((a, b) => Date.parse(b.creado_en) - Date.parse(a.creado_en))[0];
  // La fecha límite de la BD: (vence_en + gracia) en hora del Centro, la del día.
  const cuandoDe = (g: { vence_en: string | null }) => {
    const limite = g.vence_en && graciaDias !== null ? hoyEnTienda(new Date(masDias(g.vence_en, graciaDias))) : null;
    return limite ? `a más tardar el ${fechaDia(limite)} (fin de su gracia)` : "antes de que acabara su gracia";
  };
  if (!saldo) {
    // Revisión 2 de B7-ter T1 (D-d; T&C 6.9): el saldo caído de un mixto vivo que el panel ya adjuntó
    // (_revertir_pena_preventa lo reabrió como tardío) y cuya ronda se rechazó: rechazar_revision (0047)
    // lo deja pendiente, sin cerrado_en ni motivo y sin plazo nuevo; no sale en «Esperando pago» y el
    // correo le pide su comprobante por WhatsApp. La BD lo acepta otra vez (_comprobantes_antes_insertar,
    // el mismo _preventa_caida); ya abierto, no pasa por la reversa de la pena. Con una ronda en revisión
    // la página no llama aquí.
    const reabierto =
      pedido.estado !== "cancelado" && preventaCaida(pedido)
        ? pedido.pagos
            .filter(
              (g) =>
                g.tipo === "transferencia_manual" && g.concepto === "saldo" && g.estado === "pendiente" && !g.cerrado_en,
            )
            .sort((a, b) => Date.parse(b.creado_en) - Date.parse(a.creado_en))[0]
        : undefined;
    if (!reabierto) return null;
    const dinero =
      extras.reglaVencimiento === "saldo_a_favor"
        ? `No hubo pena que quitar: al vencer, lo adelantado pasó a su saldo a favor. ${COMPENSAR_MAYUS}`
        : `${COMPENSAR_MAYUS} y, si la transferencia entró ${cuandoDe(reabierto)}, también todo lo que adelantó por la preventa: no hay pena`;
    return {
      pagoId: reabierto.id,
      adjuntar: true,
      pideFecha: true,
      reabierto: true,
      texto: `${PREGUNTA_OTRO} Adjúntalo con la fecha de tu estado de cuenta. ${dinero}. El pedido no se cancela.`,
    };
  }
  const cancelado = pedido.estado === "cancelado";
  const enCamino = ["enviado", "en_reparto", "entregado"].includes(pedido.estado);
  const cuando = cuandoDe(saldo);
  const inicio = `${PREGUNTA_SALDO} Adjúntalo con la fecha de tu estado de cuenta: si la transferencia entró ${cuando}, se quita la pena y su preventa sigue`;
  // B7-ter T2 ([17]): calculado con service role (cargarExtrasPedido), también con la auxiliar.
  const eligio = extras.yaEligioVencimiento;
  const noLiquidado = pedido.pedido_items.some((i) => i.es_preventa && i.cancelacion_causa === "no_liquidado");

  // B7-ter T1 (D-d; 0049, T&C 6.9): con el pedido vivo (un mixto con lo de existencia), si la pena no se
  // quita con la preventa de vuelta, la BD reabre el pago como tardío: el comprobante entra y en
  // «Comprobantes» se registra y se compensa sin cancelar el pedido. Si fue a tiempo, no hay pena:
  // también se devuelve todo lo adelantado por la preventa. Antes no se ofrecía (la BD no lo aceptaba).
  if (!cancelado) {
    // Revisión de B7-ter T1: el criterio de _preventa_caida (0047 §9), el de _comprobantes_antes_insertar,
    // por el saldo: otra preventa pagada al 100 % no lo impide; una viva con saldo por pagar, sí.
    if (!preventaCaida(pedido)) {
      // Sin renglón que cayó por no liquidar (o con otra preventa viva por liquidar), la BD tampoco acepta el comprobante.
      return { pagoId: saldo.id, adjuntar: false, pideFecha: false, texto: `${PREGUNTA_SALDO} ${NO_SE_QUITA}. Este saldo ya no acepta comprobante.` };
    }
    const vuelve =
      extras.reglaVencimiento === "retener" &&
      !eligio &&
      (pedido.estado === "pagado" ||
        (enCamino && pedido.existencia_enviada_en !== null && pedido.guia_tracking === pedido.guia_existencia));
    if (vuelve) {
      return { pagoId: saldo.id, adjuntar: true, pideFecha: true, texto: `${inicio}. Si entró después, la pena se queda: ${COMPENSAR}.` };
    }
    const saldoAFavor = extras.reglaVencimiento === "saldo_a_favor";
    const porque = saldoAFavor
      ? "No hubo pena que quitar: al vencer, lo adelantado pasó a su saldo a favor."
      : `Su preventa ya no puede volver${
          eligio
            ? ": la clienta ya eligió cómo recibir lo que le devolvimos al cancelarse su preventa"
            : enCamino
              ? ": lo de existencia ya salió con su propia guía"
              : pedido.estado === "en_preparacion"
                ? ": lo de existencia ya está en preparación para enviarse"
                : ""
        }.`;
    const todo = saldoAFavor ? "" : ` y, si la transferencia entró ${cuando}, también todo lo que adelantó por la preventa: no hay pena`;
    return {
      pagoId: saldo.id,
      adjuntar: true,
      pideFecha: true,
      texto: `${PREGUNTA_SALDO} Adjúntalo con la fecha de tu estado de cuenta. ${porque} ${COMPENSAR_MAYUS}${todo}. El pedido no se cancela.`,
    };
  }

  let razon: string | null = null;
  if (extras.reglaVencimiento !== "retener") {
    razon =
      extras.reglaVencimiento === "saldo_a_favor"
        ? "No hubo pena que quitar: al vencer, lo adelantado pasó a su saldo a favor."
        : `${NO_SE_QUITA}.`;
  } else if (pedido.cancelado_origen !== "preventa_vencida") {
    razon = `${NO_SE_QUITA}: el pedido se canceló por otra causa.`;
  } else if (eligio) {
    razon = `${NO_SE_QUITA}: la clienta ya eligió cómo recibir lo que le devolvimos al cancelarse su preventa.`;
  } else if (!noLiquidado) {
    // Sin renglón que reactivar (B7-ter T2, [19]): con una fecha a tiempo, _revertir_pena_preventa (0049)
    // no tiene qué revertir y regresa null, y la BD no acepta el comprobante; con una fecha tardía o sin
    // fecha sí reabriría el pago como tardío (la fecha se revisa antes que los renglones). Es casi
    // inalcanzable (el vencimiento con pena siempre deja el renglón) y no se sabe qué fecha escribirá la
    // dueña: por prudencia no se ofrece.
    return { pagoId: saldo.id, adjuntar: false, pideFecha: false, texto: `${PREGUNTA_SALDO} ${NO_SE_QUITA}. Este saldo ya no acepta comprobante.` };
  }

  if (razon) {
    return { pagoId: saldo.id, adjuntar: true, pideFecha: false, texto: `${PREGUNTA_SALDO} Adjúntalo: pasa a «Pagos tardíos». ${razon}` };
  }
  return { pagoId: saldo.id, adjuntar: true, pideFecha: true, texto: `${inicio}; si no, pasa a «Pagos tardíos».` };
}

export function resumenBitacora(e: EntradaBitacora): string {
  if (e.accion === "CORREGIR_CORREO") return "Se corrigió el correo";
  // Parte 2 (0052): el antes, el después y el motivo quedan en la fila; aquí basta el resumen.
  if (e.accion === "CORREGIR_ENVIO") return "Corrigió los datos de entrega";
  if (e.accion === "CANCELAR_PANEL") {
    const d = e.datos_despues ?? {};
    const causa = String(d.causa ?? "");
    const nota = d.nota_interna;
    const c = d.constancia as { medio?: string; fecha?: string; nota?: string } | undefined;
    const recibido = Number(d.recibido_sin_registrar ?? 0);
    return [
      `Se canceló desde el panel: ${CAUSA_CANCELACION_PANEL[causa] ?? causa}`,
      typeof nota === "string" && nota ? `Nota interna: ${nota}` : null,
      // Lo que eligió la clienta (D10), con la constancia que se capturó al cancelar.
      c ? `Lo eligió por ${MEDIO_CONSTANCIA[c.medio ?? ""] ?? c.medio} el ${c.fecha}: «${c.nota}»` : null,
      recibido > 0
        ? `Ya había transferido ${pesos(recibido)} de un pago incompleto (se le ofreció devolverlo en la tienda web)`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  // P6 (0054, diseño 17.5): «La clienta canceló» deja su fila con el medio y la nota; antes se perdían.
  if (e.accion === "CANCELAR_POR_CLIENTA") {
    const d = e.datos_despues ?? {};
    const c = d.constancia as { medio?: string; fecha?: string; nota?: string } | undefined;
    const renglones = Array.isArray(d.renglones) ? d.renglones.length : 0;
    return [
      renglones > 0 ? `La clienta canceló solo lo de preventa (${renglones} renglón(es))` : "La clienta canceló",
      c?.fecha
        ? `Avisó por ${MEDIO_CONSTANCIA[c.medio ?? ""] ?? c.medio} el ${fechaHoraPanel(c.fecha)}: «${c.nota}»`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  // B5-bis T14 (T&C 8.2, 8.3 y 7.4): «Cancelar solo la preventa (la clienta lo pidió)», con la constancia.
  if (e.accion === "CANCELAR_SOLO_PREVENTA") {
    const d = e.datos_despues ?? {};
    const c = d.constancia as { medio?: string; fecha?: string; nota?: string } | undefined;
    const momento = MOMENTO_SOLO_PREVENTA[String(d.momento ?? "")];
    return [
      `La clienta pidió cancelar solo la preventa${momento ? ` (${momento})` : ""}`,
      `${Array.isArray(d.renglones) ? d.renglones.length : 0} renglón(es)`,
      c?.fecha
        ? `Avisó por ${MEDIO_CONSTANCIA[c.medio ?? ""] ?? c.medio} el ${fechaHoraPanel(c.fecha)}: «${c.nota}»`
        : null,
      // Revisión de T14 (7.4): la guía del paquete que regresa; la del pedido ya es la de lo de existencia.
      d.guia_regreso ? `Regresa con la guía ${String(d.guia_regreso)}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  // B4 T13 (0048 §9.2): la preventa cancelada desde el panel; la nota interna no le llega a la clienta.
  if (e.accion === "CANCELAR_PREVENTA_PANEL") {
    const d = e.datos_despues ?? {};
    const causa = String(d.causa ?? "");
    const nota = d.nota_interna;
    const renglones = Array.isArray(d.renglones) ? d.renglones.length : 0;
    return [
      `Se canceló la preventa desde el panel: ${CAUSA_PREVENTA_PANEL[causa] ?? causa}`,
      `${renglones} renglón(es)`,
      d.total === true ? "se cayó el pedido entero" : null,
      typeof nota === "string" && nota ? `Nota interna: ${nota}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  // B4 T2 (0048 §2.3): «Paquete por volver», registrado por quien recibió (o no) el paquete.
  if (e.accion === "REGRESO_PAQUETE") {
    const d = e.datos_despues ?? {};
    const que =
      d.volvio === true
        ? `El paquete volvió a la tienda: ${Number(d.piezas ?? 0)} pieza(s) regresaron al inventario`
        : "El paquete no volvió: el inventario no cambió";
    return typeof d.nota === "string" && d.nota ? `${que} · «${d.nota}»` : que;
  }
  // B4-bis T15 (0048 §10.3): aprobar el pago completo anula la devolución de lo que ya había llegado.
  if (e.accion === "ANULAR_RECIBIDO") {
    const lista = e.datos_antes?.compensaciones;
    const comps = (Array.isArray(lista) ? lista : []) as {
      estado?: string;
      monto?: number | string;
    }[];
    const monto = comps.reduce((t, c) => t + Number(c.monto ?? 0), 0);
    const d = e.datos_despues ?? {};
    // B5-bis T16 (3): al revertir la pena (0049, _revertir_pena_preventa) el saldo se vuelve a cobrar.
    const porQue =
      d.revertida === true
        ? `se revirtió la pena${d.plazo_nuevo === true ? " (plazo nuevo)" : ""} y ese dinero vuelve a contar para el saldo`
        : "el pago se completó";
    return [
      `${d.reactivado === true ? "Se reactivó y se anuló" : "Se anuló"} la devolución de ${pesos(monto)} de lo que ya había llegado: ${porQue}`,
      comps.some((c) => c.estado === "por_transferir") ? "Estaba por transferir: no se transfiere" : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  // B5 T8 (0049 §PV-06; T&C 6.9): «Dar plazo nuevo y avisarle», con la nota de la administradora.
  if (e.accion === "PLAZO_NUEVO_PREVENTA" || e.accion === "SIN_PENA_PREVENTA") {
    const d = e.datos_despues ?? {};
    const causa = CAUSA_PLAZO_NUEVO[String(d.causa ?? "")] ?? String(d.causa ?? "");
    const monto = Number(d.monto ?? 0);
    // B5-bis T16 (3): hasta qué fecha es el plazo nuevo.
    const hasta = typeof d.vence_en === "string" && d.vence_en ? ` hasta el ${fechaHoraPanel(d.vence_en)}` : "";
    return [
      e.accion === "PLAZO_NUEVO_PREVENTA"
        ? `Plazo nuevo para pagar el saldo${hasta} (${causa})`
        : `Sin pena (${causa}): ${monto > 0 ? `se le ofreció devolver ${pesos(monto)} de lo adelantado` : "no quedaba nada por devolver"}`,
      d.revertida === true ? "se revirtió la pena y se le volvió a apartar la pieza" : null,
      typeof d.nota === "string" && d.nota ? `Nota: ${d.nota}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  // B7-quater T1 ([3]; 0049): el saldo de una preventa caída llegó a tiempo y no había nada retenido que
  // devolver (regla «saldo a favor»): se le devuelve lo que transfirió, sin «Sin pena».
  if (e.accion === "SALDO_A_TIEMPO_PREVENTA") {
    const d = e.datos_despues ?? {};
    return [
      `El saldo se transfirió a tiempo: se le ofreció devolver ${pesos(Number(d.monto ?? 0))} de lo que transfirió`,
      typeof d.nota === "string" && d.nota ? `Nota: ${d.nota}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (e.tabla === "pedidos" && e.accion === "INSERT") return "Pedido creado";
  if (e.accion === "PEDIR_ENVIO_EXISTENCIA") return "La clienta pidió el envío de lo de existencia";
  // `pedidos` no tiene columna para la paquetería de lo de existencia: solo queda aquí (3d n.º 8).
  if (e.accion === "ENVIAR_EXISTENCIA") {
    return `Lo de existencia salió por ${nombrePaqueteria(e.datos_despues?.paqueteria as string | undefined)} · guía ${e.datos_despues?.guia ?? "—"}`;
  }
  const antes = e.datos_antes?.estado;
  const despues = e.datos_despues?.estado;
  if (typeof antes === "string" && typeof despues === "string" && antes !== despues) {
    return `${e.tabla === "pagos" ? "Pago" : "Pedido"}: ${antes} → ${despues}`;
  }
  return `${e.tabla} · ${e.accion}`;
}

/** Un renglón tal como lo trae `obtenerPedido` (columnas de la 0036, Tarea 8). */
export interface RenglonDetalle {
  id: string;
  producto_nombre: string;
  variante_desc: string | null;
  cantidad: number;
  es_preventa: boolean;
  saldo_monto: number;
  llegada_prometida: string | null;
  llegada_registrada_en: string | null;
  cancelado_en: string | null;
  cancelacion_causa: string | null;
}

export interface ResumenPreventa {
  /** Renglones de preventa, en el orden del pedido. */
  preventa: RenglonDetalle[];
  /** Vivos y sin llegada: los que se registran o cancelan (también con saldo 0, spec §8.4). */
  porLlegar: RenglonDetalle[];
  /** Tiene existencia activa y preventa activa. */
  mixto: boolean;
  /** Alguno por llegar pasó su llegada prometida: la misma regla que MIXTO_NO_ATRASADO (3d). */
  atrasado: boolean;
}

export function resumirPreventa(items: RenglonDetalle[], hoy: string): ResumenPreventa {
  const preventa = items.filter((i) => i.es_preventa);
  const porLlegar = preventa.filter((i) => !i.cancelado_en && !i.llegada_registrada_en);
  return {
    preventa,
    porLlegar,
    mixto: items.some((i) => !i.es_preventa && !i.cancelado_en) && preventa.some((i) => !i.cancelado_en),
    atrasado: porLlegar.some((i) => !!i.llegada_prometida && i.llegada_prometida < hoy),
  };
}

/**
 * Lo que la clienta ya transfirió en pagos sin aprobar cuya ronda se rechazó por «monto
 * incompleto». Por pago, lo que llegó en la ronda vigente de la regla única (`recibidoVigente`:
 * `comprobantes.recibido`, fijado al rechazar; no depende del monto vigente, que una revocación
 * baja). Espejo de `_recibido_sin_registrar` (0048 §10.1): B4 T14 lo suma a R en `_bolsa`, así
 * que cualquier cancelación lo devuelve; `cancelar_pedido_panel` (0048 §3) con esto solo deja
 * cancelar a la administradora.
 */
export function recibidoSinRegistrar(
  pagos: readonly { id: string; monto: number; estado: string }[],
  comprobantes: readonly {
    pago_id: string;
    ronda: number;
    estado_revision: string;
    faltante: number | null;
    recibido?: number | null;
  }[],
): number {
  let total = 0;
  for (const pg of pagos) {
    if (pg.estado === "aprobado") continue;
    total += recibidoVigente(
      comprobantes
        .filter((c) => c.pago_id === pg.id)
        .map((c) => ({ ronda: c.ronda, estado: c.estado_revision, faltante: c.faltante, recibido: c.recibido })),
    );
  }
  return Math.round(total * 100) / 100;
}

/** «AAAA-MM-DD» de hoy en la hora del Centro (la que usa `_crear_cargo_envio_extra`). */
export function hoyCentro(ahora: Date = new Date()): string {
  return hoyEnTienda(ahora);
}
