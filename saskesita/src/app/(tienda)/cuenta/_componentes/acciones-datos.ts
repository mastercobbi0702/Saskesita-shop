"use server";

import { createClient } from "@/lib/supabase/server";
import { miClienteId } from "@/lib/datos/cuenta";

/** Resultado de las acciones de Mis datos (guardar datos y quitar una dirección). */
export type ResultadoDatos = { ok: true } | { ok: false; error: string };

/**
 * Actualiza el nombre y teléfono del cliente autenticado.
 * RLS limita el UPDATE a la fila del propio cliente, por eso no filtramos
 * por id; usamos un filtro no-op (`auth_user_id` no nulo) válido para el WHERE.
 */
export async function actualizarMisDatosAction(
  nombre: string,
  telefono: string,
): Promise<ResultadoDatos> {
  const nombreLimpio = nombre.trim();
  if (!nombreLimpio) {
    return { ok: false, error: "El nombre no puede quedar vacío." };
  }
  const telLimpio = telefono.trim();

  const supabase = await createClient();

  // Obtenemos al usuario para acotar el UPDATE a su propia ficha.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return { ok: false, error: "Inicia sesión para editar tus datos." };

  const { error } = await supabase
    .from("clientes")
    .update({ nombre: nombreLimpio, telefono: telLimpio || null })
    .eq("auth_user_id", user.id);

  if (error) {
    return {
      ok: false,
      error: "No se pudieron guardar tus datos. Inténtalo de nuevo.",
    };
  }
  return { ok: true };
}

/**
 * «Quitar» en Mis direcciones: borra una dirección guardada de la clienta con
 * sesión. Con su sesión (RLS `direcciones_delete_propias`, 0002) y, además,
 * filtrado por su propia ficha: la administradora lee las direcciones de todas
 * (0045 §1c) y aquí solo se toca lo suyo.
 */
export async function quitarMiDireccion(id: string): Promise<ResultadoDatos> {
  const clienteId = await miClienteId();
  if (!clienteId) return { ok: false, error: "Inicia sesión para continuar." };
  const fallo = { ok: false, error: "No se pudo quitar la dirección. Inténtalo de nuevo." } as const;
  if (typeof id !== "string" || !id) return fallo;

  const supabase = await createClient();
  const { error } = await supabase
    .from("direcciones")
    .delete()
    .eq("id", id)
    .eq("cliente_id", clienteId);
  return error ? fallo : { ok: true };
}
