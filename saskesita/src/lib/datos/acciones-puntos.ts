"use server";

import { createClient } from "@/lib/supabase/server";

/** Resultado del canje de puntos por saldo a favor. */
export type ResultadoCanje =
  | { ok: true; puntosRestantes: number; saldoGenerado: number }
  | { ok: false; error: string };

/**
 * Canjea `puntos` por saldo a favor (1 punto = $1) vía la función SQL
 * `canjear_puntos`. Traduce los códigos de error de Postgres a mensajes
 * en español aptos para mostrar al cliente.
 */
export async function canjearPuntosAction(
  puntos: number,
): Promise<ResultadoCanje> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("canjear_puntos", {
    p_puntos: puntos,
  });
  if (error) {
    const code = (error.message ?? "").match(/[A-Z_]{4,}/)?.[0] ?? "";
    const M: Record<string, string> = {
      PUNTOS_INSUFICIENTES: "No tienes puntos suficientes.",
      PUNTOS_INVALIDOS: "Cantidad de puntos inválida.",
      NO_AUTENTICADO: "Inicia sesión para canjear.",
      SIN_CLIENTE: "No encontramos tu cuenta.",
    };
    return {
      ok: false,
      error: M[code] ?? "No se pudo canjear. Inténtalo de nuevo.",
    };
  }
  const d = data as { puntos_restantes: number; saldo_generado: number };
  return {
    ok: true,
    puntosRestantes: d.puntos_restantes,
    saldoGenerado: d.saldo_generado,
  };
}
