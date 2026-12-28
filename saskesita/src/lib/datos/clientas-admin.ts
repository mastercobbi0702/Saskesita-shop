/**
 * Parte 1 (0051) · La ficha de una clienta en el panel (/panel/clientes/[id]): sus datos; su saldo a favor
 * vigente y sus puntos, con las mismas lecturas que «Mi cuenta» (cuenta_puntos, y saldos_a_favor sumados con
 * sumarSaldoVigente); sus direcciones guardadas, y sus pedidos (pedidos_de_clienta_panel: los de su cuenta y
 * los de invitada con su correo o su teléfono). Estas tablas solo las lee la administradora (RLS de la 0045).
 * Un error de lectura lanza: en el panel, un saldo de $0.00 o 0 puntos falsos son peores que la página de error.
 */
import { hoyEnTienda } from "@/lib/checkout/entrega";
import { esSaldoVigente, sumarSaldoVigente } from "@/lib/checkout/saldo";
import { createClient } from "@/lib/supabase/server";
import type { DireccionRow } from "@/types/database";
import { filaPedidoPanel, type FilaPedidoPanel, type FilaPedidoSql } from "./buscar-panel";

export interface FichaClienta {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  proveedorLogin: string | null;
  creadoEn: string;
  puntos: number;
  /** El saldo a favor que puede usar hoy (el mismo criterio que crear_pedido y «Mi cuenta»). */
  saldoVigente: number;
  /** Los saldos vigentes, el que vence primero arriba; los que no caducan al final. */
  saldos: { monto: number; expiraEn: string | null }[];
  /** La principal primero. */
  direcciones: DireccionRow[];
}

function porVencimiento(a: { expiraEn: string | null }, b: { expiraEn: string | null }): number {
  if (a.expiraEn === b.expiraEn) return 0;
  if (a.expiraEn === null) return 1;
  if (b.expiraEn === null) return -1;
  return a.expiraEn < b.expiraEn ? -1 : 1;
}

/** La ficha de la clienta `id`; null si no existe (o si el id no es un uuid). */
export async function obtenerFichaClienta(id: string): Promise<FichaClienta | null> {
  const supabase = await createClient();
  const { data: c, error } = await supabase
    .from("clientes")
    .select("id, nombre, email, telefono, proveedor_login, creado_en")
    .eq("id", id)
    .maybeSingle();
  // Un id mal escrito en la URL (uuid inválido, 22P02) tampoco existe; otro error no es «no existe».
  if (error?.code === "22P02") return null;
  if (error) throw new Error(`obtenerFichaClienta: ${error.message}`);
  if (!c) return null;

  const [puntos, saldos, direcciones] = await Promise.all([
    supabase.from("cuenta_puntos").select("puntos").eq("cliente_id", id).maybeSingle(),
    supabase.from("saldos_a_favor").select("monto, estado, expira_en").eq("cliente_id", id),
    supabase.from("direcciones").select("*").eq("cliente_id", id),
  ]);
  for (const r of [puntos, saldos, direcciones]) {
    if (r.error) throw new Error(`obtenerFichaClienta: ${r.error.message}`);
  }

  const hoy = hoyEnTienda();
  const filasSaldo = saldos.data ?? [];
  return {
    id: c.id,
    nombre: c.nombre?.trim() || null,
    email: c.email,
    telefono: c.telefono,
    proveedorLogin: c.proveedor_login,
    creadoEn: c.creado_en,
    puntos: puntos.data?.puntos ?? 0,
    saldoVigente: sumarSaldoVigente(filasSaldo, hoy),
    saldos: filasSaldo
      .filter((s) => esSaldoVigente(s, hoy))
      .map((s) => ({ monto: Number(s.monto), expiraEn: s.expira_en }))
      .sort(porVencimiento),
    direcciones: [...((direcciones.data ?? []) as DireccionRow[])].sort(
      (a, b) => Number(b.es_principal) - Number(a.es_principal) || a.creado_en.localeCompare(b.creado_en),
    ),
  };
}

/** Los pedidos de la ficha: los de su cuenta y los de invitada con su correo o su teléfono. */
export async function pedidosDeClientaPanel(id: string): Promise<FilaPedidoPanel[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pedidos_de_clienta_panel", { p_cliente_id: id });
  if (error) throw new Error(`pedidosDeClientaPanel: ${error.message}`);
  return ((data ?? []) as FilaPedidoSql[]).map((f) => filaPedidoPanel(f));
}
