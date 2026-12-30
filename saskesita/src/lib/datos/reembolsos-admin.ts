import type { SupabaseClient } from "@supabase/supabase-js";
import type { Carga } from "@/lib/datos/comprobantes-admin";
import { paginaSegura } from "@/lib/datos/paginacion";
import {
  bpDe,
  opcionesDevolucion,
  recibirCancelaElPedido,
  piezasAReponer,
  valorPiezasDevueltas,
  type CausaCompensacion,
  type RondaDePago,
  type EstadoCompensacion,
  type OpcionCompensacion,
  type TipoDevolucion,
} from "@/lib/reembolsos/presentacion";
import type { DireccionSnapshot, EstadoPedido, MetodoPago, Paqueteria } from "@/types/database";

/**
 * Cargadores de «Reembolsos y créditos» (spec pedido confiable §8.2). Reciben el
 * cliente con la sesión de quien mira: la RLS de 0036 deja las compensaciones y
 * las CLABE solo a la administradora. Distinguen ERROR (`{ok:false}`) de VACÍO.
 * La CLABE completa nunca sale de aquí: solo sus últimos 4 dígitos.
 */

export const POR_PAGINA_REEMBOLSOS = 20;

export type PestanaReembolsos =
  | "por-transferir" | "esperando-eleccion" | "propuestas" | "creditos-pendientes"
  | "por-atender" | "sistema-anterior" | "devoluciones" | "historial";

export type PestanaCompensaciones = Extract<
  PestanaReembolsos,
  "por-transferir" | "esperando-eleccion" | "propuestas" | "creditos-pendientes" | "historial"
>;

export const PESTANAS_REEMBOLSOS: { clave: PestanaReembolsos; etiqueta: string }[] = [
  { clave: "por-transferir", etiqueta: "Por transferir" },
  { clave: "esperando-eleccion", etiqueta: "Esperando elección" },
  { clave: "propuestas", etiqueta: "Propuestas de retraso" },
  { clave: "creditos-pendientes", etiqueta: "Saldo a favor pendiente de cuenta" },
  { clave: "por-atender", etiqueta: "Por atender" },
  { clave: "sistema-anterior", etiqueta: "Por confirmar (sistema anterior)" },
  { clave: "devoluciones", etiqueta: "Devoluciones" },
  { clave: "historial", etiqueta: "Historial" },
];

export function pestanaReembolsosDe(valor?: string): PestanaReembolsos {
  return PESTANAS_REEMBOLSOS.find((p) => p.clave === valor)?.clave ?? "por-transferir";
}

export interface PedidoResumen {
  id: string;
  numero: string;
  email: string;
  telefono: string | null;
  nombre: string | null;
  metodo_pago: MetodoPago | null;
  estado: EstadoPedido;
  /** D12: campo calculado de 3b; con "mercadopago" el panel propone devolver por Mercado Pago, sin CLABE. */
  reembolso_por: "transferencia" | "mercadopago";
}

interface PedidoCrudo {
  id: string;
  numero: string;
  email: string;
  telefono: string | null;
  direccion_envio: DireccionSnapshot | null;
  metodo_pago: MetodoPago | null;
  estado: EstadoPedido;
  reembolso_por?: "transferencia" | "mercadopago" | null;
}

// reembolso_por: campo calculado de PostgREST (3b, D12).
const PEDIDO = "id, numero, email, telefono, direccion_envio, metodo_pago, estado, reembolso_por";

function pedidoDe(p: PedidoCrudo): PedidoResumen {
  return {
    id: p.id,
    numero: p.numero,
    email: p.email,
    telefono: p.telefono ?? p.direccion_envio?.telefono ?? null,
    nombre: p.direccion_envio?.nombre_destinatario ?? null,
    metodo_pago: p.metodo_pago,
    estado: p.estado,
    reembolso_por: p.reembolso_por === "mercadopago" ? "mercadopago" : "transferencia",
  };
}

/** PostgREST devuelve un 1:1 como objeto o como arreglo según detecte la relación. */
function uno<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export interface FilaCompensacion {
  id: string;
  pedido: PedidoResumen;
  causa: CausaCompensacion;
  estado: EstadoCompensacion;
  opciones: OpcionCompensacion[];
  opcion_elegida: OpcionCompensacion | null;
  medio_devolucion: "transferencia" | "efectivo" | "mercadopago" | null;
  monto_de_pago: number;
  monto_de_saldo: number;
  monto_bonificacion: number;
  monto_transferir: number | null;
  monto_credito: number | null;
  bono_pct: number;
  elegido_en: string | null;
  elegido_por: string | null;
  /** P6 (diseño 17.6): el medio de la constancia con que la tienda registró la elección (`constancia->>medio`). */
  medio_constancia?: string | null;
  disponible_desde: string | null;
  transferir_antes_de: string | null;
  transferido_en: string | null;
  referencia: string | null;
  tiene_comprobante: boolean;
  propuesta_en: string | null;
  reclamado_en: string | null;
  punto_entrega: string | null;
  entregado_efectivo_en: string | null;
  nota: string | null;
  creado_en: string;
  cuenta: { clabe_ultimos4: string | null; titular: string | null; banco: string | null } | null;
  /**
   * B5-bis T16 (5): en «Propuestas», los productos de sus renglones, para enlazar a su preventa
   * (`/panel/preventas/<id>`); vacío en las demás pestañas o si la variante ya no existe.
   */
  productos: { id: string; nombre: string }[];
}

interface CompensacionCruda {
  id: string;
  causa: CausaCompensacion;
  estado: EstadoCompensacion;
  opciones: OpcionCompensacion[];
  opcion_elegida: OpcionCompensacion | null;
  medio_devolucion: "transferencia" | "efectivo" | "mercadopago" | null;
  monto_de_pago: number | string;
  monto_de_saldo: number | string;
  monto_bonificacion: number | string;
  monto_transferir: number | string | null;
  monto_credito: number | string | null;
  bono_pct: number | string;
  elegido_en: string | null;
  elegido_por: string | null;
  /** P6 (diseño 17.6): el medio de la constancia con que la tienda registró la elección (`constancia->>medio`). */
  medio_constancia?: string | null;
  disponible_desde: string | null;
  transferir_antes_de: string | null;
  transferido_en: string | null;
  referencia: string | null;
  ruta_comprobante_transferencia: string | null;
  propuesta_en: string | null;
  reclamado_en: string | null;
  punto_entrega: string | null;
  entregado_efectivo_en: string | null;
  nota: string | null;
  creado_en: string;
  pedido_item_ids: string[] | null;
  pedidos: PedidoCrudo | PedidoCrudo[];
  compensacion_cuentas:
    | { clabe_ultimos4: string | null; titular: string | null; banco: string | null }
    | { clabe_ultimos4: string | null; titular: string | null; banco: string | null }[]
    | null;
}

// Sin `clabe`: la CLABE completa solo la pide «Mostrar» (acciones-compensaciones.ts).
const COLUMNAS_COMPENSACION =
  "id, causa, estado, opciones, opcion_elegida, medio_devolucion, monto_de_pago, monto_de_saldo, " +
  "monto_bonificacion, monto_transferir, monto_credito, bono_pct, elegido_en, elegido_por, " +
  "medio_constancia:constancia->>medio, disponible_desde, " +
  "transferir_antes_de, transferido_en, referencia, ruta_comprobante_transferencia, propuesta_en, reclamado_en, " +
  `punto_entrega, entregado_efectivo_en, nota, creado_en, pedido_item_ids, pedidos(${PEDIDO}), ` +
  "compensacion_cuentas(clabe_ultimos4, titular, banco)";

const ESTADOS_DE: Record<PestanaCompensaciones, EstadoCompensacion[]> = {
  "por-transferir": ["por_transferir"],
  "esperando-eleccion": ["esperando_eleccion"],
  propuestas: ["propuesta"],
  "creditos-pendientes": ["credito_pendiente_cuenta"],
  historial: ["transferido", "credito_emitido", "sin_efecto", "cancelada"],
};

const ORDEN_DE: Record<PestanaCompensaciones, { columna: string; asc: boolean }> = {
  "por-transferir": { columna: "transferir_antes_de", asc: true },
  "esperando-eleccion": { columna: "creado_en", asc: true },
  propuestas: { columna: "propuesta_en", asc: true },
  "creditos-pendientes": { columna: "creado_en", asc: true },
  historial: { columna: "actualizado_en", asc: false },
};

function compensacionDe(c: CompensacionCruda): FilaCompensacion {
  const cuenta = uno(c.compensacion_cuentas);
  return {
    id: c.id,
    pedido: pedidoDe(uno(c.pedidos) as PedidoCrudo),
    causa: c.causa,
    estado: c.estado,
    opciones: c.opciones,
    opcion_elegida: c.opcion_elegida,
    medio_devolucion: c.medio_devolucion,
    monto_de_pago: Number(c.monto_de_pago),
    monto_de_saldo: Number(c.monto_de_saldo),
    monto_bonificacion: Number(c.monto_bonificacion),
    monto_transferir: num(c.monto_transferir),
    monto_credito: num(c.monto_credito),
    bono_pct: Number(c.bono_pct),
    elegido_en: c.elegido_en,
    elegido_por: c.elegido_por,
    medio_constancia: c.medio_constancia ?? null,
    disponible_desde: c.disponible_desde,
    transferir_antes_de: c.transferir_antes_de,
    transferido_en: c.transferido_en,
    referencia: c.referencia,
    tiene_comprobante: Boolean(c.ruta_comprobante_transferencia),
    propuesta_en: c.propuesta_en,
    reclamado_en: c.reclamado_en,
    punto_entrega: c.punto_entrega,
    entregado_efectivo_en: c.entregado_efectivo_en,
    nota: c.nota,
    creado_en: c.creado_en,
    cuenta: cuenta
      ? { clabe_ultimos4: cuenta.clabe_ultimos4, titular: cuenta.titular, banco: cuenta.banco }
      : null,
    productos: [],
  };
}

/**
 * B5-bis T16 (5): el producto de cada renglón de las propuestas (`pedido_items.variante_id` →
 * `variantes.producto_id`), en una sola consulta. Si falla, las tarjetas enlazan a la lista de Preventas.
 */
async function conProductos(
  sb: SupabaseClient,
  filas: FilaCompensacion[],
  crudas: CompensacionCruda[],
): Promise<FilaCompensacion[]> {
  const ids = [...new Set(crudas.flatMap((c) => c.pedido_item_ids ?? []))];
  if (ids.length === 0) return filas;
  const { data, error } = await sb.from("pedido_items").select("id, producto_nombre, variantes(producto_id)").in("id", ids);
  if (error || !data) return filas;
  const productoDe = new Map<string, { id: string; nombre: string }>();
  for (const r of data as unknown as {
    id: string;
    producto_nombre: string;
    variantes: { producto_id: string } | { producto_id: string }[] | null;
  }[]) {
    const v = uno(r.variantes);
    if (v) productoDe.set(r.id, { id: v.producto_id, nombre: r.producto_nombre });
  }
  return filas.map((f, i) => {
    const productos = new Map<string, { id: string; nombre: string }>();
    for (const item of crudas[i].pedido_item_ids ?? []) {
      const pr = productoDe.get(item);
      if (pr && !productos.has(pr.id)) productos.set(pr.id, pr);
    }
    return { ...f, productos: [...productos.values()] };
  });
}

export async function cargarCompensaciones(
  sb: SupabaseClient,
  pestana: PestanaCompensaciones,
  pagina = 0,
  pedidoId?: string,
): Promise<Carga<FilaCompensacion>> {
  const desde = paginaSegura(pagina) * POR_PAGINA_REEMBOLSOS;
  let q = sb
    .from("compensaciones")
    .select(COLUMNAS_COMPENSACION, { count: "exact" })
    .in("estado", ESTADOS_DE[pestana]);
  if (pedidoId) q = q.eq("pedido_id", pedidoId);
  const orden = ORDEN_DE[pestana];
  const { data, error, count } = await q
    .order(orden.columna, { ascending: orden.asc, nullsFirst: false })
    .order("id")
    .range(desde, desde + POR_PAGINA_REEMBOLSOS - 1);
  if (error || !data) return { ok: false };
  const crudas = data as unknown as CompensacionCruda[];
  const filas = crudas.map(compensacionDe);
  return {
    ok: true,
    total: count ?? data.length,
    filas: pestana === "propuestas" ? await conProductos(sb, filas, crudas) : filas,
  };
}

export interface FilaPorAtender {
  pedido: PedidoResumen;
  cancelado_en: string | null;
  cancelado_origen: string | null;
  motivo: string | null;
  bp: number;
  opciones: OpcionCompensacion[];
}

interface PedidoConDinero extends PedidoCrudo {
  cancelado_en: string | null;
  cancelado_origen: string | null;
  motivo_cancelacion: string | null;
  /** B4 T14: con sus rondas, para contar lo que llegó de un pago incompleto (`bpDe`, 0048 §10.1). */
  pagos: {
    estado: string;
    monto: number | string;
    monto_recibido: number | string | null;
    comprobantes: RondaDePago[] | null;
  }[];
  /** La bonificación (B4 T9) va aparte: no cuenta en Bp ni como compensación de lo pagado. */
  compensaciones: { estado: string; monto_de_pago: number | string; causa: string }[];
  /** Lo retenido por un descuento por daño cuenta en Kp (0048 §5.1, C/H3). */
  devoluciones: { estado: string; descuento_retenido_pago: number | string | null }[];
}

const COLUMNAS_DINERO =
  `${PEDIDO}, cancelado_en, cancelado_origen, motivo_cancelacion, ` +
  "pagos(estado, monto, monto_recibido, comprobantes(ronda, estado_revision, faltante, recibido)), " +
  "compensaciones(estado, monto_de_pago, causa), " +
  "devoluciones(estado, descuento_retenido_pago)";

const ABIERTAS = new Set(["propuesta", "esperando_eleccion", "por_transferir", "credito_pendiente_cuenta"]);
const LIMITE_PEDIDOS = 500;

function porAtenderDe(p: PedidoConDinero): FilaPorAtender {
  return {
    pedido: pedidoDe(p),
    cancelado_en: p.cancelado_en,
    cancelado_origen: p.cancelado_origen,
    motivo: p.motivo_cancelacion,
    bp: bpDe(p.pagos ?? [], p.compensaciones ?? [], p.devoluciones ?? []),
    opciones: opcionesDevolucion(p.metodo_pago),
  };
}

function pagina<T>(filas: T[], n: number): Carga<T> {
  const desde = paginaSegura(n) * POR_PAGINA_REEMBOLSOS;
  return { ok: true, total: filas.length, filas: filas.slice(desde, desde + POR_PAGINA_REEMBOLSOS) };
}

/** §8.2: cancelados desde la activación con Bp > 0 y sin compensación abierta. */
export async function cargarPorAtender(
  sb: SupabaseClient,
  desde: string | null,
  n = 0,
): Promise<Carga<FilaPorAtender>> {
  if (!desde) return { ok: true, filas: [], total: 0 };
  // shortcut: filtra Bp aquí sobre los últimos 500 cancelados desde la activación; si crecen, una vista (Cambios propuestos, C2).
  const { data, error } = await sb
    .from("pedidos")
    .select(COLUMNAS_DINERO)
    .eq("estado", "cancelado")
    .gte("cancelado_en", desde)
    .order("cancelado_en", { ascending: false })
    .limit(LIMITE_PEDIDOS);
  if (error || !data) return { ok: false };
  const filas = (data as unknown as PedidoConDinero[])
    .filter((p) => !(p.compensaciones ?? []).some((c) => ABIERTAS.has(c.estado) && c.causa !== "bonificacion"))
    .map(porAtenderDe)
    .filter((f) => f.bp > 0);
  return pagina(filas, n);
}

/** §8.2: los `requiere_reembolso` de legado que no tienen ninguna compensación (3b, nota 8). */
export async function cargarSistemaAnterior(sb: SupabaseClient, n = 0): Promise<Carga<FilaPorAtender>> {
  const { data, error } = await sb
    .from("pedidos")
    .select(COLUMNAS_DINERO)
    .eq("requiere_reembolso", true)
    .order("creado_en")
    .limit(LIMITE_PEDIDOS);
  if (error || !data) return { ok: false };
  const filas = (data as unknown as PedidoConDinero[])
    .filter((p) => (p.compensaciones ?? []).every((c) => c.estado === "cancelada" || c.estado === "sin_efecto"))
    .map(porAtenderDe);
  return pagina(filas, n);
}

export interface RenglonDevolucion {
  id: string;
  producto_nombre: string;
  variante_desc: string | null;
  cantidad: number;
  cancelado_en: string | null;
  es_preventa: boolean;
  precio_unitario: number;
}

export interface FilaDevolucion {
  id: string;
  pedido: PedidoResumen;
  renglones: RenglonDevolucion[];
  tipo: TipoDevolucion;
  /** B4-bis T18: «repuesta» solo mientras le falta la guía de la pieza nueva (para agregarla). */
  estado: "solicitada" | "recibida" | "repuesta";
  pedido_item_ids: string[] | null;
  solicitada_en: string;
  avisado_en: string;
  origen_aviso: "mi_pedido" | "correo" | "whatsapp" | "chat";
  /** P6 (0054): el mensaje del chat con que la pidió (`origen_aviso = 'chat'`); puede ya no existir (12 meses). */
  mensaje_id?: number | null;
  enviado_en: string | null;
  guia_regreso: string | null;
  medio_regreso: "paqueteria" | "en_persona" | null;
  punto_entrega: string | null;
  responder_antes_de: string | null;
  recibida_en: string | null;
  evidencias: string | null;
  nota: string | null;
  /** B4-bis T18 (0048 §13; T&C 7.3): la pieza que se repuso, sus renglones y la guía de la nueva. */
  repuesta_en: string | null;
  reposicion_piezas: { item_id: string; variante_id: string; cantidad: number }[] | null;
  reposicion_guia: string | null;
  reposicion_paqueteria: Paqueteria | null;
  /** Lo pagado que falta compensar: el tope de una compensación manual (A.2). */
  bp: number;
  /** «Marcar recibida» (revocación) cancela el pedido: la regla de `marcar_devolucion_recibida`, calculada aquí. */
  cancela_al_recibir: boolean;
  /** B4 T5 (D1): valor pagado de las piezas que vuelven; el tope del descuento por daño es un % de esto. */
  valor_piezas: number;
  /** B4-bis T18b: los renglones de «Reponer la pieza» y con cuántas arranca cada uno (piezasAReponer). */
  a_reponer: { id: string; descripcion: string; cantidad: number; inicial: number }[];
}

type PedidoDeDevolucion = PedidoConDinero & {
  existencia_enviada_en: string | null;
  subtotal: number | string;
  descuento: number | string | null;
  pedido_items: RenglonDevolucion[];
};

interface DevolucionCruda
  extends Omit<FilaDevolucion, "pedido" | "renglones" | "bp" | "cancela_al_recibir" | "valor_piezas" | "a_reponer"> {
  pedidos: PedidoDeDevolucion | PedidoDeDevolucion[];
}

const COLUMNAS_DEVOLUCION =
  "id, tipo, estado, pedido_item_ids, solicitada_en, avisado_en, origen_aviso, mensaje_id, enviado_en, guia_regreso, " +
  "medio_regreso, punto_entrega, responder_antes_de, recibida_en, evidencias, nota, " +
  "repuesta_en, reposicion_piezas, reposicion_guia, reposicion_paqueteria, " +
  `pedidos(${COLUMNAS_DINERO}, existencia_enviada_en, subtotal, descuento, ` +
  "pedido_items(id, producto_nombre, variante_desc, cantidad, cancelado_en, es_preventa, precio_unitario))";

export async function cargarDevoluciones(
  sb: SupabaseClient,
  n = 0,
  pedidoId?: string,
): Promise<Carga<FilaDevolucion>> {
  const desde = paginaSegura(n) * POR_PAGINA_REEMBOLSOS;
  let q = sb
    .from("devoluciones")
    .select(COLUMNAS_DEVOLUCION, { count: "exact" })
    // B4-bis T18: una reclamación repuesta sigue aquí hasta que tenga la guía de la pieza nueva.
    .or("estado.in.(solicitada,recibida),and(estado.eq.repuesta,reposicion_guia.is.null)");
  if (pedidoId) q = q.eq("pedido_id", pedidoId);
  const { data, error, count } = await q
    .order("solicitada_en")
    .order("id")
    .range(desde, desde + POR_PAGINA_REEMBOLSOS - 1);
  if (error || !data) return { ok: false };
  return {
    ok: true,
    total: count ?? data.length,
    filas: (data as unknown as DevolucionCruda[]).map((d) => {
      const { pedidos, ...resto } = d;
      const p = uno(pedidos) as PedidoDeDevolucion;
      const renglones = (p.pedido_items ?? []).map((r) => ({
        ...r,
        cantidad: Number(r.cantidad),
        precio_unitario: Number(r.precio_unitario),
      }));
      return {
        ...resto,
        pedido: pedidoDe(p),
        renglones,
        bp: bpDe(p.pagos ?? [], p.compensaciones ?? [], p.devoluciones ?? []),
        cancela_al_recibir: recibirCancelaElPedido({
          pedido_item_ids: resto.pedido_item_ids,
          estado: p.estado,
          existencia_enviada_en: p.existencia_enviada_en,
          renglones,
        }),
        valor_piezas: valorPiezasDevueltas({
          pedido_item_ids: resto.pedido_item_ids,
          estado: p.estado,
          existencia_enviada_en: p.existencia_enviada_en,
          subtotal: Number(p.subtotal),
          descuento: Number(p.descuento ?? 0),
          renglones,
        }),
        a_reponer: piezasAReponer({
          pedido_item_ids: resto.pedido_item_ids,
          estado: p.estado,
          existencia_enviada_en: p.existencia_enviada_en,
          renglones,
        }),
      };
    }),
  };
}
