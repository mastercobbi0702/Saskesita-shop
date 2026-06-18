import "server-only";
import { headers } from "next/headers";

/**
 * Rate limiting de aplicación apoyado en la BD (SEC-6.7).
 *
 * En serverless no hay memoria compartida entre invocaciones, así que el
 * contador vive en Postgres. La RPC `consumir_rate_limit` (migración 0020) hace
 * el conteo atómico por ventana fija y devuelve si la petición está permitida.
 */

/**
 * Tipo laxo: aceptamos cualquier cliente Supabase que exponga `.rpc(...)`. Así
 * sirve tanto el cliente de Server Actions como el de Route Handlers sin atar
 * este helper a una firma concreta de `@supabase/ssr`.
 */
type SupabaseRpc = {
  // El `.rpc()` de @supabase/ssr devuelve un PostgrestFilterBuilder, que es un
  // "thenable" (PromiseLike) y no un Promise completo; por eso usamos PromiseLike
  // para que el cliente real sea asignable sin castear.
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
};

/**
 * Consume una unidad del límite para `clave` y dice si la petición está
 * PERMITIDA (`true`) o si se excedió el límite (`false`).
 *
 * FALLA-ABIERTO: si la RPC devuelve error (BD caída, función ausente, etc.) se
 * devuelve `true` para no bloquear a usuarios legítimos por un fallo nuestro.
 * El rate limit es una defensa en profundidad, no la única barrera.
 *
 * @param max        peticiones permitidas por ventana.
 * @param ventanaSeg tamaño de la ventana en segundos.
 */
export async function dentroDelLimite(
  supabase: SupabaseRpc,
  clave: string,
  max: number,
  ventanaSeg: number,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("consumir_rate_limit", {
    p_clave: clave,
    p_max: max,
    p_ventana_seg: ventanaSeg,
  });

  // Ante cualquier error, fallamos abierto (permitimos) para no romper el flujo.
  if (error) return true;

  return data === true;
}

/**
 * Mejor IP disponible del cliente a partir de las cabeceras del request.
 *
 * Toma el PRIMER valor de `x-forwarded-for` (el cliente original; los proxies
 * van añadiendo a la derecha). Si no hay cabecera, cae a "desconocido" para que
 * la clave del límite siga siendo válida (todos los sin-IP comparten cubeta).
 */
export async function ipDeCabeceras(): Promise<string> {
  const cabeceras = await headers();
  return (
    cabeceras.get("x-forwarded-for")?.split(",")[0]?.trim() || "desconocido"
  );
}
