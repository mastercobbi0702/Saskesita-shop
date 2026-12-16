import type { SupabaseClient } from "@supabase/supabase-js";
import type { TareasHoy } from "@/lib/hoy/tareas";
import { capturarError } from "@/lib/observabilidad";

export type LecturaHoy = { ok: true; tareas: TareasHoy } | { ok: false };

/** Una sola ida a la base (spec panel-hoy §1): `tareas_hoy()` revisa el rol adentro. */
export async function leerTareasHoy(sb: SupabaseClient): Promise<LecturaHoy> {
  const { data, error } = await sb.rpc("tareas_hoy");
  if (error || !data) {
    capturarError("panel.hoy", error ?? new Error("tareas_hoy sin datos"));
    return { ok: false };
  }
  return { ok: true, tareas: data as unknown as TareasHoy };
}
