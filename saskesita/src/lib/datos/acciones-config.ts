"use server";

import { revalidateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { obtenerUsuarioAdmin } from "@/lib/auth/roles";

/**
 * Server Actions de la sección de Configuración del panel.
 *
 * Guardan valores en la tabla `configuracion` (clave/valor jsonb). Solo la
 * administradora puede escribir: se valida con `obtenerUsuarioAdmin()` y la
 * política RLS `configuracion_admin_all` (basada en `es_admin()`) refuerza el
 * control del lado de la base de datos.
 */

export type ResultadoConfig =
  | { ok: true }
  | { ok: false; error: string };

/** Claves de configuración que esta acción acepta editar. */
const CLAVES_PERMITIDAS = new Set<string>([
  "tarifas_envio",
  "umbral_envio_gratis",
  "datos_bancarios",
  "contacto",
  "textos_legales",
]);

/**
 * Guarda (upsert) el valor jsonb de una clave de configuración.
 *
 * `valorJson` es la forma ya validada por el formulario (objeto plano). Se
 * envía como jsonb a Supabase. Si la clave no existe se inserta; si existe se
 * actualiza, vía `upsert` sobre la PK `clave`.
 */
export async function guardarConfigAction(
  clave: string,
  valorJson: unknown,
): Promise<ResultadoConfig> {
  // Validación de permisos del lado del servidor.
  const admin = await obtenerUsuarioAdmin();
  if (!admin || !admin.activo || admin.rol !== "administradora") {
    return { ok: false, error: "No tienes permiso para esta acción." };
  }

  if (!CLAVES_PERMITIDAS.has(clave)) {
    return { ok: false, error: "Clave de configuración no válida." };
  }

  const supabase = await createClient();

  // Upsert sobre la PK `clave`: inserta si no existe, actualiza si ya está.
  const { error } = await supabase
    .from("configuracion")
    .upsert({ clave, valor: valorJson }, { onConflict: "clave" });

  if (error) {
    return { ok: false, error: "No se pudo guardar la configuración." };
  }

  // La config (envío, datos bancarios, contacto) está cacheada vía
  // obtenerConfigCheckout (tag "config"); invalidamos para que el cambio
  // aplique de inmediato en el checkout y la tienda.
  revalidateTag("config", "max");
  return { ok: true };
}
