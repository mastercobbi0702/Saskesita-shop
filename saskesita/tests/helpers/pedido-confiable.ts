/**
 * Helpers de las pruebas de la fase 3 · «Pedido confiable» (spec §12; mapa §3.5).
 *
 * - Conexión directa como `postgres` (`pg`) para lo que PostgREST no deja hacer:
 *   helpers internos [C], transacciones que se deshacen y cambios a datos
 *   globales (configuración, días inhábiles, términos). Las suites corren en
 *   paralelo sobre la misma base: lo global SIEMPRE va en `enTransaccion`.
 * - Lo que se comete lleva la MARCA y lo borra `limpiarTodo()`.
 *
 * 3c agrega al final de este archivo sus helpers (`tokenDe`,
 * `subirComprobanteDePrueba`…); aquí no se definen.
 */
import { Client } from "pg";
import { admin, anonimo, type UsuarioPrueba } from "./clientes";
import { MARCA } from "./entorno";
import { DB_URL } from "./limpieza";
import { crearVariante, payloadPedido } from "./siembra";

/** Consulta con su propia conexión como `postgres` (se comete). */
export async function consultaPg<T = Record<string, unknown>>(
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

/** Corre `fn` dentro de una transacción como `postgres` y la deshace SIEMPRE. */
export async function enTransaccion<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    return await fn(c);
  } finally {
    try {
      await c.query("rollback");
    } finally {
      await c.end();
    }
  }
}

/**
 * Ejecuta `texto` dentro de un savepoint: devuelve el mensaje de error, o null
 * si pasó. Así una transacción de prueba sigue viva después de un error.
 */
export async function errorSql(
  c: Client,
  texto: string,
  params: unknown[] = [],
): Promise<string | null> {
  await c.query("savepoint intento");
  try {
    await c.query(texto, params);
    await c.query("release savepoint intento");
    return null;
  } catch (e) {
    await c.query("rollback to savepoint intento");
    return (e as Error).message;
  }
}

/** Dentro de la transacción, las consultas siguientes corren como esa usuaria (authenticated). */
export async function comoUsuario(c: Client, userId: string): Promise<void> {
  await c.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated", aal: "aal1" }),
  ]);
  await c.query("set local role authenticated");
}

/** Dentro de la transacción, las consultas siguientes corren como service_role. */
export async function comoServicio(c: Client): Promise<void> {
  await c.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ role: "service_role" }),
  ]);
  await c.query("set local role service_role");
}

/** Regresa a `postgres` sin claims. */
export async function comoPostgres(c: Client): Promise<void> {
  await c.query("reset role");
  await c.query("select set_config('request.jwt.claims', '', true)");
}

export interface PedidoPrueba {
  id: string;
  numero: string;
  /** El primer pago del pedido (el inicial). */
  pagoId: string;
  varianteId: string;
  productoId: string;
}

/**
 * Crea un pedido real con `crear_pedido` (anon, o con la sesión de `cliente`).
 * Con `preventa`, el producto lleva fecha estimada a 120 días: la exige
 * `crear_pedido` desde 3b (PREVENTA_SIN_FECHA) y no estorba antes.
 */
export async function crearPedidoPrueba(
  opts: {
    metodo?: "transferencia_manual" | "contra_entrega";
    cliente?: UsuarioPrueba;
    preventa?: boolean;
    precio?: number;
    cantidad?: number;
    stock?: number;
  } = {},
): Promise<PedidoPrueba> {
  const v = await crearVariante({
    precio: opts.precio ?? 300,
    stock: opts.stock ?? (opts.preventa ? 0 : 5),
    esPreventa: opts.preventa ?? false,
  });
  if (opts.preventa) {
    const fecha = new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10);
    const { error } = await admin()
      .from("productos")
      .update({ fecha_estimada_llegada: fecha })
      .eq("id", v.productoId);
    if (error) throw new Error(`crearPedidoPrueba fecha: ${error.message}`);
  }
  const sb = opts.cliente?.sb ?? anonimo();
  const r = await sb.rpc("crear_pedido", {
    payload: payloadPedido([{ variante_id: v.varianteId, cantidad: opts.cantidad ?? 1 }], {
      metodo: opts.metodo ?? "transferencia_manual",
      email: opts.cliente?.email,
      cp: "39300",
    }),
  });
  if (r.error) throw new Error(`crear_pedido: ${r.error.message}`);
  const numero = (r.data as { numero: string }).numero;
  const [p] = await consultaPg<{ id: string; pago_id: string }>(
    `select pe.id,
            (select g.id from public.pagos g where g.pedido_id = pe.id order by g.creado_en, g.id limit 1) as pago_id
       from public.pedidos pe where pe.numero = $1`,
    [numero],
  );
  return { id: p.id, numero, pagoId: p.pago_id, varianteId: v.varianteId, productoId: v.productoId };
}

let nComprobante = 0;

/**
 * Comprobante de PANEL en revisión sobre `pagoId`, insertado con service role.
 * `trg_pagos_guarda` (0036) exige uno para aprobar una transferencia con monto
 * > 0. Devuelve el id del comprobante.
 */
export async function conComprobante(pagoId: string): Promise<string> {
  const { data, error } = await admin()
    .from("comprobantes")
    .insert({
      pago_id: pagoId,
      archivo_url: `${MARCA}/panel/${pagoId}-${nComprobante++}.png`,
      origen: "panel",
      nota: "Comprobante de prueba (conComprobante)",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`conComprobante: ${error?.message}`);
  return data.id as string;
}

/** Deja el plazo del pago vencido hace `horasAtras` horas (`pagos.vence_en`). */
export async function vencerPago(pagoId: string, horasAtras = 1): Promise<void> {
  const { error } = await admin()
    .from("pagos")
    .update({ vence_en: new Date(Date.now() - horasAtras * 3_600_000).toISOString() })
    .eq("id", pagoId);
  if (error) throw new Error(`vencerPago: ${error.message}`);
}

export interface AvisoDePrueba {
  tipo: string;
  para: string;
  clave_idem: string | null;
  datos: Record<string, unknown>;
  descartado_en: string | null;
  ultimo_error: string | null;
}

/** Avisos encolados para un pedido, en orden de creación. */
export async function avisosDe(pedidoId: string): Promise<AvisoDePrueba[]> {
  return consultaPg<AvisoDePrueba>(
    `select tipo, para, clave_idem, datos, descartado_en, ultimo_error
       from public.avisos where pedido_id = $1 order by id`,
    [pedidoId],
  );
}

export interface Descuadre {
  variante_id: string;
  reservado: number;
  esperado: number;
}

/** I4 sobre esas variantes: vacío = cuadra (usa `_descuadre_reservas` de 0036). */
export async function reservasCuadran(varianteIds: string[]): Promise<Descuadre[]> {
  return consultaPg<Descuadre>("select * from public._descuadre_reservas($1::uuid[])", [varianteIds]);
}

export interface Bolsa {
  r: number;
  s: number;
  kp: number;
  ks: number;
  sr: number;
  bp: number;
  bs: number;
  /** Σ (monto_transferir − monto_bonificacion) de las compensaciones transferidas. */
  transferido: number;
  /** I7: kp ≤ r, ks + sr ≤ s y transferido ≤ kp. */
  ok: boolean;
}

/** La bolsa del pedido (§9.6) y si cumple I7. */
export async function bolsaCuadra(pedidoId: string): Promise<Bolsa> {
  const [b] = await consultaPg<Record<string, string>>(
    `select b.*,
            coalesce((select sum(c.monto_transferir - c.monto_bonificacion) from public.compensaciones c
                       where c.pedido_id = $1 and c.estado = 'transferido'), 0) as transferido
       from public._bolsa($1) b`,
    [pedidoId],
  );
  const n = (k: string) => Number(b[k]);
  return {
    r: n("r"),
    s: n("s"),
    kp: n("kp"),
    ks: n("ks"),
    sr: n("sr"),
    bp: n("bp"),
    bs: n("bs"),
    transferido: n("transferido"),
    ok: n("kp") <= n("r") && n("ks") + n("sr") <= n("s") && n("transferido") <= n("kp"),
  };
}

/**
 * Reproduce un rechazo de transferencia del sistema ANTERIOR a 0036
 * (`validar_pago(false)` de 0034): libera la reserva de contado, deja el pago
 * `rechazado` y regresa el pedido a `pendiente_pago` si no estaba cancelado.
 * Desde 0036 la BD ya no lo permite (RECHAZO_SOLO_POR_COMPROBANTE), pero esos
 * datos siguen en producción y las reglas viejas deben respetarlos. Usa
 * `session_replication_role = replica` para saltarse los triggers.
 */
export async function rechazoDeLegado(pagoId: string): Promise<void> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query(
      `update public.inventario i
          set stock_reservado = greatest(0, i.stock_reservado - x.c), actualizado_en = now()
         from (select pi.variante_id, sum(pi.cantidad)::int as c
                 from public.pedido_items pi join public.pagos g on g.pedido_id = pi.pedido_id
                where g.id = $1 and not pi.es_preventa and pi.variante_id is not null
                group by pi.variante_id) x
        where i.variante_id = x.variante_id`,
      [pagoId],
    );
    await c.query("update public.pagos set estado = 'rechazado' where id = $1", [pagoId]);
    await c.query(
      `update public.pedidos set estado = 'pendiente_pago'
        where id = (select pedido_id from public.pagos where id = $1) and estado <> 'cancelado'`,
      [pagoId],
    );
    await c.query("commit");
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    await c.end();
  }
}
