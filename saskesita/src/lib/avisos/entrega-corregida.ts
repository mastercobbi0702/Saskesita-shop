import type { SupabaseClient } from "@supabase/supabase-js";

import type { EntregaCorregida, Render } from "./plantillas/componer";

/**
 * Parte 2 (0052) · «Actualizamos los datos de entrega de tu pedido». La BD congela el `render` sin la
 * dirección (regla de la bandeja de avisos, 0036): el trabajador la agrega al enviar, leyendo con service
 * role la fila CORREGIR_ENVIO de `auditoria_pedidos` que nombra el aviso (`datos.auditoria_id`). Del
 * teléfono solo pasan los últimos 4 dígitos. Si no puede leer la fila, o no es de ese pedido, lanza un
 * error: el trabajador lo marca y lo reintenta, en vez de mandar un correo sin los datos.
 */
export async function conEntregaCorregida(sb: SupabaseClient, render: Render): Promise<Render> {
  if (render.tipo !== "envio_corregido") return render;
  const auditoriaId = (render.datos as { auditoria_id?: unknown } | null)?.auditoria_id;
  if (typeof auditoriaId !== "number" || !render.pedido) throw new Error("entrega_corregida sin_auditoria");
  const { data, error } = await sb
    .from("auditoria_pedidos")
    .select("accion, registro_id, datos_despues")
    .eq("id", auditoriaId);
  if (error || !data) throw new Error(`entrega_corregida ${error?.code ?? "sin_datos"}`);
  const fila = (data as { accion: string; registro_id: string; datos_despues: unknown }[])[0];
  if (!fila || fila.accion !== "CORREGIR_ENVIO" || fila.registro_id !== render.pedido.id)
    throw new Error("entrega_corregida otra_fila");
  const despues = (fila.datos_despues ?? {}) as {
    direccion_envio?: Record<string, unknown> | null;
    telefono?: unknown;
  };
  const dir = despues.direccion_envio ?? {};
  const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const telefono = texto(despues.telefono);
  const entrega: EntregaCorregida = {
    nombre_destinatario: texto(dir.nombre_destinatario) ?? "",
    calle: texto(dir.calle) ?? "",
    ciudad: texto(dir.ciudad) ?? "",
    estado: texto(dir.estado),
    cp: texto(dir.cp) ?? "",
    punto_entrega: texto(dir.punto_entrega),
    telefono_final: telefono ? telefono.slice(-4) : null,
  };
  return { ...render, entrega_corregida: entrega };
}
