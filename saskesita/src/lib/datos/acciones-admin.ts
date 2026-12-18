"use server";

import { updateTag } from "next/cache";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import { avisarDespues, esPersonal, fallo, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Server Actions del panel: contra entrega e inventario.
 *
 * La revisión de comprobantes vive en `acciones-revision.ts` (validarPagoAction
 * se sustituyó por aprobar/rechazar/cerrar, spec §3.8). Ninguna manda correo
 * directo: las RPC encolan sus avisos y `avisarDespues` los manda.
 */

export type ResultadoAjuste =
  | { ok: true; stock: number }
  | { ok: false; codigo: string; error: string };

/**
 * Motivos de un ajuste manual (enum `motivo_movimiento`, sin `venta_web`, que
 * solo mueve el cobro). La 0048 exige el signo: `reabasto` suma; `merma` y
 * `venta_bazar` restan; `ajuste` va para los dos lados.
 */
export type MotivoAjuste = "reabasto" | "merma" | "ajuste" | "venta_bazar";

/**
 * VARIANTE_INEXISTENTE en el panel: el texto general de codigos.ts es el del carrito de
 * la clienta. Aquí la variante se borró del producto mientras la pantalla estaba abierta.
 */
const VARIANTE_BORRADA = "Esta variante ya no existe (se borró del producto). Recarga la página.";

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
    updateTag("productos");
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
    updateTag("productos");
    avisarDespues(pedidoId);
  }
  return r;
}

/**
 * Ajusta el stock de una variante en `delta` y deja el movimiento en la
 * bitácora con la nota (0048 §2). La RPC no recorta: STOCK_INSUFICIENTE,
 * STOCK_APARTADO y DELTA_INVALIDO llegan con su mensaje. La pantalla es de la
 * administradora y el almacén (D14); la RPC sigue abierta a todo el personal
 * porque la llegada de preventas la usa la auxiliar.
 */
export async function ajustarInventarioAction(
  varianteId: string,
  delta: number,
  motivo: MotivoAjuste = "ajuste",
  nota?: string,
): Promise<ResultadoAjuste> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  if (!(await esPersonal(supabase, ["administradora", "almacen"]))) return fallo("ROL_INSUFICIENTE");
  const r = resolverRpc<{ stock_actual: number }>(
    await supabase.rpc("ajustar_inventario", {
      p_variante_id: varianteId,
      p_delta: delta,
      p_motivo: motivo,
      p_nota: nota ?? undefined,
    }),
  );
  if (!r.ok) return r.codigo === "VARIANTE_INEXISTENTE" ? { ...r, error: VARIANTE_BORRADA } : r;
  // El ajuste cambia el stock visible en la tienda; invalidamos su caché.
  updateTag("productos");
  return { ok: true, stock: r.datos.stock_actual };
}
