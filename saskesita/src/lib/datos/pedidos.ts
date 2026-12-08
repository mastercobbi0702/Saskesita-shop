import { createClient } from "@/lib/supabase/server";
import { tieneCookieDeSesion } from "@/lib/auth/cookie-sesion";
import type { EstadoPedido, MetodoPago, Paqueteria } from "@/types/database";

/**
 * Lectura de datos para el flujo de pedido (lado servidor, anon key).
 * Las escrituras viven en `acciones-pedido.ts` (Server Action) y usan las
 * funciones SECURITY DEFINER `crear_pedido` / `obtener_pedido_publico`.
 *
 * La configuración pública vive en `config-publica.ts` (sin zod, para las
 * rutas públicas) y se reexporta aquí para no cambiar a sus importadores.
 * Las lecturas de saldo y de pedido dependen del usuario (RLS / email-secreto)
 * y NO se cachean.
 */
export {
  obtenerConfigCheckout,
  type ConfigCheckout,
} from "@/lib/datos/config-publica";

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
 * o no tiene saldo). El RLS limita la lectura a los saldos propios. Sin cookie
 * de sesión no se crea cliente ni se consulta la base (Sección 6 · E2).
 */
export async function obtenerMiSaldoDisponible(): Promise<number> {
  if (!(await tieneCookieDeSesion())) return 0;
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
