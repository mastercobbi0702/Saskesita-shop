/**
 * Utilidades de las pruebas de 3e (compensaciones, «Cancelar mi compra» y
 * devoluciones). Todo lo creado lleva la MARCA de la corrida y lo borra
 * `limpiarTodo()` de siembra.ts.
 *
 * Topes de crear_pedido (0034): pedidos sin pago por correo. Cada pedido de
 * invitada lleva su propio correo (`${MARCA}-inv-N@…`); para pedidos con
 * cuenta, cada prueba crea su clienta (crearUsuario).
 */
import { Client } from "pg";
import { expect } from "vitest";
import { admin, type UsuarioPrueba } from "./clientes";
import { MARCA } from "./entorno";
import { DB_URL } from "./limpieza";
import { crearVariante, payloadPedido } from "./siembra";

const DB = admin();
let nRef = 0;

/**
 * B4 T3 (C/H17, D9): `cancelar_pedido_panel` ya no acepta texto libre, solo una
 * causa cerrada. Las pruebas que cancelan un pedido antes del envío usan esta.
 */
export const CAUSA_PRUEBA = "error_inventario";

type Respuesta = { data: unknown; error: { message: string } | null };

/** Datos de una RPC que debe salir bien (sin excepción). */
export function datos<T = Record<string, unknown>>(r: Respuesta): T {
  expect(r.error, r.error?.message).toBeNull();
  return r.data as T;
}

/** B7-ter T1 (D-b): registrar_devolucion_panel devuelve {devolucion_id, ya_existia}; aquí, el id. */
export function idDeDevolucion(r: Respuesta): string {
  return datos<{ devolucion_id: string; ya_existia: boolean }>(r).devolucion_id;
}

/** Código de error de una RPC, venga como excepción o como {ok:false, error}. */
export function codigoDe(r: Respuesta): string | undefined {
  return r.error?.message ?? (r.data as { error?: string } | null)?.error ?? undefined;
}

/** SQL directo como `postgres` (preparar casos y leer helpers internos). */
export async function sql<T = Record<string, unknown>>(
  texto: string,
  params: unknown[] = [],
): Promise<T[]> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    return (await c.query(texto, params)).rows as T[];
  } finally {
    await c.end();
  }
}

/** Fecha de hoy en hora del Centro, `AAAA-MM-DD`. */
export function hoyCentro(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
}

function enDias(n: number): string {
  return new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
}

export interface Renglon {
  precio: number;
  cantidad?: number;
  preventa?: boolean;
}

export interface PedidoPrueba {
  id: string;
  numero: string;
  token: string;
  /** Pago inicial (concepto completo o anticipo). */
  pagoId: string;
  /** Ids de pedido_items, en el orden de `renglones`. */
  itemIds: string[];
  varianteIds: string[];
}

/**
 * Crea un pedido con `crear_pedido` como servidor. Las preventas llevan 50 % de
 * anticipo y fecha estimada a 60 días; todas las variantes tienen stock 10.
 */
export async function pedir(
  renglones: Renglon[] = [{ precio: 500 }],
  opts: {
    metodo?: "transferencia_manual" | "contra_entrega";
    clienta?: UsuarioPrueba;
    usarSaldo?: boolean;
    /** Código de cupón (crear_pedido consume un uso). */
    cupon?: string;
  } = {},
): Promise<PedidoPrueba> {
  const varianteIds: string[] = [];
  for (const r of renglones) {
    const v = await crearVariante({
      precio: r.precio,
      stock: 10,
      esPreventa: r.preventa ?? false,
      anticipoPct: r.preventa ? 50 : null,
    });
    if (r.preventa) {
      const { error } = await DB.from("productos")
        .update({ fecha_estimada_llegada: enDias(60) })
        .eq("id", v.productoId);
      expect(error, error?.message).toBeNull();
    }
    varianteIds.push(v.varianteId);
  }
  const payload = {
    ...payloadPedido(
      varianteIds.map((id, i) => ({ variante_id: id, cantidad: renglones[i].cantidad ?? 1 })),
      {
        metodo: opts.metodo,
        cp: "39300",
        usarSaldo: opts.usarSaldo,
        email: opts.clienta?.email ?? `${MARCA}-inv-${nRef++}@saskesita.test`,
      },
    ),
    auth_uid: opts.clienta?.userId ?? null,
    ...(opts.cupon ? { cupon: opts.cupon } : {}),
  };
  const d = datos<{ numero: string; token: string }>(await DB.rpc("crear_pedido", { payload }));
  const { data: p, error: ep } = await DB.from("pedidos").select("id").eq("numero", d.numero).single();
  expect(ep, ep?.message).toBeNull();
  const { data: pago, error: epg } = await DB.from("pagos")
    .select("id")
    .eq("pedido_id", p!.id)
    .in("concepto", ["completo", "anticipo"])
    .single();
  expect(epg, epg?.message).toBeNull();
  const { data: items } = await DB.from("pedido_items").select("id, variante_id").eq("pedido_id", p!.id);
  return {
    id: p!.id as string,
    numero: d.numero,
    token: d.token,
    pagoId: pago!.id as string,
    itemIds: varianteIds.map((vid) => items!.find((i) => i.variante_id === vid)!.id as string),
    varianteIds,
  };
}

/** «Lo vi en mi banco» desde el panel: abre una ronda y devuelve sus comprobantes. */
export async function conRonda(jefa: UsuarioPrueba, pagoId: string): Promise<string[]> {
  datos(
    await jefa.sb.rpc("adjuntar_comprobante_panel", {
      p_pago_id: pagoId,
      p_ruta: null,
      p_nota: "Lo vi en mi banco (prueba 3e)",
      p_sha256: null,
      p_fecha_transferencia: hoyCentro(),
    }),
  );
  const { data, error } = await DB.from("comprobantes")
    .select("id")
    .eq("pago_id", pagoId)
    .eq("estado_revision", "en_revision");
  expect(error, error?.message).toBeNull();
  return (data ?? []).map((c) => c.id as string);
}

/** Abre una ronda y la aprueba («surtir») por `recibido` (por omisión, el monto). */
export async function pagar(jefa: UsuarioPrueba, pagoId: string, recibido?: number): Promise<void> {
  const ids = await conRonda(jefa, pagoId);
  const { data: pago } = await DB.from("pagos").select("monto").eq("id", pagoId).single();
  const r = datos<{ ok: boolean }>(
    await jefa.sb.rpc("aprobar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: ids,
      p_monto_recibido: recibido ?? Number(pago!.monto),
      p_referencia: `${MARCA}-ref-${nRef++}`,
      p_modo: "surtir",
      p_fecha_transferencia: null,
    }),
  );
  expect(r.ok, JSON.stringify(r)).toBe(true);
}

/** Código de «Cancelar mi compra» por enlace. */
export async function codigoCancelacion(
  p: PedidoPrueba,
): Promise<{ codigo: string; codigoId: string }> {
  const r = datos<{ enviar: boolean; codigo: string; codigo_id: string }>(
    await DB.rpc("solicitar_codigo_cancelacion", {
      p_numero: p.numero,
      p_token: p.token,
      p_auth_uid: null,
    }),
  );
  expect(r.enviar).toBe(true);
  return { codigo: r.codigo, codigoId: r.codigo_id };
}

export interface Comp {
  id: string;
  causa: string;
  /** B4 T8 (0048 §1): solo en las de causa «bonificacion». */
  bonificacion_supuesto: string | null;
  estado: string;
  pago_id: string | null;
  monto_de_pago: number;
  monto_de_saldo: number;
  monto_bonificacion: number;
  monto_transferir: number | null;
  monto_credito: number | null;
  bono_pct: number | null;
  opciones: string[];
  opcion_elegida: string | null;
  medio_devolucion: string | null;
  saldo_id: string | null;
  elegido_en: string | null;
  elegido_por: string | null;
  disponible_desde: string | null;
  transferir_antes_de: string | null;
  transferido_en: string | null;
  referencia: string | null;
  entregado_efectivo_en: string | null;
  punto_entrega: string | null;
  constancia: Record<string, unknown> | null;
  devolucion_id: string | null;
  reclamado_en: string | null;
  pedido_item_ids: string[] | null;
  sin_caducidad: boolean;
  nota: string | null;
}

const aNumero = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function compensacionesDe(pedidoId: string): Promise<Comp[]> {
  const { data, error } = await DB.from("compensaciones")
    .select("*")
    .eq("pedido_id", pedidoId)
    .order("creado_en");
  expect(error, error?.message).toBeNull();
  return (data ?? []).map((c) => ({
    ...c,
    monto_de_pago: Number(c.monto_de_pago),
    monto_de_saldo: Number(c.monto_de_saldo),
    monto_bonificacion: Number(c.monto_bonificacion),
    monto_transferir: aNumero(c.monto_transferir),
    monto_credito: aNumero(c.monto_credito),
    bono_pct: aNumero(c.bono_pct),
  })) as Comp[];
}

export interface PedidoLeido {
  estado: string;
  cancelado_origen: string | null;
  cancelado_en: string | null;
  motivo_cancelacion: string | null;
  entregado_en: string | null;
  total: number;
  envio_costo: number;
  credito_devuelto: boolean;
  cliente_id: string | null;
}

export async function pedidoDe(pedidoId: string): Promise<PedidoLeido> {
  const { data, error } = await DB.from("pedidos")
    .select(
      "estado, cancelado_origen, cancelado_en, motivo_cancelacion, entregado_en, total, envio_costo, credito_devuelto, cliente_id",
    )
    .eq("id", pedidoId)
    .single();
  expect(error, error?.message).toBeNull();
  return { ...data!, total: Number(data!.total), envio_costo: Number(data!.envio_costo) } as PedidoLeido;
}

/** Tipos de aviso encolados para un pedido (con la tienda apagada nacen descartados, pero existen). */
export async function tiposDeAviso(pedidoId: string): Promise<string[]> {
  const { data, error } = await DB.from("avisos").select("tipo").eq("pedido_id", pedidoId);
  expect(error, error?.message).toBeNull();
  return (data ?? []).map((a) => a.tipo as string);
}

/**
 * Como `pedir`, con la compra hace 30 días. Revisión de B7-ter T1 (D-a): lo que la dueña registra después
 * (la hora del reclamo o del mensaje) no puede ser anterior a la compra, y las pruebas lo fechan horas o
 * días atrás.
 */
export async function pedirDeHaceUnMes(...args: Parameters<typeof pedir>): Promise<PedidoPrueba> {
  const p = await pedir(...args);
  await sql("update public.pedidos set creado_en = least(creado_en, now() - interval '30 days') where id = $1", [p.id]);
  return p;
}

/**
 * Logística directa como postgres (sin la matriz del panel). Revisión de B7-ter T1 (D-a): un pedido que
 * sale ya tiene días, como en la vida real: la compra fue hace al menos 30. Lo que la dueña registra
 * después (la hora del mensaje, la del reclamo, la fecha de una transferencia) no puede ser anterior a
 * la compra (FECHA_ANTERIOR_AL_PEDIDO, FECHA_TRANSFERENCIA_INVALIDA).
 */
export async function enviar(pedidoId: string): Promise<void> {
  await sql(
    `update public.pedidos
        set estado = 'enviado', guia_tracking = 'GUIA-3E', creado_en = least(creado_en, now() - interval '30 days')
      where id = $1`,
    [pedidoId],
  );
}

/** Entregado (por omisión, ahora). La compra fue al menos 30 días antes de la entrega (ver `enviar`). */
export async function entregar(pedidoId: string, entregadoEn?: string): Promise<void> {
  await sql(
    `update public.pedidos
        set estado = 'entregado', entregado_en = coalesce($2::timestamptz, now()),
            creado_en = least(creado_en, coalesce($2::timestamptz, now()) - interval '30 days')
      where id = $1`,
    [pedidoId, entregadoEn ?? null],
  );
}

/** Saldo a favor disponible para una clienta con cuenta. */
export async function darSaldo(clienteId: string, monto: number): Promise<void> {
  const { error } = await DB.from("saldos_a_favor").insert({
    cliente_id: clienteId,
    monto,
    origen: "otro",
    estado: "disponible",
  });
  expect(error, error?.message).toBeNull();
}

/** I7 por pedido (§1.7): devuelve los números de pedido de esta corrida que la rompen. */
export async function i7Rotos(): Promise<string[]> {
  const filas = await sql<{ numero: string }>(
    `select p.numero
       from public.pedidos p
       cross join lateral public._bolsa(p.id) b
      where p.email like $1
        and (b.bp < 0 or b.bs < 0
             or (select coalesce(sum(c.monto_transferir - c.monto_bonificacion), 0)
                   from public.compensaciones c
                  where c.pedido_id = p.id and c.estado = 'transferido')
              > (select coalesce(sum(c.monto_de_pago), 0)
                   from public.compensaciones c
                  where c.pedido_id = p.id and c.estado not in ('cancelada', 'sin_efecto', 'propuesta')))`,
    [`${MARCA}-%`],
  );
  return filas.map((f) => f.numero);
}
