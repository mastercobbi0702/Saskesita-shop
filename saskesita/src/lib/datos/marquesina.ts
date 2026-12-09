import { unstable_cache } from "next/cache";
import { REVALIDATE_ESTABLE_S } from "@/lib/constantes";
import { avisosVigentes } from "@/lib/portada/marquesina";
import { crearClientePublico } from "@/lib/supabase/publico";

/**
 * Lectura PÚBLICA de la marquesina (spec panel-hoy §5). Se lee como anónima: la
 * policy `configuracion_select_portada_publica` (0042 §3) abre solo esta clave,
 * igual que 0030 con los legales. `null` = no hay fila o no se pudo leer.
 */
async function leerPortadaImpl(): Promise<unknown> {
  const supabase = crearClientePublico();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.from("configuracion").select("valor").eq("clave", "portada").maybeSingle();
    return error || !data ? null : data.valor;
  } catch {
    return null;
  }
}

const leerPortada = unstable_cache(leerPortadaImpl, ["portada"], {
  tags: ["portada"],
  revalidate: REVALIDATE_ESTABLE_S,
});

/**
 * Avisos vigentes de la marquesina. `null` si la dueña nunca la configuró: la
 * tienda deja sus avisos de siempre. La vigencia se mira al renderizar, fuera de
 * la caché (con ISR, a lo más lo que tarde la página en revalidarse).
 */
export async function obtenerMarquesina(): Promise<string[] | null> {
  const valor = await leerPortada();
  return valor === null ? null : avisosVigentes(valor);
}
