"use server";

import { crearClientePublico } from "@/lib/supabase/publico";
import { normalizarCorreo } from "@/lib/validacion";

/**
 * Alta pública en la lista de espera de un producto agotado.
 *
 * Los productos de CONTADO sin stock se ocultan del catálogo, así que la
 * demanda de lo agotado era invisible. Esto la captura: el alta real la hace la
 * función SECURITY DEFINER `suscribir_espera_restock` (no se expone INSERT
 * directo a la tabla). Anti-enumeración: nunca revela si el correo ya estaba
 * registrado; siempre responde igual.
 */

export interface ResultadoEspera {
  ok?: boolean;
  error?: string;
}

export async function avisarmeCuandoVuelvaAction(
  _prev: ResultadoEspera,
  formData: FormData,
): Promise<ResultadoEspera> {
  const varianteId = String(formData.get("varianteId") ?? "").trim();
  const email = normalizarCorreo(String(formData.get("correo") ?? ""));

  if (!varianteId) return { error: "No pudimos identificar el producto." };
  if (!email) return { error: "Escribe un correo válido." };

  const supabase = crearClientePublico();
  if (!supabase) {
    return { error: "El aviso no está disponible en este momento." };
  }

  const { data, error } = await supabase.rpc("suscribir_espera_restock", {
    p_variante_id: varianteId,
    p_email: email,
  });

  if (error) return { error: "No pudimos registrarte, intenta de nuevo." };
  if (data === "invalido") return { error: "Escribe un correo válido." };
  if (data === "no_disponible") {
    return { error: "Ese producto ya no está disponible." };
  }

  return { ok: true };
}
