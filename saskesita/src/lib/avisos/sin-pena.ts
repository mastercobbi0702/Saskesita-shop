import type { SupabaseClient } from "@supabase/supabase-js";

import type { Render } from "./plantillas/componer";

/**
 * B5 T8 (B/PV-06; T&C 6.9, viñeta «No aplicamos esta pena…»): sin pieza para el plazo nuevo,
 * `dar_plazo_nuevo_preventa` (0049) ofrece devolver todo lo adelantado con una compensación
 * «no_liquidado» y marca su aviso `comp_of:<id>` con `datos.sin_pena`. El recordatorio de los 7 y
 * 21 días (`programar_recordatorios`, 0036) solo lleva `compensacion_id`: el trabajador copia la
 * bandera al enviar para que no diga «Tu preventa se canceló porque no se liquidó a tiempo.».
 * Así no cambia el SQL. Si no puede leer el primer aviso lanza: el trabajador lo reintenta.
 * B7-quater T1 ([3]): también copia `saldo_a_tiempo` y `adelantado_en_saldo` (el saldo de una preventa
 * caída que llegó a tiempo, sin nada retenido que devolver; aprobar_revision, 0049).
 */
const MARCAS = ["sin_pena", "saldo_a_tiempo", "adelantado_en_saldo"] as const;

export async function conSinPena(sb: SupabaseClient, render: Render): Promise<Render> {
  const id = (render.datos as { compensacion_id?: unknown } | null)?.compensacion_id;
  if (render.tipo !== "compensacion_recordatorio" || typeof id !== "string") return render;
  if (render.compensaciones[0]?.causa !== "no_liquidado") return render;
  const { data, error } = await sb
    .from("avisos")
    .select(MARCAS.map((m) => `${m}:datos->>${m}`).join(","))
    .eq("clave_idem", `comp_of:${id}`)
    .maybeSingle();
  if (error) throw new Error(`sin_pena_aviso ${error.code ?? "sin_datos"}`);
  const fila = data as Partial<Record<(typeof MARCAS)[number], string | null>> | null;
  const marcas = Object.fromEntries(MARCAS.filter((m) => fila?.[m] === "true").map((m) => [m, true]));
  if (Object.keys(marcas).length === 0) return render;
  return { ...render, datos: { ...render.datos, ...marcas } };
}
