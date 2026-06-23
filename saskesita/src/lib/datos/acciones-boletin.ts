"use server";

import { crearClientePublico } from "@/lib/supabase/publico";

/**
 * Alta pública en el boletín (newsletter). El formulario vive en el pie del
 * sitio; el alta real la hace la función SECURITY DEFINER `suscribir_boletin`
 * (no se expone INSERT directo a la tabla). Best-effort y anti-enumeración:
 * nunca revela si el correo ya estaba suscrito.
 */

export interface ResultadoBoletin {
  ok?: boolean;
  error?: string;
}

const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function suscribirBoletinAction(
  _prev: ResultadoBoletin,
  formData: FormData,
): Promise<ResultadoBoletin> {
  const email = String(formData.get("correo") ?? "")
    .trim()
    .toLowerCase();

  if (!REGEX_EMAIL.test(email)) {
    return { error: "Escribe un correo válido." };
  }

  const supabase = crearClientePublico();
  if (!supabase) {
    return { error: "El boletín no está disponible en este momento." };
  }

  const { data, error } = await supabase.rpc("suscribir_boletin", {
    p_email: email,
  });

  if (error) {
    return { error: "No pudimos suscribirte, intenta de nuevo." };
  }
  if (data === "invalido") {
    return { error: "Escribe un correo válido." };
  }

  return { ok: true };
}
