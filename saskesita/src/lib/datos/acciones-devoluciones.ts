"use server";

import { revalidateTag } from "next/cache";
import { normalizarNumeroPedido, type TipoDevolucion } from "@/lib/reembolsos/presentacion";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import type { EstadoPedido } from "@/types/database";
import { avisarDespues, esPersonal, fallo, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Server Actions de la pestaña «Devoluciones» (spec pedido confiable §8.2, A.2;
 * decisiones 11 y 17). Las RPC de 3e revisan el rol y encolan los avisos.
 */

export interface PedidoParaDevolucion {
  pedidoId: string;
  numero: string;
  estado: EstadoPedido;
  renglones: { id: string; descripcion: string; cantidad: number }[];
}

// Estas RPC aceptan null en el parámetro; el tipo generado no lo refleja.
const NULO = null as unknown as string;
const SIN_PIEZAS = null as unknown as string[];

/** Paso 1 de «Registrar devolución o reclamación»: el pedido y sus piezas vivas. */
export async function buscarPedidoDevolucionAction(numero: string): Promise<ResultadoPanel<PedidoParaDevolucion>> {
  await exigirMismoOrigen();
  const normal = normalizarNumeroPedido(numero);
  if (!normal) return fallo("PEDIDO_INEXISTENTE");
  const supabase = await createClient();
  if (!(await esPersonal(supabase))) return fallo("ROL_INSUFICIENTE");
  const { data, error } = await supabase
    .from("pedidos")
    .select("id, numero, estado, pedido_items(id, producto_nombre, variante_desc, cantidad, cancelado_en)")
    .eq("numero", normal)
    .maybeSingle<{
      id: string;
      numero: string;
      estado: EstadoPedido;
      pedido_items: {
        id: string;
        producto_nombre: string;
        variante_desc: string | null;
        cantidad: number;
        cancelado_en: string | null;
      }[];
    }>();
  if (error) return fallo("ERROR_DESCONOCIDO");
  if (!data) return fallo("PEDIDO_INEXISTENTE");
  return {
    ok: true,
    datos: {
      pedidoId: data.id,
      numero: data.numero,
      estado: data.estado,
      renglones: (data.pedido_items ?? [])
        .filter((r) => !r.cancelado_en)
        .map((r) => ({
          id: r.id,
          descripcion: [r.producto_nombre, r.variante_desc].filter(Boolean).join(" · "),
          cantidad: Number(r.cantidad),
        })),
    },
  };
}

export async function registrarDevolucionAction(e: {
  pedidoId: string;
  tipo: TipoDevolucion;
  origen: "correo" | "whatsapp";
  avisadoEn: string;
  itemIds: string[] | null;
  nota: string;
}): Promise<ResultadoPanel<string>> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc<string>(
    await supabase.rpc("registrar_devolucion_panel", {
      p_pedido_id: e.pedidoId,
      p_tipo: e.tipo,
      p_origen: e.origen,
      p_avisado_en: e.avisadoEn,
      p_item_ids: e.itemIds && e.itemIds.length > 0 ? e.itemIds : SIN_PIEZAS,
      p_nota: e.nota.trim(),
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/** La clienta entregó la pieza a la paquetería (la guía es opcional, COH-09). */
export async function marcarDevolucionEnviadaAction(e: {
  devolucionId: string;
  pedidoId: string;
  guia: string;
  enviadoEn: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("marcar_devolucion_enviada", {
      p_devolucion_id: e.devolucionId,
      p_guia: e.guia.trim() || NULO,
      p_enviado_en: e.enviadoEn,
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/** «Devolución recibida»; con punto de Acapulco queda «entregada en persona» (decisión 17). */
export async function marcarDevolucionRecibidaAction(e: {
  devolucionId: string;
  pedidoId: string;
  nota: string;
  puntoEntrega: string | null;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("marcar_devolucion_recibida", {
      p_devolucion_id: e.devolucionId,
      p_nota: e.nota.trim(),
      p_punto_entrega: e.puntoEntrega ?? undefined,
    }),
  );
  if (r.ok) {
    // La revocación reingresa la pieza al inventario.
    revalidateTag("productos", "max");
    avisarDespues(e.pedidoId);
  }
  return r;
}

export async function rechazarDevolucionAction(e: {
  devolucionId: string;
  pedidoId: string;
  motivo: "pieza_usada" | "incompleta" | "sin_empaque";
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("rechazar_devolucion", {
      p_devolucion_id: e.devolucionId,
      p_motivo: e.motivo,
      p_nota: e.nota.trim(),
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}
