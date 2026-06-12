"use server";

import { createClient } from "@/lib/supabase/server";

/**
 * Server Action para registrar el comprobante de un pago.
 *
 * Inserta en `comprobantes(pago_id, archivo_url)` con el cliente NORMAL de
 * servidor (sesión + anon key): la política RLS `comprobantes_insert_propios`
 * (0002) permite el insert solo si el pago pertenece a un pedido del cliente
 * autenticado. La SUBIDA del archivo al bucket privado `comprobantes` la hace
 * el componente cliente; aquí solo se guarda la referencia (`archivo_url`).
 */

export type ResultadoAccion =
  | { ok: true }
  | { ok: false; error: string };

export async function registrarComprobanteAction(
  pagoId: string,
  archivoUrl: string,
): Promise<ResultadoAccion> {
  if (!archivoUrl) {
    return { ok: false, error: "Falta la referencia del comprobante." };
  }

  const supabase = await createClient();

  const { error } = await supabase
    .from("comprobantes")
    .insert({ pago_id: pagoId, archivo_url: archivoUrl });
  if (error) {
    return { ok: false, error: "No se pudo registrar el comprobante." };
  }

  return { ok: true };
}
