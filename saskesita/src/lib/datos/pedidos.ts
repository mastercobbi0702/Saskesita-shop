import { createClient } from "@/lib/supabase/server";
import { tieneCookieDeSesion } from "@/lib/auth/cookie-sesion";
import { hoyEnTienda } from "@/lib/checkout/entrega";
import { sumarSaldoVigente, type FilaSaldo } from "@/lib/checkout/saldo";
import { miClienteId } from "@/lib/datos/cuenta";
import type { EstadoPedido, MetodoPago, Paqueteria } from "@/types/database";

/**
 * Lectura de datos para el flujo de pedido (lado servidor, anon key).
 * Las escrituras viven en `acciones-pedido.ts` (Server Action) y usan la
 * función SECURITY DEFINER `crear_pedido`.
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
 * Suma el saldo a favor VIGENTE de la clienta con sesión (0 si no hay sesión,
 * ficha ni saldo): el mismo que aplicaría `crear_pedido` (FX-02; el vencido no
 * se ofrece aunque el cron de las 04:30 aún no lo marque 'expirado'). Filtra
 * por su ficha (`miClienteId`): la RLS deja al personal leer los saldos de
 * todas (0045 §1). Sin cookie de sesión no se crea cliente ni se consulta la
 * base (Sección 6 · E2).
 */
export async function obtenerMiSaldoDisponible(): Promise<number> {
  if (!(await tieneCookieDeSesion())) return 0;
  const id = await miClienteId();
  if (!id) return 0;
  const hoy = hoyEnTienda();
  const supabase = await createClient();
  const { data } = await supabase
    .from("saldos_a_favor")
    .select("monto, estado, expira_en")
    .eq("cliente_id", id)
    .eq("estado", "disponible")
    .gt("monto", 0)
    .or(`expira_en.is.null,expira_en.gte.${hoy}`);
  if (!data) return 0;
  return sumarSaldoVigente(data as FilaSaldo[], hoy);
}
