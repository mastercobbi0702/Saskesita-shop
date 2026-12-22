import type { SupabaseClient } from "@supabase/supabase-js";
import type { ConceptoPago, EstadoPedido, MetodoPago } from "@/types/database";
import { paginaSegura } from "./paginacion";

/**
 * Cargadores de «Comprobantes» (spec pedido confiable §8.1). Reciben el cliente
 * con la sesión de quien mira: las vistas de 3b filtran por rol, así que
 * almacén y las clientas ven 0 filas (Archivados no: ver cargarArchivados). Distinguen ERROR (`{ok:false}`) de VACÍO
 * (`{ok:true, filas:[]}`): el panel viejo devolvía [] ante un error (admin.ts:294).
 */

export const POR_PAGINA_COMPROBANTES = 20;

export type Pestana = "por-revisar" | "tardios" | "esperando" | "archivados";

export const PESTANAS: { clave: Pestana; etiqueta: string }[] = [
  { clave: "por-revisar", etiqueta: "Por revisar" },
  { clave: "tardios", etiqueta: "Pagos tardíos" },
  { clave: "esperando", etiqueta: "Esperando pago" },
  { clave: "archivados", etiqueta: "Archivados" },
];

export function pestanaDe(valor?: string): Pestana {
  return PESTANAS.find((p) => p.clave === valor)?.clave ?? "por-revisar";
}

export interface ComprobanteRonda {
  id: string;
  subido_en: string;
  origen: string;
  mime: string | null;
  archivo_url: string | null;
  nota: string | null;
}

export interface RondaPrevia {
  ronda: number;
  motivo_rechazo: string | null;
  tipo_rechazo: string | null;
  revisado_en: string | null;
  /** Lo que faltó en un rechazo de «monto incompleto» (null en los demás; B3-bis T23). */
  faltante: number | null;
}

/** Lo común a las tarjetas de Por revisar, Pagos tardíos y Esperando pago. */
export interface ContactoFila {
  pago_id: string;
  pedido_id: string;
  numero: string;
  email: string;
  telefono: string | null;
  destinatario: string | null;
  es_invitado: boolean;
  pedido_estado: EstadoPedido;
  total: number;
  concepto: ConceptoPago;
  monto: number;
  vence_en: string | null;
  rondas_rechazadas: number;
  previas: RondaPrevia[];
}

export interface FilaRonda extends ContactoFila {
  cancelado_origen: string | null;
  cancelado_en: string | null;
  motivo_cancelacion: string | null;
  cerrado_en: string | null;
  ronda: number;
  comprobantes: ComprobanteRonda[];
  ronda_desde: string;
  adjunto_panel: boolean;
  mismo_sha_otro_pedido: boolean;
  la_clienta_cancelo: boolean;
  /** Solo en Pagos tardíos (3b): pasó `tardio_dias` desde la cancelación. null si falta la clave. */
  fuera_de_ventana: boolean | null;
}

export interface FilaEsperando extends ContactoFila {
  metodo_pago: MetodoPago | null;
  tipo: MetodoPago;
  recordatorio_en: string | null;
  esperando_aviso: boolean;
  ultimo_rechazo: string | null;
  /** La marca «Me escribió a tiempo» (0047, D3): hora del mensaje de la clienta. null sin marca. */
  clienta_escribio_en: string | null;
  /** La clienta ya no puede subir otro comprobante: 3 rondas rechazadas u 8 comprobantes (0047). */
  sin_subida: boolean;
}

export interface FilaArchivada {
  id: string;
  pago_id: string;
  ronda: number;
  estado_revision: "aceptado" | "rechazado" | "archivado" | "sustituido";
  motivo_rechazo: string | null;
  revisado_en: string | null;
  subido_en: string;
  origen: string;
  mime: string | null;
  archivo_url: string | null;
  nota: string | null;
  pagos: { concepto: ConceptoPago; monto: number; pedido_id: string; pedidos: { numero: string } };
}

export type Carga<T> = { ok: true; filas: T[]; total: number } | { ok: false };

const COLUMNAS_RONDA =
  "pago_id, pedido_id, numero, email, telefono, destinatario, es_invitado, pedido_estado, total, " +
  "cancelado_origen, cancelado_en, motivo_cancelacion, concepto, monto, vence_en, cerrado_en, ronda, " +
  "comprobantes, ronda_desde, adjunto_panel, rondas_rechazadas, mismo_sha_otro_pedido";

const COLUMNAS_ESPERANDO =
  "pago_id, pedido_id, numero, email, telefono, destinatario, es_invitado, pedido_estado, total, " +
  "metodo_pago, tipo, concepto, monto, vence_en, recordatorio_en, esperando_aviso, ultimo_rechazo, rondas_rechazadas, " +
  "clienta_escribio_en, sin_subida";

function rango(pagina: number): [number, number] {
  const desde = paginaSegura(pagina) * POR_PAGINA_COMPROBANTES;
  return [desde, desde + POR_PAGINA_COMPROBANTES - 1];
}

/** Rondas rechazadas de cada pago (el «historial con motivos» de la tarjeta). */
async function rondasPrevias(
  sb: SupabaseClient,
  pagoIds: string[],
): Promise<Map<string, RondaPrevia[]> | null> {
  const mapa = new Map<string, RondaPrevia[]>();
  if (pagoIds.length === 0) return mapa;
  const { data, error } = await sb
    .from("comprobantes")
    .select("pago_id, ronda, motivo_rechazo, tipo_rechazo, revisado_en, faltante")
    .in("pago_id", pagoIds)
    .eq("estado_revision", "rechazado")
    .order("ronda");
  if (error || !data) return null;
  for (const c of data as (RondaPrevia & { pago_id: string })[]) {
    const lista = mapa.get(c.pago_id) ?? [];
    if (!lista.some((p) => p.ronda === c.ronda)) {
      lista.push({
        ronda: c.ronda,
        motivo_rechazo: c.motivo_rechazo,
        tipo_rechazo: c.tipo_rechazo,
        revisado_en: c.revisado_en,
        faltante: c.faltante,
      });
    }
    mapa.set(c.pago_id, lista);
  }
  return mapa;
}

/** Por revisar (de la ronda más vieja a la más nueva) o Pagos tardíos. */
export async function cargarRondas(
  sb: SupabaseClient,
  pestana: "por-revisar" | "tardios",
  pagina = 0,
  pedidoId?: string,
): Promise<Carga<FilaRonda>> {
  const tardios = pestana === "tardios";
  const [desde, hasta] = rango(pagina);
  let consulta = sb
    .from(tardios ? "v_pagos_tardios" : "v_revisiones_por_revisar")
    .select(tardios ? `${COLUMNAS_RONDA}, la_clienta_cancelo, fuera_de_ventana` : COLUMNAS_RONDA, {
      count: "exact",
    })
    .order("ronda_desde", { ascending: true })
    .order("pago_id")
    .range(desde, hasta);
  if (pedidoId) consulta = consulta.eq("pedido_id", pedidoId);
  const { data, error, count } = await consulta;
  if (error || !data) return { ok: false };
  const filas = data as unknown as (Omit<FilaRonda, "previas" | "la_clienta_cancelo" | "fuera_de_ventana"> & {
    la_clienta_cancelo?: boolean;
    fuera_de_ventana?: boolean | null;
  })[];
  const previas = await rondasPrevias(sb, filas.map((f) => f.pago_id));
  if (!previas) return { ok: false };
  return {
    ok: true,
    total: count ?? 0,
    filas: filas.map((f) => ({
      ...f,
      la_clienta_cancelo: f.la_clienta_cancelo ?? false,
      fuera_de_ventana: f.fuera_de_ventana ?? null,
      previas: previas.get(f.pago_id) ?? [],
    })),
  };
}

/**
 * B4-bis T15 (0048 §10.3): por pago, el reembolso «por transferir» de lo que ya llegó de él
 * (compensación «pago_incompleto»). Aprobar ese pago lo anula y el dinero pasa al pedido: la
 * tarjeta lo advierte antes. `compensaciones` solo la ve la administradora (RLS), así que la página
 * pasa el cliente de servicio después de `requiereRol`. Sin él o con error, un mapa vacío: la
 * tienda igual recibe «no lo transfieras» al aprobar (tienda_reembolso_por_transferir).
 */
export async function reembolsosPorAnular(
  sbServicio: SupabaseClient | null,
  pagoIds: string[],
): Promise<Map<string, number>> {
  const mapa = new Map<string, number>();
  if (!sbServicio || pagoIds.length === 0) return mapa;
  const { data, error } = await sbServicio
    .from("compensaciones")
    .select("pago_id, monto_transferir, monto_de_pago")
    .in("pago_id", pagoIds)
    .eq("causa", "pago_incompleto")
    .eq("estado", "por_transferir");
  if (error || !data) return mapa;
  for (const k of data as { pago_id: string; monto_transferir: number | string | null; monto_de_pago: number | string }[]) {
    const monto = Number(k.monto_transferir ?? k.monto_de_pago);
    mapa.set(k.pago_id, Math.round(((mapa.get(k.pago_id) ?? 0) + monto) * 100) / 100);
  }
  return mapa;
}

/**
 * B4-bis T18b (0048 §10.3; T&C 8.3): ¿la clienta ya tiene piezas en la mano o en camino? Es la guarda
 * de `aprobar_revision` con «registrar y compensar» y el pedido abierto (PEDIDO_ESTADO_NO_VALIDABLE):
 * el pedido va en camino o ya se entregó, o salió lo de existencia de un mixto y algún renglón de
 * existencia sigue vivo. Con eso, la tarjeta no ofrece «Registrar el pago y compensar».
 */
export function existenciaFuera(p: {
  estado: string;
  existencia_enviada_en: string | null;
  pedido_items: { es_preventa: boolean; cancelado_en: string | null }[] | null;
}): boolean {
  return (
    ["enviado", "en_reparto", "entregado"].includes(p.estado) ||
    (p.existencia_enviada_en !== null && (p.pedido_items ?? []).some((i) => !i.es_preventa && i.cancelado_en === null))
  );
}

/**
 * B4-bis T18b: los pedidos de estas rondas que cumplen `existenciaFuera`. Con el cliente de servicio
 * (como `reembolsosPorAnular`, después de `requiereRol`). Sin él o con error, vacío: la BD igual
 * rechaza «registrar y compensar» con PEDIDO_ESTADO_NO_VALIDABLE.
 */
export async function pedidosConExistenciaFuera(
  sbServicio: SupabaseClient | null,
  pedidoIds: string[],
): Promise<Set<string>> {
  const fuera = new Set<string>();
  if (!sbServicio || pedidoIds.length === 0) return fuera;
  const { data, error } = await sbServicio
    .from("pedidos")
    .select("id, estado, existencia_enviada_en, pedido_items(es_preventa, cancelado_en)")
    .in("id", [...new Set(pedidoIds)]);
  if (error || !data) return fuera;
  for (const p of data as unknown as (Parameters<typeof existenciaFuera>[0] & { id: string })[]) {
    if (existenciaFuera(p)) fuera.add(p.id);
  }
  return fuera;
}

/**
 * B7-ter T1 (D-d; 0049, T&C 6.9): ¿la preventa de este pedido ya se canceló por no liquidarse y el
 * pedido sigue vivo con lo de existencia? El criterio de `_preventa_caida` (0047 §9), el de
 * `aprobar_revision` para el saldo que `_revertir_pena_preventa` reabrió como tardío: algún renglón de
 * preventa `no_liquidado` y ninguna preventa viva con saldo por pagar (con el pedido cancelado, la ronda
 * está en «Pagos tardíos»). Revisión: se mide por el saldo; otra preventa del mismo mixto pagada al
 * 100 % sigue viva tras el vencimiento, sin saldo, y no lo impide.
 */
export function preventaCaida(p: {
  estado: string;
  pedido_items:
    | {
        es_preventa: boolean;
        cancelado_en?: string | null;
        cancelacion_causa: string | null;
        saldo_monto?: number | string | null;
      }[]
    | null;
}): boolean {
  const items = p.pedido_items ?? [];
  return (
    p.estado !== "cancelado" &&
    items.some((i) => i.es_preventa && i.cancelacion_causa === "no_liquidado") &&
    !items.some((i) => i.es_preventa && !i.cancelado_en && Number(i.saldo_monto ?? 0) > 0)
  );
}

/**
 * B7-ter T1 (D-d): los pedidos de estas rondas que cumplen `preventaCaida` (como `pedidosConExistenciaFuera`).
 * B7-quater T1 ([3]): con cada uno, si lo adelantado ya está en su saldo a favor (la regla «saldo a favor»: el
 * sistema lo abonó al vencer con una compensación `no_liquidado` viva, el respaldo de
 * `_regla_vencida_aplicada`, 0047). Así «Registrar el pago y compensar» no dice que también se le devuelve.
 */
export async function pedidosConPreventaCaida(
  sbServicio: SupabaseClient | null,
  pedidoIds: string[],
): Promise<Map<string, boolean>> {
  const caidos = new Map<string, boolean>();
  if (!sbServicio || pedidoIds.length === 0) return caidos;
  const { data, error } = await sbServicio
    .from("pedidos")
    .select(
      "id, estado, pedido_items(es_preventa, cancelado_en, cancelacion_causa, saldo_monto), compensaciones(causa, elegido_por, estado)",
    )
    .in("id", [...new Set(pedidoIds)]);
  if (error || !data) return caidos;
  type Fila = Parameters<typeof preventaCaida>[0] & {
    id: string;
    compensaciones: { causa: string; elegido_por: string | null; estado: string }[] | null;
  };
  for (const p of data as unknown as Fila[]) {
    if (!preventaCaida(p)) continue;
    caidos.set(
      p.id,
      (p.compensaciones ?? []).some(
        (k) =>
          k.causa === "no_liquidado" &&
          k.elegido_por === "sistema" &&
          !["propuesta", "cancelada", "sin_efecto"].includes(k.estado),
      ),
    );
  }
  return caidos;
}

/** Esperando pago: primero lo que espera aviso (sin plazo) y luego lo que vence antes. */
export async function cargarEsperando(
  sb: SupabaseClient,
  pagina = 0,
  pedidoId?: string,
): Promise<Carga<FilaEsperando>> {
  const [desde, hasta] = rango(pagina);
  let consulta = sb
    .from("v_pagos_esperando")
    .select(COLUMNAS_ESPERANDO, { count: "exact" })
    .order("vence_en", { ascending: true, nullsFirst: true })
    .order("pago_id")
    .range(desde, hasta);
  if (pedidoId) consulta = consulta.eq("pedido_id", pedidoId);
  const { data, error, count } = await consulta;
  if (error || !data) return { ok: false };
  const filas = data as unknown as Omit<FilaEsperando, "previas">[];
  const previas = await rondasPrevias(sb, filas.map((f) => f.pago_id));
  if (!previas) return { ok: false };
  return {
    ok: true,
    total: count ?? 0,
    filas: filas.map((f) => ({ ...f, previas: previas.get(f.pago_id) ?? [] })),
  };
}

/**
 * Archivados: todo comprobante ya revisado (aceptado, rechazado, archivado o sustituido).
 * Lee `comprobantes` directo, cuya RLS deja ver a todo el personal (almacén incluido) y a
 * cada clienta lo suyo: quien llama debe exigir el rol administradora o auxiliar.
 */
export async function cargarArchivados(
  sb: SupabaseClient,
  pagina = 0,
  pedidoId?: string,
): Promise<Carga<FilaArchivada>> {
  const [desde, hasta] = rango(pagina);
  let consulta = sb
    .from("comprobantes")
    .select(
      "id, pago_id, ronda, estado_revision, motivo_rechazo, revisado_en, subido_en, origen, mime, archivo_url, nota, " +
        "pagos!inner(concepto, monto, pedido_id, pedidos!inner(numero))",
      { count: "exact" },
    )
    .neq("estado_revision", "en_revision")
    .order("revisado_en", { ascending: false, nullsFirst: false })
    .order("id")
    .range(desde, hasta);
  if (pedidoId) consulta = consulta.eq("pagos.pedido_id", pedidoId);
  const { data, error, count } = await consulta;
  if (error || !data) return { ok: false };
  return { ok: true, total: count ?? 0, filas: data as unknown as FilaArchivada[] };
}
