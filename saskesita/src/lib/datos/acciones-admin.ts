"use server";

import { revalidateTag } from "next/cache";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import { avisarDespues, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Server Actions del panel: contra entrega e inventario.
 *
 * La revisión de comprobantes vive en `acciones-revision.ts` (validarPagoAction
 * se sustituyó por aprobar/rechazar/cerrar, spec §3.8). Ninguna manda correo
 * directo: las RPC encolan sus avisos y `avisarDespues` los manda.
 */

export type ResultadoAjuste =
  | { ok: true; stock: number }
  | { ok: false; error: string };

/** Motivos válidos para un ajuste manual de inventario (enum `motivo_movimiento`). */
export type MotivoAjuste = "reabasto" | "merma" | "ajuste";

/**
 * «Pagado» de un pedido contra entrega (T7). La RPC de 3b hace
 * `registrar_pago_efectivo` y responde ESTADO_NO_COBRABLE si ya no se puede.
 */
export async function registrarPagoEfectivoAction(pedidoId: string): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("registrar_pago_contra_entrega", { p_pedido_id: pedidoId }),
  );
  if (r.ok) {
    revalidateTag("productos", "max");
    avisarDespues(pedidoId);
  }
  return r;
}

/**
 * «Entregado y pagado» (T7b, T17 tardío y T19 de legado): cobra y entrega en
 * una sola operación; un solo correo, `entregado_contra_entrega`.
 */
export async function entregarContraEntregaAction(pedidoId: string): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(await supabase.rpc("entregar_contra_entrega", { p_pedido_id: pedidoId }));
  if (r.ok) {
    revalidateTag("productos", "max");
    avisarDespues(pedidoId);
  }
  return r;
}

/**
 * Ajusta el stock de una variante en `delta` (positivo o negativo) y registra
 * el movimiento. `motivo` debe pertenecer al enum (`reabasto`/`merma`/`ajuste`).
 */
export async function ajustarInventarioAction(
  varianteId: string,
  delta: number,
  motivo: MotivoAjuste = "ajuste",
  nota?: string,
): Promise<ResultadoAjuste> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ajustar_inventario", {
    p_variante_id: varianteId,
    p_delta: delta,
    p_motivo: motivo,
    p_nota: nota ?? undefined,
  });
  if (error) {
    return { ok: false, error: "No se pudo ajustar el inventario." };
  }
  // El ajuste cambia el stock visible en la tienda; invalidamos su caché.
  revalidateTag("productos", "max");
  return { ok: true, stock: (data as { stock_actual: number }).stock_actual };
}
