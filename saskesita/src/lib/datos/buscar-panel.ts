/**
 * Parte 1 (0051) · El buscador del panel: las filas de buscar_pedidos_panel y buscar_clientas_panel
 * (supabase/migrations/0051_buscador_panel.sql). Las funciones son SECURITY INVOKER y piden el rol: se llaman
 * con la sesión de la dueña o de la auxiliar (el cliente normal de servidor), nunca con service role. Un
 * error de lectura lanza (la página de error del panel): no se confunde con «sin resultados».
 */
import { TOPE_BUSQUEDA } from "@/lib/panel/busqueda";
import { createClient } from "@/lib/supabase/server";
import type { EstadoPedido, MetodoPago } from "@/types/database";

/** Un pedido en /panel/buscar y en la ficha de clienta. */
export interface FilaPedidoPanel {
  id: string;
  numero: string;
  nombreDestinatario: string | null;
  email: string | null;
  telefono: string | null;
  estado: EstadoPedido;
  metodoPago: MetodoPago | null;
  total: number;
  creadoEn: string;
  /** Solo en la ficha: un pedido sin cuenta que coincide por correo o por teléfono. */
  comoInvitada: boolean;
}

/** Una clienta en /panel/buscar. */
export interface FilaClientaPanel {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  creadoEn: string;
  pedidos: number;
}

/** Una fila de buscar_pedidos_panel o de pedidos_de_clienta_panel tal como llega de PostgREST. */
export interface FilaPedidoSql {
  id: string;
  numero: string;
  nombre_destinatario: string | null;
  email: string | null;
  telefono: string | null;
  estado: EstadoPedido;
  metodo_pago: MetodoPago | null;
  total: number | string;
  creado_en: string;
  como_invitada?: boolean | null;
}

interface FilaClientaSql {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  creado_en: string;
  pedidos: number | string;
}

export function filaPedidoPanel(f: FilaPedidoSql): FilaPedidoPanel {
  return {
    id: f.id,
    numero: f.numero,
    nombreDestinatario: f.nombre_destinatario?.trim() || null,
    email: f.email,
    telefono: f.telefono,
    estado: f.estado,
    metodoPago: f.metodo_pago,
    total: Number(f.total),
    creadoEn: f.creado_en,
    comoInvitada: f.como_invitada === true,
  };
}

/** Los pedidos que coinciden con `q` (los más recientes primero, a lo más TOPE_BUSQUEDA). */
export async function buscarPedidosPanel(q: string): Promise<FilaPedidoPanel[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("buscar_pedidos_panel", { p_q: q, p_limite: TOPE_BUSQUEDA });
  if (error) throw new Error(`buscarPedidosPanel: ${error.message}`);
  return ((data ?? []) as FilaPedidoSql[]).map((f) => filaPedidoPanel(f));
}

/** Las clientas que coinciden con `q`, con su número de pedidos (solo la administradora recibe filas). */
export async function buscarClientasPanel(q: string): Promise<FilaClientaPanel[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("buscar_clientas_panel", { p_q: q, p_limite: TOPE_BUSQUEDA });
  if (error) throw new Error(`buscarClientasPanel: ${error.message}`);
  return ((data ?? []) as FilaClientaSql[]).map((f) => ({
    id: f.id,
    nombre: f.nombre?.trim() || null,
    email: f.email,
    telefono: f.telefono,
    creadoEn: f.creado_en,
    pedidos: Number(f.pedidos),
  }));
}
