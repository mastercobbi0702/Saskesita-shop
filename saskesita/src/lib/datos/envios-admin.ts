import { createClient } from "@/lib/supabase/server";
import { paginaSegura } from "@/lib/datos/paginacion";
import type {
  DireccionSnapshot,
  EstadoPago,
  EstadoPedido,
  MetodoPago,
  Paqueteria,
} from "@/types/database";

/**
 * Capa de lectura (lado servidor) para la bandeja de Envíos (spec §8.5).
 * Para el detalle de un pedido se reutiliza `obtenerPedido` de `@/lib/datos/admin`.
 */

/** Estados que entran a la bandeja de envíos (en orden de flujo). */
export const ESTADOS_ENVIO: EstadoPedido[] = ["pagado", "en_preparacion", "enviado", "en_reparto"];

/**
 * Un estado de envío, «esperando pago», las contra entregas por cobrar o los enviados sin entregar (los
 * atorados de la cola de «Hoy»: `enviados_sin_entregar_panel`, la misma regla, 0051 §5).
 */
export type FiltroEnvio = EstadoPedido | "esperando_pago" | "contra_entrega" | "sin_entregar";

export const FILTROS_ENVIO: FiltroEnvio[] = [...ESTADOS_ENVIO, "esperando_pago", "contra_entrega", "sin_entregar"];

const ESTADOS_ESPERANDO_PAGO: EstadoPedido[] = ["pendiente_pago", "por_validar"];
const ESTADOS_CONTRA_ENTREGA: EstadoPedido[] = [
  "pendiente_pago",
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
  metodoPago: MetodoPago | null;
  /** Contra entrega con su pago pendiente y abierto (sin `cerrado_en`): muestra «Pagado» / «Entregado y pagado». */
  cobroPendiente: boolean;
  paqueteria: Paqueteria | null;
  guiaTracking: string | null;
  /** Guía de lo de existencia si salió por separado (T14, mixto): ver `notaGuiaExistencia`. */
  guiaExistencia: string | null;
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
  metodo_pago: MetodoPago | null;
  paqueteria: Paqueteria | null;
  guia_tracking: string | null;
  guia_existencia: string | null;
  direccion_envio: DireccionSnapshot | null;
  creado_en: string;
  pedido_items: { cantidad: number }[] | null;
  pagos: { estado: EstadoPago; cerrado_en: string | null }[] | null;
}

const SELECT_ENVIO =
  "id, numero, email, es_invitado, estado, total, metodo_pago, paqueteria, guia_tracking, guia_existencia, direccion_envio, creado_en, pedido_items(cantidad), ";

/**
 * Lista la bandeja (más recientes primero). Sin filtro: los estados de envío.
 * Paginada vía `pagina` (0-indexada) y `porPagina`.
 */
export async function listarPedidosEnvio(
  filtro?: FiltroEnvio,
  pagina = 0,
  porPagina = 25,
): Promise<{ filas: FilaEnvio[]; total: number }> {
  const supabase = await createClient();

  const desde = paginaSegura(pagina) * porPagina;
  const hasta = desde + porPagina - 1;
  const conCobro = filtro === "contra_entrega";

  if (filtro === "sin_entregar") {
    // La base dice cuáles son y en qué orden (del envío más viejo al más reciente); aquí solo se pagina.
    // shortcut: trae todos los atorados (unos cuantos; PostgREST corta en max_rows = 1,000).
    // Si falla (la función no existe porque el SQL no se aplicó, o ROL_INSUFICIENTE), lanza: una lista
    // vacía diría «0 pedido(s)» mientras la tarjeta de «Hoy» cuenta los atorados.
    const { data: atorados, error } = await supabase.rpc("enviados_sin_entregar_panel");
    if (error) throw new Error(`enviados_sin_entregar_panel: ${error.code ?? ""} ${error.message}`);
    if (!atorados) return { filas: [], total: 0 };
    const ids = atorados.slice(desde, hasta + 1).map((a) => a.pedido_id);
    if (ids.length === 0) return { filas: [], total: atorados.length };
    const { data, error: e2 } = await supabase
      .from("pedidos")
      .select(SELECT_ENVIO + "pagos(estado, cerrado_en)")
      .in("id", ids);
    if (e2) throw new Error(`listarPedidosEnvio (sin_entregar): ${e2.code ?? ""} ${e2.message}`);
    if (!data) return { filas: [], total: 0 };
    const porId = new Map((data as unknown as PedidoEnvioRow[]).map((p) => [p.id, p]));
    const filas = ids.flatMap((id) => {
      const p = porId.get(id);
      return p ? [filaEnvio(p)] : [];
    });
    return { filas, total: atorados.length };
  }

  let consulta = supabase
    .from("pedidos")
    .select(SELECT_ENVIO + (conCobro ? "pagos!inner(estado, cerrado_en)" : "pagos(estado, cerrado_en)"), { count: "exact" })
    .order("creado_en", { ascending: false })
    // B7-ter T2 ([35]): el id desempata, como en listarPedidos (los pedidos de la semilla nacen en el
    // mismo instante y uno podía repetirse o faltar entre páginas).
    .order("id", { ascending: false })
    .range(desde, hasta);

  if (filtro === "esperando_pago") {
    consulta = consulta.in("estado", ESTADOS_ESPERANDO_PAGO);
  } else if (conCobro) {
    consulta = consulta
      .eq("metodo_pago", "contra_entrega")
      .in("estado", ESTADOS_CONTRA_ENTREGA)
      .eq("pagos.estado", "pendiente")
      .is("pagos.cerrado_en", null);
  } else if (filtro && ESTADOS_ENVIO.includes(filtro as EstadoPedido)) {
    consulta = consulta.eq("estado", filtro);
  } else {
    consulta = consulta.in("estado", ESTADOS_ENVIO);
  }

  const { data, error, count } = await consulta;
  if (error || !data) return { filas: [], total: 0 };

  return { filas: (data as unknown as PedidoEnvioRow[]).map(filaEnvio), total: count ?? 0 };
}

function filaEnvio(p: PedidoEnvioRow): FilaEnvio {
  return {
    id: p.id,
    numero: p.numero,
    email: p.email,
    esInvitado: p.es_invitado,
    estado: p.estado,
    total: p.total,
    metodoPago: p.metodo_pago,
    cobroPendiente:
      p.metodo_pago === "contra_entrega" && (p.pagos ?? []).some((pg) => pg.estado === "pendiente" && pg.cerrado_en === null),
    paqueteria: p.paqueteria,
    guiaTracking: p.guia_tracking,
    guiaExistencia: p.guia_existencia,
    destinatario: p.direccion_envio?.nombre_destinatario ?? null,
    ciudad: p.direccion_envio?.ciudad ?? null,
    estadoEnvio: p.direccion_envio?.estado ?? null,
    numArticulos: (p.pedido_items ?? []).reduce((s, i) => s + i.cantidad, 0),
    creadoEn: p.creado_en,
  };
}
