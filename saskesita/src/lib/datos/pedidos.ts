import { unstable_cache } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { crearClientePublico } from "@/lib/supabase/publico";
import {
  TARIFAS_ENVIO_DEFECTO,
  UMBRAL_ENVIO_GRATIS_DEFECTO,
} from "@/lib/constantes";
import type { EstadoPedido, MetodoPago, Paqueteria } from "@/types/database";

/**
 * Lectura de datos para el flujo de pedido (lado servidor, anon key).
 * Las escrituras viven en `acciones-pedido.ts` (Server Action) y usan las
 * funciones SECURITY DEFINER `crear_pedido` / `obtener_pedido_publico`.
 *
 * Solo `obtenerConfigCheckout` se cachea: su RPC `obtener_config_publica` es
 * pública (security definer) e idéntica para todos. Las lecturas de saldo y de
 * pedido dependen del usuario (RLS / email-secreto) y NO se cachean.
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

/** Configuración pública para el checkout (tarifas, umbral, datos bancarios). Cacheada 60 s. */
export const obtenerConfigCheckout = unstable_cache(
  obtenerConfigCheckoutImpl,
  ["config-checkout"],
  { tags: ["config", "config-checkout"], revalidate: 60 },
);

export interface PedidoPublicoItem {
  producto_nombre: string;
  variante_desc: string | null;
  precio_unitario: number;
  cantidad: number;
  es_preventa: boolean;
  anticipo_monto: number;
  saldo_monto: number;
}

export interface PedidoPublico {
  numero: string;
  estado: EstadoPedido;
  email: string;
  telefono: string | null;
  subtotal: number;
  envio: number;
  total: number;
  metodo_pago: MetodoPago | null;
  paqueteria: Paqueteria | null;
  direccion: {
    nombre_destinatario?: string;
    calle?: string;
    ciudad?: string;
    estado?: string;
    cp?: string;
    telefono?: string | null;
    /** Punto de entrega personal en Acapulco (T&C E); solo contra entrega. */
    punto_entrega?: string | null;
  } | null;
  creado_en: string;
  a_pagar_hoy: number;
  saldo_posterior: number;
  items: PedidoPublicoItem[];
}

/**
 * Suma el saldo a favor disponible del cliente con sesión (0 si no hay sesión
 * o no tiene saldo). El RLS limita la lectura a los saldos propios.
 */
export async function obtenerMiSaldoDisponible(): Promise<number> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("saldos_a_favor")
    .select("monto")
    .eq("estado", "disponible");
  if (!data) return 0;
  return (data as { monto: number }[]).reduce((s, r) => s + Number(r.monto), 0);
}

/**
 * Lee un pedido por número + correo (el correo actúa de secreto: evita
 * que cualquiera adivine pedidos ajenos). Devuelve null si no coincide.
 */
export async function obtenerPedidoPublico(
  numero: string,
  email: string,
): Promise<PedidoPublico | null> {
  if (!numero || !email) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("obtener_pedido_publico", {
    p_numero: numero,
    p_email: email,
  });
  return (data as PedidoPublico | null) ?? null;
}
