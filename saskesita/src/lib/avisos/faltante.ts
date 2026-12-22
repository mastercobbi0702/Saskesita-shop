import type { SupabaseClient } from "@supabase/supabase-js";

import { faltanteVigente } from "@/lib/mi-pedido/reglas";
import type { Render } from "./plantillas/componer";

/**
 * B3-bis T23 · Los correos que piden pagar un pago (el rechazo y los recordatorios) piden solo lo
 * que falta si un comprobante se rechazó por «monto incompleto», igual que «Mi pedido» y el panel.
 * La BD congela el `render` sin ese dato (`_render_aviso`, 0036): el trabajador lo agrega al
 * enviar, leyendo los comprobantes del pago del aviso con la regla única (`faltanteVigente`).
 * Así no cambia el SQL de la 0047.
 */
// B5 T8: también el plazo nuevo de una preventa y el plazo extendido, que traen los datos para pagar.
const PIDEN_PAGAR = new Set([
  "comprobante_rechazado",
  "recordatorio_pago",
  "recordatorio_liquidar",
  "gracia_liquidar",
  "plazo_extendido",
]);

/**
 * El `render` con `faltante_vigente` si al pago le falta dinero. Si no puede leer los
 * comprobantes lanza un error: el trabajador lo marca y lo reintenta, en vez de mandar un
 * correo que pida el total cuando solo falta una parte.
 */
export async function conFaltante(sb: SupabaseClient, render: Render): Promise<Render> {
  const pagoId = (render.datos as { pago_id?: unknown } | null)?.pago_id;
  if (!PIDEN_PAGAR.has(render.tipo) || typeof pagoId !== "string") return render;
  const { data, error } = await sb
    .from("comprobantes")
    .select("ronda, estado_revision, faltante")
    .eq("pago_id", pagoId);
  if (error || !data) throw new Error(`faltante_comprobantes ${error?.code ?? "sin_datos"}`);
  const filas = data as { ronda: number; estado_revision: string; faltante: number | null }[];
  const faltante = faltanteVigente(filas.map((c) => ({ ronda: c.ronda, estado: c.estado_revision, faltante: c.faltante })));
  return faltante > 0 ? { ...render, faltante_vigente: faltante } : render;
}
