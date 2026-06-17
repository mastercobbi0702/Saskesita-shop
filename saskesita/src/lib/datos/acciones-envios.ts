"use server";

import { createClient } from "@/lib/supabase/server";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import {
  PAQUETERIAS,
  requiereSaldoLiquidado,
  transicionPermitida,
} from "@/lib/envios";
import { correoActivo, enviarCorreo } from "@/lib/correo/resend";
import { correoPedidoEnviado } from "@/lib/correo/plantillas";
import type { EstadoPedido, Paqueteria } from "@/types/database";

/**
 * Mensaje de error cuando un pedido de preventa intenta salir (prepararse o
 * enviarse) con saldo aún sin liquidar.
 */
const ERROR_SALDO_PREVENTA =
  "No se puede enviar: hay saldo de preventa pendiente de liquidar.";

/**
 * ¿El pedido tiene algún renglón de preventa con saldo pendiente (>0)?
 * Se usa para bloquear el avance a `en_preparacion`/`enviado` antes de cobrar
 * el saldo de la preventa.
 */
async function tieneSaldoPreventaPendiente(
  supabase: Awaited<ReturnType<typeof createClient>>,
  pedidoId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("pedido_items")
    .select("id")
    .eq("pedido_id", pedidoId)
    .eq("es_preventa", true)
    .gt("saldo_monto", 0)
    .limit(1);
  return (data?.length ?? 0) > 0;
}

/**
 * Server Actions de gestión de envíos / estado de pedidos.
 *
 * El admin escribe directamente sobre `pedidos` apoyándose en la política RLS
 * `pedidos_admin_all` (no se usa la service_role). Aun así validamos primero
 * que el usuario sea personal administrativo activo, como defensa en
 * profundidad y para devolver un error amable. Las constantes/helpers de
 * estados viven en `@/lib/envios` (un archivo "use server" solo exporta async).
 *
 * Tras un éxito, el cliente debe llamar a `router.refresh()`.
 */

export type ResultadoEnvio = { ok: true } | { ok: false; error: string };

/**
 * Cambia el estado de un pedido, validando que la transición esté permitida
 * según el estado actual leído de la base de datos.
 */
export async function cambiarEstadoPedidoAction(
  pedidoId: string,
  nuevoEstado: EstadoPedido,
): Promise<ResultadoEnvio> {
  // Gestión de envíos: la abren administradora y auxiliar (cuenta activa).
  const admin = await obtenerUsuarioAdmin();
  if (
    !admin ||
    !admin.activo ||
    !["administradora", "auxiliar"].includes(admin.rol)
  ) {
    return { ok: false, error: "No autorizado." };
  }

  const supabase = await createClient();

  // Leemos el estado actual para validar la transición del lado servidor.
  const { data: actual, error: errLectura } = await supabase
    .from("pedidos")
    .select("estado")
    .eq("id", pedidoId)
    .maybeSingle<{ estado: EstadoPedido }>();

  if (errLectura || !actual) {
    return { ok: false, error: "No se encontró el pedido." };
  }

  if (actual.estado === nuevoEstado) {
    return { ok: true };
  }

  if (!transicionPermitida(actual.estado, nuevoEstado)) {
    return { ok: false, error: "Cambio de estado no permitido." };
  }

  // No dejar salir mercancía de preventa sin que el saldo esté liquidado.
  if (
    requiereSaldoLiquidado(nuevoEstado) &&
    (await tieneSaldoPreventaPendiente(supabase, pedidoId))
  ) {
    return { ok: false, error: ERROR_SALDO_PREVENTA };
  }

  const { error } = await supabase
    .from("pedidos")
    .update({ estado: nuevoEstado })
    .eq("id", pedidoId);

  if (error) {
    return { ok: false, error: "No se pudo cambiar el estado del pedido." };
  }

  return { ok: true };
}

/**
 * Guarda la paquetería y el número de guía de un pedido y lo marca como
 * `enviado`. La guía es texto libre (la genera la paquetería).
 */
export async function guardarEnvioAction(
  pedidoId: string,
  paqueteria: Paqueteria,
  guia: string,
): Promise<ResultadoEnvio> {
  // Gestión de envíos: la abren administradora y auxiliar (cuenta activa).
  const admin = await obtenerUsuarioAdmin();
  if (
    !admin ||
    !admin.activo ||
    !["administradora", "auxiliar"].includes(admin.rol)
  ) {
    return { ok: false, error: "No autorizado." };
  }

  if (!PAQUETERIAS.includes(paqueteria)) {
    return { ok: false, error: "Paquetería no válida." };
  }

  const guiaLimpia = guia.trim();
  if (!guiaLimpia) {
    return { ok: false, error: "Captura el número de guía." };
  }

  const supabase = await createClient();

  // No marcar como enviado un pedido de preventa con saldo pendiente.
  if (await tieneSaldoPreventaPendiente(supabase, pedidoId)) {
    return { ok: false, error: ERROR_SALDO_PREVENTA };
  }

  const { error } = await supabase
    .from("pedidos")
    .update({
      paqueteria,
      guia_tracking: guiaLimpia,
      estado: "enviado" satisfies EstadoPedido,
    })
    .eq("id", pedidoId);

  if (error) {
    return { ok: false, error: "No se pudo guardar el envío." };
  }

  // Avisar al cliente que su pedido va en camino (best-effort).
  try {
    if (correoActivo()) {
      const { data } = await supabase
        .from("pedidos")
        .select("numero, email")
        .eq("id", pedidoId)
        .maybeSingle<{ numero: string; email: string }>();
      if (data?.email) {
        const { asunto, html } = correoPedidoEnviado(
          data.numero,
          paqueteria,
          guiaLimpia,
        );
        await enviarCorreo({ para: data.email, asunto, html });
      }
    }
  } catch {
    /* el correo es opcional */
  }

  return { ok: true };
}
