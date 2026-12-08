"use server";

import { createClient } from "@/lib/supabase/server";

/** Resultado de actualizar los datos básicos del cliente. */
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
