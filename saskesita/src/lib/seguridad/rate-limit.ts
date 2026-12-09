import "server-only";
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";
import { capturarError } from "@/lib/observabilidad";
import { crearClienteAdmin } from "@/lib/supabase/admin";

/**
 * Rate limiting de aplicación apoyado en la BD (SEC-6.7).
 *
 * En serverless no hay memoria compartida entre invocaciones, así que el
 * contador vive en Postgres. La RPC `consumir_rate_limit` (migración 0020) hace
 * el conteo atómico por ventana fija y devuelve si la petición está permitida.
 */

/**
 * Consume una unidad del límite para `clave` y dice si la petición está
 * PERMITIDA (`true`) o si se excedió el límite (`false`).
 *
 * C-018: FALLA-CERRADO. Si la RPC devuelve error (BD caída, función ausente,
 * etc.) se devuelve `false` (bloquea) y se ALERTA. La misma BD sostiene la
 * operación que este límite protege (crear_pedido, login…): si el rate limit no
 * puede evaluarse, esa operación tampoco es de fiar, y fallar abierto convertía
 * el único freno del checkout en una barrera evadible con solo tirar la RPC.
 *
 * @param max        peticiones permitidas por ventana.
 * @param ventanaSeg tamaño de la ventana en segundos.
 */
export async function dentroDelLimite(
  supabase: SupabaseClient<Database>,
  clave: string,
  max: number,
  ventanaSeg: number,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("consumir_rate_limit", {
    p_clave: clave,
    p_max: max,
    p_ventana_seg: ventanaSeg,
  });

  // Ante cualquier error, fallamos CERRADO (bloqueamos) y alertamos: un rate
  // limit que no se puede evaluar no debe abrir la puerta.
  if (error) {
    capturarError("seguridad.rate_limit.fallo", error, { clave });
    return false;
  }

  return data === true;
}

/**
 * IP del cliente CONFIABLE a partir de las cabeceras del request.
 *
 * C-017: NO se puede tomar el primer valor de `x-forwarded-for`: ese extremo lo
 * pone el cliente y es falsificable (un bot manda `X-Forwarded-For: <IP random>`
 * y evade el rate-limit rotando el valor). El proxy de confianza (Vercel) añade
 * SU valor a la DERECHA y además expone la IP real del conector en `x-real-ip`.
 * Preferimos `x-real-ip`; si no está, tomamos el ÚLTIMO segmento de
 * `x-forwarded-for` (el que puso el proxy más cercano, no el cliente).
 */
export async function ipDeCabeceras(): Promise<string> {
  const cabeceras = await headers();

  const real = cabeceras.get("x-real-ip")?.trim();
  if (real) return real;

  const xff = cabeceras.get("x-forwarded-for");
  if (xff) {
    const partes = xff
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    // El último es el añadido por el proxy de confianza, no por el cliente.
    if (partes.length > 0) return partes[partes.length - 1];
  }

  return "desconocido";
}

/**
 * Límite por IP de las rutas y acciones de la fase 3 (spec §3.8): usa service
 * role (no depende de los grants de anon) y FALLA CERRADO si no hay clave o si
 * la RPC falla. Clave: `<prefijo>:<ip>`.
 */
export async function limitePorIp(
  prefijo: string,
  max: number,
  ventanaSeg: number,
): Promise<boolean> {
  const admin = crearClienteAdmin();
  if (!admin) {
    capturarError(
      "seguridad.rate_limit.sin_clave",
      new Error("falta SUPABASE_SERVICE_ROLE_KEY"),
      { prefijo },
    );
    return false;
  }
  return dentroDelLimite(admin, `${prefijo}:${await ipDeCabeceras()}`, max, ventanaSeg);
}
