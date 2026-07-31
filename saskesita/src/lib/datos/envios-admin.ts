import { createClient } from "@/lib/supabase/server";
import { paginaSegura } from "@/lib/datos/paginacion";
import type {
  EstadoPedido,
  Paqueteria,
  DireccionSnapshot,
} from "@/types/database";

/**
 * Capa de lectura (lado servidor) para la bandeja de Envíos.
 *
 * El admin autenticado lee TODO gracias a las políticas RLS `*_admin_all`
 * (basadas en `es_admin()`), por lo que basta con el cliente normal de servidor
 * (anon key + sesión). Solo lecturas; las escrituras viven en
 * `acciones-envios.ts`.
 *
 * Para el detalle de un pedido se reutiliza `obtenerPedido` de
 * `@/lib/datos/admin` (no se duplica aquí).
 */

/** Estados que entran a la bandeja de envíos (en orden de flujo). */
export const ESTADOS_ENVIO: EstadoPedido[] = [
  "pagado",
  "en_preparacion",
  "enviado",
  "en_reparto",
];

/** Fila resumida de un pedido para la bandeja de envíos. */
export interface FilaEnvio {
  id: string;
  numero: string;
  email: string;
  esInvitado: boolean;
  estado: EstadoPedido;
  total: number;
  paqueteria: Paqueteria | null;
  guiaTracking: string | null;
  destinatario: string | null;
  ciudad: string | null;
  estadoEnvio: string | null;
  numArticulos: number;
  creadoEn: string;
}

interface PedidoEnvioRow {
  id: string;
  numero: string;
  email: string;
  es_invitado: boolean;
  estado: EstadoPedido;
  total: number;
  paqueteria: Paqueteria | null;
  guia_tracking: string | null;
  direccion_envio: DireccionSnapshot | null;
  creado_en: string;
  pedido_items: { cantidad: number }[] | null;
}

const SELECT_ENVIO =
  "id, numero, email, es_invitado, estado, total, paqueteria, guia_tracking, direccion_envio, creado_en, pedido_items(cantidad)";

/**
 * Lista los pedidos en estados de envío (`pagado`/`en_preparacion`/`enviado`/
 * `en_reparto`), más recientes primero. Si se pasa `filtro` (un estado válido
 * de envío) se acota a ese estado; en caso contrario devuelve todos.
 *
 * Paginada vía `pagina` (0-indexada) y `porPagina`. Devuelve las filas de la
 * página y el total de coincidencias (count exact) para la paginación.
 */
export async function listarPedidosEnvio(
  filtro?: EstadoPedido,
  pagina = 0,
  porPagina = 25,
): Promise<{ filas: FilaEnvio[]; total: number }> {
  const supabase = await createClient();

  const desde = paginaSegura(pagina) * porPagina;
  const hasta = desde + porPagina - 1;

  let consulta = supabase
    .from("pedidos")
    .select(SELECT_ENVIO, { count: "exact" })
    .order("creado_en", { ascending: false })
    .range(desde, hasta);

  // El filtro solo aplica si es uno de los estados de envío; de lo contrario,
  // se traen todos los estados de la bandeja con `in`.
  if (filtro && ESTADOS_ENVIO.includes(filtro)) {
    consulta = consulta.eq("estado", filtro);
  } else {
    consulta = consulta.in("estado", ESTADOS_ENVIO);
  }

  const { data, error, count } = await consulta;
  if (error || !data) return { filas: [], total: 0 };

  const filas = (data as unknown as PedidoEnvioRow[]).map((p) => ({
    id: p.id,
    numero: p.numero,
    email: p.email,
    esInvitado: p.es_invitado,
    estado: p.estado,
    total: p.total,
    paqueteria: p.paqueteria,
    guiaTracking: p.guia_tracking,
    destinatario: p.direccion_envio?.nombre_destinatario ?? null,
    ciudad: p.direccion_envio?.ciudad ?? null,
    estadoEnvio: p.direccion_envio?.estado ?? null,
    numArticulos: (p.pedido_items ?? []).reduce((s, i) => s + i.cantidad, 0),
    creadoEn: p.creado_en,
  }));

  return { filas, total: count ?? 0 };
}
