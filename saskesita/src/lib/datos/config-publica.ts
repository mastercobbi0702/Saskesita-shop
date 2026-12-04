import { cache } from "react";
import { unstable_cache } from "next/cache";
import { crearClientePublico } from "@/lib/supabase/publico";
import {
  REVALIDATE_ESTABLE_S,
  TARIFAS_ENVIO_DEFECTO,
  UMBRAL_ENVIO_GRATIS_DEFECTO,
} from "@/lib/constantes";
import type { Paqueteria } from "@/types/database";

/**
 * Configuración pública de la tienda web: tarifas, umbral de envío gratis,
 * datos bancarios y contacto. Vive aparte de `pedidos.ts` (Sección 6 · E2):
 * así Header, Footer y las páginas públicas no cargan `supabase/server` →
 * `env.ts` → zod (~414 KB) en cada arranque en frío. `pedidos.ts` la reexporta.
 *
 * Se cachea: su RPC `obtener_config_publica` es pública (security definer) e
 * idéntica para todos.
 */
export interface ConfigCheckout {
  /** Tarifa por paquetería, ej. { estafeta: 250, fedex: 300, correos: 100 }. */
  tarifas: Record<Paqueteria, number>;
  /** Monto a partir del cual el envío es gratis. */
  umbralEnvioGratis: number;
  datosBancarios: { banco: string; clabe: string; titular: string } | null;
  contacto: {
    whatsapp?: string;
    email?: string;
    ciudad?: string;
    facebook?: string;
    instagram?: string;
  } | null;
}

/** Configuración pública del checkout (sin caché, uso interno). */
async function obtenerConfigCheckoutImpl(): Promise<ConfigCheckout> {
  // Cliente sin cookies: lo exige `unstable_cache` (no puede leer datos de
  // request) y la RPC `obtener_config_publica` es accesible para `anon`.
  const supabase = crearClientePublico();
  if (!supabase) {
    // Sin env (build sin secretos): valores por defecto, sin reventar el build.
    return {
      tarifas: { ...TARIFAS_ENVIO_DEFECTO },
      umbralEnvioGratis: UMBRAL_ENVIO_GRATIS_DEFECTO,
      datosBancarios: null,
      contacto: null,
    };
  }
  const { data } = await supabase.rpc("obtener_config_publica");
  const c = (data ?? {}) as Record<string, unknown>;

  const tarifas =
    (c.tarifas_envio as Record<Paqueteria, number>) ?? TARIFAS_ENVIO_DEFECTO;
  const umbral =
    (c.umbral_envio_gratis as { monto?: number } | undefined)?.monto ??
    UMBRAL_ENVIO_GRATIS_DEFECTO;

  return {
    tarifas: { ...TARIFAS_ENVIO_DEFECTO, ...tarifas },
    umbralEnvioGratis: umbral,
    datosBancarios:
      (c.datos_bancarios as ConfigCheckout["datosBancarios"]) ?? null,
    contacto: (c.contacto as ConfigCheckout["contacto"]) ?? null,
  };
}

/**
 * Configuración pública (tarifas, umbral, datos bancarios, contacto). Cacheada
 * 1 h entre requests y deduplicada dentro de cada request con `cache()`.
 */
export const obtenerConfigCheckout = cache(
  unstable_cache(obtenerConfigCheckoutImpl, ["config-checkout"], {
    tags: ["config", "config-checkout"],
    revalidate: REVALIDATE_ESTABLE_S,
  }),
);
