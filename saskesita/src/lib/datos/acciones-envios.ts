"use server";

import { updateTag } from "next/cache";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import {
  ESTADOS_CON_FORMULARIO,
  PAQUETERIAS,
  requiereSaldoLiquidado,
  transicionPermitida,
} from "@/lib/envios";
import { mensajeDeError } from "@/lib/errores/codigos";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import type { EstadoPedido, MetodoPago, Paqueteria } from "@/types/database";
import {
  avisarDespues,
  codigoDeError,
  esPersonal,
  fallo,
  resolverRpc,
  type ResultadoPanel,
} from "./resultado-panel";

/**
 * Server Actions de gestión de envíos / estado de pedidos (spec §8.5).
 *
 * El personal escribe directo sobre `pedidos` (política `pedidos_update_personal`) y
 * la BD revisa la matriz (trg_pedidos_escritura_directa). Aquí se valida antes
 * para dar un error amable. Sin correos directos: el trigger 7 (3f) encola
 * `enviado`, `guia_actualizada`, etc., y `avisarDespues` los manda.
 */

export type ResultadoEnvio = { ok: true } | { ok: false; error: string };

const ERROR_SALDO_PREVENTA =
  "No se puede enviar: hay saldo de preventa pendiente de liquidar.";

type Cliente = Awaited<ReturnType<typeof createClient>>;

/** ¿El pedido tiene algún renglón de preventa con saldo pendiente (>0)? */
async function tieneSaldoPreventaPendiente(supabase: Cliente, pedidoId: string): Promise<boolean> {
  const { data } = await supabase
    .from("pedido_items")
    .select("id")
    .eq("pedido_id", pedidoId)
    .eq("es_preventa", true)
    .gt("saldo_monto", 0)
    .limit(1);
  return (data?.length ?? 0) > 0;
}

/** Gestión de envíos: administradora y auxiliar con la cuenta activa. */
async function esPersonalDeEnvios(): Promise<boolean> {
  const admin = await obtenerUsuarioAdmin();
  return !!admin && admin.activo && ["administradora", "auxiliar"].includes(admin.rol);
}

/** Cambia el estado de un pedido dentro de la matriz de logística. */
export async function cambiarEstadoPedidoAction(
  pedidoId: string,
  nuevoEstado: EstadoPedido,
): Promise<ResultadoEnvio> {
  await exigirMismoOrigen();
  if (!(await esPersonalDeEnvios())) return { ok: false, error: "No autorizado." };

  const supabase = await createClient();
  const { data: actual, error: errLectura } = await supabase
    .from("pedidos")
    .select("estado, metodo_pago")
    .eq("id", pedidoId)
    .maybeSingle<{ estado: EstadoPedido; metodo_pago: MetodoPago | null }>();
  if (errLectura || !actual) return { ok: false, error: "No se encontró el pedido." };
  if (actual.estado === nuevoEstado) return { ok: true };

  if (ESTADOS_CON_FORMULARIO.includes(nuevoEstado)) {
    return { ok: false, error: "Para marcarlo como enviado captura la paquetería y la guía." };
  }
  if (!transicionPermitida(actual.estado, nuevoEstado, actual.metodo_pago)) {
    return { ok: false, error: "Cambio de estado no permitido." };
  }
  if (requiereSaldoLiquidado(nuevoEstado) && (await tieneSaldoPreventaPendiente(supabase, pedidoId))) {
    return { ok: false, error: ERROR_SALDO_PREVENTA };
  }

  const { error } = await supabase.from("pedidos").update({ estado: nuevoEstado }).eq("id", pedidoId);
  if (error) return { ok: false, error: mensajeDeError(codigoDeError(error.message)) };

  avisarDespues(pedidoId);
  return { ok: true };
}

/**
 * Guarda paquetería y guía. En pagado o en preparación lo marca `enviado`; en
 * enviado o en reparto solo corrige la guía y el estado no se mueve (§8.5).
 */
export async function guardarEnvioAction(
  pedidoId: string,
  paqueteria: Paqueteria,
  guia: string,
): Promise<ResultadoEnvio> {
  await exigirMismoOrigen();
  if (!(await esPersonalDeEnvios())) return { ok: false, error: "No autorizado." };
  if (!PAQUETERIAS.includes(paqueteria)) return { ok: false, error: "Paquetería no válida." };
  const guiaLimpia = guia.trim();
  if (!guiaLimpia) return { ok: false, error: "Captura el número de guía." };

  const supabase = await createClient();
  const { data: actual } = await supabase
    .from("pedidos")
    .select("estado")
    .eq("id", pedidoId)
    .maybeSingle<{ estado: EstadoPedido }>();
  if (!actual) return { ok: false, error: "No se encontró el pedido." };

  const soloGuia = actual.estado === "enviado" || actual.estado === "en_reparto";
  if (!soloGuia && actual.estado !== "pagado" && actual.estado !== "en_preparacion") {
    return { ok: false, error: "Este pedido todavía no se puede enviar." };
  }
  if (!soloGuia && (await tieneSaldoPreventaPendiente(supabase, pedidoId))) {
    return { ok: false, error: ERROR_SALDO_PREVENTA };
  }

  const cambios = soloGuia
    ? { paqueteria, guia_tracking: guiaLimpia }
    : { paqueteria, guia_tracking: guiaLimpia, estado: "enviado" as const };
  const q = supabase.from("pedidos").update(cambios).eq("id", pedidoId);
  if (soloGuia) {
    // Que el pedido siga en enviado o en reparto al escribir (otra persona pudo entregarlo o cancelarlo).
    const { data, error } = await q.in("estado", ["enviado", "en_reparto"]).select("id");
    if (error) return { ok: false, error: mensajeDeError(codigoDeError(error.message)) };
    if (!data?.length) return { ok: false, error: "El pedido cambió de estado; recarga la página." };
  } else {
    const { error } = await q;
    if (error) return { ok: false, error: mensajeDeError(codigoDeError(error.message)) };
  }

  avisarDespues(pedidoId);
  return { ok: true };
}

/** Lo que responde `registrar_regreso_paquete` (0048 §2.3). */
export type RegresoPaquete = { ok: true; ya_registrado: boolean; volvio?: boolean; piezas?: number };

/** Mismo texto que el formulario de «Paquete por volver». */
const NOTA_REGRESO_INVALIDA = "Escribe qué pasó con el paquete (de 5 a 300 letras).";

/**
 * «Paquete por volver» (B4 T2, D11): un pedido cancelado con el paquete en
 * camino no repone el inventario hasta que alguien registra si volvió. Lo
 * registra quien recibe el paquete: administradora, auxiliar o almacén. Solo si
 * volvieron piezas cambia el stock visible: entonces se invalida la caché (R10).
 */
export async function registrarRegresoPaqueteAction(entrada: {
  pedidoId: string;
  volvio: boolean;
  nota: string;
}): Promise<ResultadoPanel<RegresoPaquete>> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  if (!(await esPersonal(supabase, ["administradora", "auxiliar", "almacen"]))) return fallo("ROL_INSUFICIENTE");
  const nota = (entrada.nota ?? "").trim();
  // Como char_length de la BD: cuenta caracteres, no unidades UTF-16.
  const largo = [...nota].length;
  if (typeof entrada.volvio !== "boolean" || largo < 5 || largo > 300) {
    return { ok: false, codigo: "MOTIVO_INVALIDO", error: NOTA_REGRESO_INVALIDA };
  }
  const r = resolverRpc<RegresoPaquete>(
    await supabase.rpc("registrar_regreso_paquete", {
      p_pedido_id: entrada.pedidoId,
      p_volvio: entrada.volvio,
      p_nota: nota,
    }),
  );
  if (r.ok && (r.datos.piezas ?? 0) > 0) updateTag("productos");
  return r;
}
