/**
 * B7 T4 · Ayudantes del mes simulado en la base (tests/integracion/simulacion-mes.test.ts, con
 * `PRUEBA_SIMULACION=1`). Reutilizan los de las preventas (`preventas-bd.ts`), las
 * compensaciones (`compensaciones.ts`) y el pedido confiable (`pedido-confiable.ts`,
 * `invariantes.ts`). Todo se acota a lo de la corrida con el patrón `${MARCA}-%`: los correos de
 * sus pedidos, de sus clientas y los códigos de sus cupones.
 *
 * - `azar`: números al azar con semilla (mulberry32), para reproducir un día que falla.
 * - `pasarUnDia`: el reloj de la corrida avanza un día (los plazos de sus pagos) y corren los
 *   procesos del cron en su orden.
 * - `invariantesDelDia`: lo que debe dar cero cada noche (lista de textos; vacía = todo cuadra).
 * - `balanceDinero`: el dinero del mes por pedido y en total.
 */
import { codigoDe } from "./compensaciones";
import { violacionesInvariantes } from "./invariantes";
import { consultaPg, reservasCuadran } from "./pedido-confiable";
import { entregarAvisosSaldo } from "./preventas-bd";

/** CLABEs de prueba con dígito verificador correcto (las de las pruebas de compensaciones). */
export const CLABES_PRUEBA = ["002180001234567896", "012180001234567899", "012180009876543215"] as const;

export type Respuesta = { data: unknown; error: { message: string } | null };

/** Números al azar con semilla (mulberry32): la misma semilla repite el mismo mes. */
export function azar(semilla: number) {
  let a = semilla >>> 0;
  const siguiente = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const entero = (min: number, max: number) => min + Math.floor(siguiente() * (max - min + 1));
  return {
    siguiente,
    entero,
    probabilidad: (p: number) => siguiente() < p,
    elegir: <T>(xs: readonly T[]): T => xs[entero(0, xs.length - 1)],
  };
}

/** El error de una RPC (excepción o `{ok:false, error}`), o null si salió bien. */
export function codigoDeError(r: Respuesta): string | null {
  return codigoDe(r) ?? null;
}

/**
 * ¿Es una respuesta de negocio de la base (`raise exception 'CODIGO'` o `{error: 'CODIGO'}`)? Lo
 * demás (una llave duplicada, un CHECK, un null, un abrazo mortal…) es una falla de verdad.
 */
export function esCodigoDeNegocio(mensaje: string): boolean {
  return /^[A-Z][A-Z0-9_]{2,}(?![a-z])/.test(mensaje);
}

/** La hora de la base (su reloj a veces va atrás del de la Mac). */
export async function ahoraEnLaBase(): Promise<Date> {
  const [f] = await consultaPg<{ t: Date }>("select now() as t");
  return f.t;
}

/** Hoy en la hora del Centro, según la base: `AAAA-MM-DD`. */
export async function hoyEnLaBase(): Promise<string> {
  const [f] = await consultaPg<{ d: string }>("select (now() at time zone 'America/Mexico_City')::date::text as d");
  return f.d;
}

/** Lo que hizo cada proceso del día (cuántos plazos movió y lo que devolvió cada uno). */
export interface Dia {
  plazos: number;
  compensaciones: number;
  avisos_saldo: number;
  liberados: number;
  vencidas: number;
}

/**
 * Pasa un día para lo de esta corrida, pedido por pedido:
 *  1. cada pago pendiente con plazo (`vence_en`) lo tiene un día antes, como `vencerPago` y
 *     `vencerSaldo`, pero de uno en uno: un pago de 48 horas vence al segundo día. Lo mismo el
 *     reloj de cada compensación viva (`disponible_desde`, 24 horas, y `transferir_antes_de`);
 *  2. de cada saldo de preventa vencido, los avisos que el envío de correos ya habría entregado
 *     (`entregarAvisosSaldo`): sin ellos el vencimiento recorre el plazo (A.3) y nunca cancela;
 *  3. los procesos del cron, en orden: liberar_reservas_vencidas, programar_recordatorios,
 *     vencer_anticipos_preventa y mantenimiento_diario.
 */
export async function pasarUnDia(patron: string): Promise<Dia> {
  const plazos = await consultaPg(
    `update public.pagos g set vence_en = g.vence_en - interval '1 day'
       from public.pedidos p
      where p.id = g.pedido_id and p.email like $1
        and g.estado = 'pendiente' and g.cerrado_en is null and g.vence_en is not null
      returning g.id`,
    [patron],
  );
  const compensaciones = await consultaPg(
    `update public.compensaciones k
        set disponible_desde = k.disponible_desde - interval '1 day',
            transferir_antes_de = k.transferir_antes_de - interval '1 day'
       from public.pedidos p
      where p.id = k.pedido_id and p.email like $1
        and k.estado in ('esperando_eleccion', 'por_transferir') and k.disponible_desde is not null
      returning k.id`,
    [patron],
  );
  const saldos = await consultaPg<{ pedido_id: string; id: string }>(
    `select g.pedido_id, g.id from public.pagos g join public.pedidos p on p.id = g.pedido_id
      where p.email like $1 and p.estado = 'preventa_anticipo' and g.concepto = 'saldo'
        and g.estado = 'pendiente' and g.cerrado_en is null and g.vence_en < now()
      order by p.numero`,
    [patron],
  );
  for (const s of saldos) await entregarAvisosSaldo(s.pedido_id, s.id);
  const [l] = await consultaPg<{ n: number }>("select public.liberar_reservas_vencidas() as n");
  await consultaPg("select public.programar_recordatorios()");
  const [v] = await consultaPg<{ n: number }>("select public.vencer_anticipos_preventa() as n");
  await consultaPg("select public.mantenimiento_diario()");
  return {
    plazos: plazos.length,
    compensaciones: compensaciones.length,
    avisos_saldo: saldos.length,
    liberados: Number(l.n),
    vencidas: Number(v.n),
  };
}

/** El dinero de un pedido: lo que entró y a dónde fue (`ventas` es lo que se queda la tienda). */
export interface DineroPedido {
  numero: string;
  estado: string;
  total: number;
  /** Pagos aprobados (lo recibido) más lo que llegó en rondas de «monto incompleto». */
  cobrado: number;
  /** Saldo a favor que la clienta aplicó en el checkout (`pedidos.saldo_aplicado`). */
  saldo_usado: number;
  /** Lo mismo, contado en `saldo_consumos` (B2). */
  consumos: number;
  /** Saldo a favor que nació de este pedido, sin los regalos (bono y bonificación). */
  saldos_emitidos: number;
  /** Compensaciones por transferir o transferidas (sin la bonificación). */
  reembolsos: number;
  /** Compensaciones que esperan la elección de la clienta o su cuenta. */
  pendientes: number;
  /** Lo que retuvo un descuento por daño demostrado (T&C 8.4 y 8.5). */
  retenido: number;
  regla: string | null;
  con_comp: boolean;
  con_dev: boolean;
  con_cancelados: boolean;
  no_liquidado: boolean;
  debe: boolean;
  ventas: number;
}

const POST_PAGO = new Set(["pagado", "en_preparacion", "enviado", "en_reparto", "entregado"]);

/**
 * El dinero de cada pedido de la corrida. Cada término sale de su propia tabla (pagos,
 * comprobantes, saldo_consumos, saldos_a_favor, compensaciones y devoluciones):
 *   cobrado + saldo usado = ventas + saldos emitidos + reembolsos (pendientes o transferidos).
 */
export async function dineroPorPedido(patron: string): Promise<DineroPedido[]> {
  const filas = await consultaPg<Omit<DineroPedido, "ventas">>(
    `select p.numero, p.estado::text as estado, p.total::float8 as total, p.regla_no_liquidada as regla,
            (coalesce((select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                        where g.pedido_id = p.id and g.estado = 'aprobado'), 0)
             + public._recibido_sin_registrar(p.id))::float8 as cobrado,
            coalesce(p.saldo_aplicado, 0)::float8 as saldo_usado,
            coalesce((select sum(sc.monto) from public.saldo_consumos sc where sc.pedido_id = p.id), 0)::float8
              as consumos,
            (coalesce((select sum(coalesce(s.monto_original, s.monto)) from public.saldos_a_favor s
                        where s.pedido_origen_id = p.id
                          and not exists (select 1 from public.compensaciones k
                                           where k.saldo_id = s.id and k.causa = 'bonificacion')), 0)
             - coalesce((select sum(greatest(coalesce(k.monto_credito, 0) - k.monto_base, 0))
                           from public.compensaciones k
                          where k.pedido_id = p.id and k.causa <> 'bonificacion'
                            and k.estado = 'credito_emitido'), 0))::float8 as saldos_emitidos,
            coalesce((select sum(k.monto_transferir - k.monto_bonificacion) from public.compensaciones k
                       where k.pedido_id = p.id and k.causa <> 'bonificacion'
                         and k.estado in ('por_transferir', 'transferido')), 0)::float8 as reembolsos,
            coalesce((select sum(k.monto_base) from public.compensaciones k
                       where k.pedido_id = p.id and k.causa <> 'bonificacion'
                         and k.estado in ('esperando_eleccion', 'credito_pendiente_cuenta')), 0)::float8
              as pendientes,
            coalesce((select sum(coalesce(d.descuento_retenido_pago, 0) + coalesce(d.descuento_retenido_saldo, 0))
                        from public.devoluciones d
                       where d.pedido_id = p.id and d.estado in ('recibida', 'compensada')), 0)::float8 as retenido,
            exists (select 1 from public.compensaciones k where k.pedido_id = p.id) as con_comp,
            exists (select 1 from public.devoluciones d where d.pedido_id = p.id) as con_dev,
            exists (select 1 from public.pedido_items i
                     where i.pedido_id = p.id and i.cancelado_en is not null) as con_cancelados,
            exists (select 1 from public.pedido_items i
                     where i.pedido_id = p.id and i.cancelacion_causa = 'no_liquidado') as no_liquidado,
            exists (select 1 from public.pagos g where g.pedido_id = p.id and g.estado = 'pendiente'
                     and g.cerrado_en is null and g.monto > 0) as debe
       from public.pedidos p
      where p.email like $1
      order by p.numero`,
    [patron],
  );
  return filas.map((f) => ({
    ...f,
    ventas: f.cobrado + f.saldo_usado - f.saldos_emitidos - f.reembolsos - f.pendientes,
  }));
}

const centavo = (a: number, b: number) => Math.abs(a - b) < 0.005;
const $ = (n: number) => n.toFixed(2);

/**
 * Las reglas del dinero de un pedido (vacío = cuadra):
 *  - el saldo aplicado es lo que anotó `saldo_consumos`;
 *  - la tienda nunca devuelve más de lo que entró (ventas ≥ 0) ni se queda con más que el
 *    precio del pedido (ventas ≤ total);
 *  - un pedido cancelado devuelve todo, salvo lo que retuvo un daño demostrado (o la pena L2
 *    cuando el pedido la aceptó con la regla «retener»);
 *  - un pedido pagado sin incidentes (sin compensaciones, devoluciones ni renglones
 *    cancelados) se queda exactamente con su total.
 */
export function reglasDelDinero(d: DineroPedido): string[] {
  const rotas: string[] = [];
  const quien = `${d.numero} (${d.estado})`;
  if (!centavo(d.saldo_usado, d.consumos)) {
    rotas.push(`dinero ${quien}: saldo aplicado ${$(d.saldo_usado)} ≠ saldo_consumos ${$(d.consumos)}`);
  }
  const cuenta =
    `cobrado ${$(d.cobrado)} + saldo usado ${$(d.saldo_usado)} − saldos ${$(d.saldos_emitidos)}` +
    ` − reembolsos ${$(d.reembolsos)} − pendientes ${$(d.pendientes)} = ventas ${$(d.ventas)}`;
  if (d.ventas < -0.005) rotas.push(`dinero ${quien}: devuelve más de lo que entró (${cuenta})`);
  if (d.ventas > d.total + 0.005) rotas.push(`dinero ${quien}: se queda más que el total ${$(d.total)} (${cuenta})`);
  if (d.estado === "cancelado" && !(d.no_liquidado && d.regla === "retener") && !centavo(d.ventas, d.retenido)) {
    rotas.push(`dinero ${quien}: cancelado y se queda ${$(d.ventas)}, retenido por daño ${$(d.retenido)} (${cuenta})`);
  }
  if (POST_PAGO.has(d.estado) && !d.con_comp && !d.con_dev && !d.con_cancelados && !d.debe && !centavo(d.ventas, d.total)) {
    rotas.push(`dinero ${quien}: pagado sin incidentes y se queda ${$(d.ventas)} de ${$(d.total)} (${cuenta})`);
  }
  return rotas;
}

export interface Balance {
  cobrado: number;
  saldoUsado: number;
  ventas: number;
  saldosEmitidos: number;
  reembolsos: number;
  pendientes: number;
}

/** El balance del mes: cobrado + saldo usado = ventas + saldos emitidos + reembolsos + pendientes. */
export async function balanceDinero(patron: string): Promise<Balance> {
  const filas = await dineroPorPedido(patron);
  const suma = (k: keyof DineroPedido) => filas.reduce((s, f) => s + (f[k] as number), 0);
  return {
    cobrado: suma("cobrado"),
    saldoUsado: suma("saldo_usado"),
    ventas: suma("ventas"),
    saldosEmitidos: suma("saldos_emitidos"),
    reembolsos: suma("reembolsos"),
    pendientes: suma("pendientes"),
  };
}

/**
 * Lo que debe dar cero al cerrar el día, solo en lo de esta corrida (la base local trae datos de
 * demostración y de otras suites):
 *  - supabase/snippets/invariantes_pedido_confiable.sql (I1–I9), sin filas;
 *  - `_descuadre_reservas()` vacío;
 *  - ningún stock_actual ni stock_reservado negativo, y nada apartado de más (reservado ≤ actual);
 *  - ningún saldo a favor en negativo, y los puntos cuadran con su libro y con el estado de
 *    cada pedido;
 *  - `cupones.usos_actuales` igual a los pedidos vivos que lo usan: los no cancelados y los que
 *    se cancelaron porque volvió todo lo entregado (B2-D1: ese uso no regresa);
 *  - `_bolsa(p)` sin términos negativos en cada pedido;
 *  - el dinero de cada pedido (`reglasDelDinero`).
 */
export async function invariantesDelDia(o: {
  patron: string;
  desde: Date;
  variantes: string[];
  cupones: string[];
}): Promise<string[]> {
  const rotas: string[] = [];
  const numeros = new Set(
    (await consultaPg<{ numero: string }>("select numero from public.pedidos where email like $1", [o.patron])).map(
      (p) => p.numero,
    ),
  );
  const propias = new Set([...numeros, ...o.variantes]);
  for (const v of await violacionesInvariantes(o.desde)) {
    if (propias.has(v.clave)) rotas.push(`${v.invariante} ${v.clave}: ${v.detalle}`);
  }
  for (const d of await reservasCuadran(o.variantes)) {
    rotas.push(`reservas ${d.variante_id}: reservado ${d.reservado}, esperado ${d.esperado}`);
  }
  for (const i of await consultaPg<{ variante_id: string; actual: number; reservado: number }>(
    `select variante_id, stock_actual as actual, stock_reservado as reservado from public.inventario
      where variante_id = any ($1::uuid[])
        and (stock_actual < 0 or stock_reservado < 0 or stock_reservado > stock_actual)`,
    [o.variantes],
  )) {
    rotas.push(`inventario ${i.variante_id}: actual ${i.actual}, reservado ${i.reservado}`);
  }
  for (const s of await consultaPg<{ email: string; monto: string }>(
    `select c.email, s.monto::text as monto
       from public.saldos_a_favor s join public.clientes c on c.id = s.cliente_id
      where c.email like $1 and s.monto < 0`,
    [o.patron],
  )) {
    rotas.push(`saldo a favor negativo de ${s.email}: ${s.monto}`);
  }
  // Los puntos NO entran en «ningún saldo negativo»: si la clienta ya canjeó los puntos de un
  // pedido que luego se cancela, su cuenta queda en negativo a propósito (una deuda; 0031). Lo
  // que sí debe cuadrar es el libro: la cuenta es la suma de sus movimientos, y cada pedido tiene
  // los puntos de su estado (floor(subtotal / 100) después del pago, 0 si se canceló o no se ha
  // pagado). Los pedidos con renglones cancelados no se revisan aquí (su cuenta la cubren las
  // pruebas de la 0036).
  for (const c of await consultaPg<{ email: string; cuenta: number; libro: number }>(
    `select c.email, coalesce(cp.puntos, 0) as cuenta,
            coalesce((select sum(m.delta) from public.movimientos_puntos m where m.cliente_id = c.id), 0)::int as libro
       from public.clientes c left join public.cuenta_puntos cp on cp.cliente_id = c.id
      where c.email like $1`,
    [o.patron],
  )) {
    if (c.cuenta !== c.libro) rotas.push(`puntos de ${c.email}: cuenta ${c.cuenta}, libro ${c.libro}`);
  }
  for (const p of await consultaPg<{ numero: string; estado: string; neto: number; esperado: number }>(
    `select p.numero, p.estado::text as estado,
            coalesce((select sum(m.delta) from public.movimientos_puntos m where m.pedido_id = p.id), 0)::int as neto,
            case when p.estado in ('pagado', 'en_preparacion', 'enviado', 'en_reparto', 'entregado')
                      and not exists (select 1 from public.pagos g where g.pedido_id = p.id and g.estado = 'pendiente'
                                       and g.monto > 0 and g.cerrado_en is null)
                 then floor(p.subtotal / 100)
                 -- Plazo nuevo tras la pena de un pedido mixto (0036 E7b): conserva los puntos de lo que
                 -- ya tenía pagado completo y se le iba a enviar; los de la preventa llegan al liquidar.
                 when p.estado = 'preventa_anticipo'
                      and exists (select 1 from public.avisos a
                                   where a.pedido_id = p.id and a.tipo = 'preventa_vencida_envio')
                 then floor((select coalesce(sum(i.precio_unitario * i.cantidad), 0) from public.pedido_items i
                              where i.pedido_id = p.id and i.anticipo_monto >= i.precio_unitario * i.cantidad) / 100)
                 else 0 end::int as esperado
       from public.pedidos p
      where p.email like $1 and p.cliente_id is not null
        and not exists (select 1 from public.pedido_items i where i.pedido_id = p.id and i.cancelado_en is not null)
      order by p.numero`,
    [o.patron],
  )) {
    if (p.neto !== p.esperado) rotas.push(`puntos ${p.numero} (${p.estado}): tiene ${p.neto}, le tocan ${p.esperado}`);
  }
  for (const c of await consultaPg<{ codigo: string; usos: number; vivos: number }>(
    `select c.codigo, c.usos_actuales as usos,
            (select count(*) from public.pedidos p
              where p.cupon_id = c.id
                and (p.estado <> 'cancelado'
                     -- B2-D1: la devolución total de lo ya entregado no regresa el uso.
                     or exists (select 1 from public.devoluciones d
                                 where d.pedido_id = p.id and d.tipo = 'revocacion'
                                   and d.estado in ('recibida', 'compensada'))))::int as vivos
       from public.cupones c where c.codigo = any ($1)`,
    [o.cupones],
  )) {
    if (c.usos !== c.vivos) rotas.push(`cupón ${c.codigo}: usos_actuales ${c.usos}, pedidos vivos ${c.vivos}`);
  }
  for (const b of await consultaPg<Record<string, string>>(
    `select p.numero, b.r, b.s, b.kp, b.ks, b.sr, b.bp, b.bs
       from public.pedidos p cross join lateral public._bolsa(p.id) b
      where p.email like $1
        and (b.r < 0 or b.s < 0 or b.kp < 0 or b.ks < 0 or b.sr < 0 or b.bp < 0 or b.bs < 0)
      order by p.numero`,
    [o.patron],
  )) {
    rotas.push(`bolsa ${b.numero}: ${["r", "s", "kp", "ks", "sr", "bp", "bs"].map((k) => `${k} ${b[k]}`).join(", ")}`);
  }
  for (const d of await dineroPorPedido(o.patron)) rotas.push(...reglasDelDinero(d));
  return rotas;
}
