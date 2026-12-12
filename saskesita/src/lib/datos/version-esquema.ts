import { unstable_cache } from "next/cache";
import { crearClientePublico } from "@/lib/supabase/publico";

/**
 * Esquema mínimo de la tienda web de la fase 3 (0036). Si M1 de la fase 7a se
 * aplica antes en producción, la fase 3 se recorre a 0037 y este número sube
 * (mapa §4.3).
 */
export const ESQUEMA_MINIMO = 36;

async function leerVersionEsquema(): Promise<number> {
  const supabase = crearClientePublico();
  if (!supabase) return 0;
  const { data, error } = await supabase.rpc("version_esquema");
  // Se lanza para que unstable_cache NO guarde el fallo: un corte de red de un
  // segundo no debe dejar la tienda «en mantenimiento» 60 s. El llamador lo
  // trata como 0. Antes de la 0036 la función no existe y también lanza.
  if (error) throw new Error(`version_esquema: ${error.message}`);
  return Number(data ?? 0);
}

/** `version_esquema()` en caché de 60 s (spec §3.8). Lanza si la BD no responde o no la tiene. */
export const versionEsquema = unstable_cache(leerVersionEsquema, ["version-esquema"], {
  revalidate: 60,
});
