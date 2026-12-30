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
 * - `flujosDeLaBase`: lo que de verdad pasó en el mes, contado en la base (no en las llamadas).
 */
import { codigoDe } from "./compensaciones";
import { violacionesChat, violacionesInvariantes } from "./invariantes";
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
  /** Recordatorios de pagos por transferencia vencidos que el envío de correos ya habría entregado. */
  recordatorios_pago: number;
  liberados: number;
  vencidas: number;
  /** Pedidos en por_validar (comprobante subido a tiempo) cuyo plazo ya pasó cuando corrió el cron. */
  por_validar_vencidos: number;
}

/** Lo que devuelve `pasarUnDia`: el día y los pedidos que el cron canceló con un comprobante en revisión. */
export interface DiaPasado {
  dia: Dia;
  /** I1/I6 vistos desde el día: estaban en por_validar con su plazo vencido y el cron los canceló. */
  cancelados_en_revision: string[];
}

/**
 * Pasa un día para lo de esta corrida, pedido por pedido:
 *  1. cada pago pendiente con plazo (`vence_en`) lo tiene un día antes, como `vencerPago` y
 *     `vencerSaldo`, pero de uno en uno: un pago de 48 horas vence al segundo día. Lo mismo el
 *     reloj de cada compensación viva (`disponible_desde`, 24 horas, y `transferir_antes_de`);
 *  2. de cada saldo de preventa vencido, los avisos que el envío de correos ya habría entregado
 *     (`entregarAvisosSaldo`): sin ellos el vencimiento recorre el plazo (A.3) y nunca cancela.
 *     Lo mismo el recordatorio de cada pago por transferencia vencido, para su plazo vigente (T&C
 *     4.2; B7-ter T1, D-c): sin él, liberar_reservas_vencidas recorre el plazo
 *     (RECORDATORIO_NO_ENTREGADO) en lugar de cancelar. La corrida no tiene envío de correos: la
 *     tienda encendida los encola vivos y aquí se dan por entregados 24 horas antes del plazo;
 *  3. los procesos del cron, en orden: liberar_reservas_vencidas, programar_recordatorios,
 *     vencer_anticipos_preventa y mantenimiento_diario.
 * Antes de los procesos anota los pedidos en por_validar con el plazo ya vencido (la clienta subió
 * su comprobante a tiempo y nadie lo ha revisado): la carrera «comprobante a tiempo» contra
 * liberar_reservas_vencidas. Ninguno debe salir cancelado (I1, I6).
 */
export async function pasarUnDia(patron: string): Promise<DiaPasado> {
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
  // El pago inicial (contado o anticipo) que liberar_reservas_vencidas revisa: misma clave que
  // programar_recordatorios para el plazo vigente.
  const recordatorios = await consultaPg(
    `insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en, enviado_en)
     select g.pedido_id, 'recordatorio_pago', 'clienta', jsonb_build_object('pago_id', g.id),
            'rec:' || g.id || ':' || extract(epoch from g.vence_en)::bigint, g.vence_en,
            g.vence_en - interval '24 hours'
       from public.pagos g join public.pedidos p on p.id = g.pedido_id
      where p.email like $1 and p.metodo_pago = 'transferencia_manual'
        and g.tipo = 'transferencia_manual' and coalesce(g.concepto, 'completo') in ('completo', 'anticipo')
        and g.estado = 'pendiente' and g.cerrado_en is null and g.monto > 0 and g.vence_en < now()
     on conflict (clave_idem) do update
       set enviado_en = excluded.enviado_en, descartado_en = null, ultimo_error = null, rebotado_en = null
     returning id`,
    [patron],
  );
  const enRevision = await consultaPg<{ id: string }>(
    `select p.id from public.pedidos p
      where p.email like $1 and p.estado = 'por_validar'
        and exists (select 1 from public.pagos g
                     where g.pedido_id = p.id and g.estado = 'pendiente' and g.cerrado_en is null
                       and g.vence_en < now())
      order by p.numero`,
    [patron],
  );
  const [l] = await consultaPg<{ n: number }>("select public.liberar_reservas_vencidas() as n");
  await consultaPg("select public.programar_recordatorios()");
  const [v] = await consultaPg<{ n: number }>("select public.vencer_anticipos_preventa() as n");
  await consultaPg("select public.mantenimiento_diario()");
  const cancelados = enRevision.length
    ? await consultaPg<{ numero: string }>(
        "select numero from public.pedidos where id = any ($1::uuid[]) and estado = 'cancelado' order by numero",
        [enRevision.map((p) => p.id)],
      )
    : [];
  return {
    dia: {
      plazos: plazos.length,
      compensaciones: compensaciones.length,
      avisos_saldo: saldos.length,
      recordatorios_pago: recordatorios.length,
      liberados: Number(l.n),
      vencidas: Number(v.n),
      por_validar_vencidos: enRevision.length,
    },
    cancelados_en_revision: cancelados.map((c) => c.numero),
  };
}

/** El dinero de un pedido: lo que entró y a dónde fue (`ventas` es lo que se queda la tienda). */
export interface DineroPedido {
  numero: string;
  estado: string;
  total: number;
  subtotal: number;
  descuento: number;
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
  /**
   * La pena L2 que la tienda se queda (T&C 6.9): solo si el vencimiento la aplicó (su aviso dice
   * «retener», D5 de la 0036) y el plazo nuevo no la quitó (SIN_PENA_PREVENTA). Lo adelantado de
   * los renglones 'no_liquidado'; con el tope 'anticipo_minimo', hasta el anticipo mínimo de cada uno.
   */
  pena: number;
  /** Precio de los renglones que se cancelaron porque la preventa no se liquidó. */
  no_liquidado: number;
  /**
   * Lo que valen las piezas de las devoluciones parciales recibidas (revocación), como lo mide
   * _recibir_devolucion: sin envío y con el descuento del pedido prorrateado (COH-06).
   */
  devuelto: number;
  /** Causas de las compensaciones vivas (sin la bonificación). */
  causas_comp: string[];
  /** Causas de los renglones cancelados. */
  causas_cancel: string[];
  /** Hay una reclamación (no revocación) recibida: mueve dinero que aquí no se modela. */
  reclamacion: boolean;
  /** Le queda un pago pendiente con monto. */
  debe: boolean;
  ventas: number;
}

const POST_PAGO = new Set(["pagado", "en_preparacion", "enviado", "en_reparto", "entregado"]);
/**
 * Lo que la cuenta exacta de un pedido pagado sabe modelar. El «excedente» (dinero de más) no
 * cambia lo que se queda la tienda: entra y se devuelve.
 */
const COMP_MODELADAS = new Set(["excedente", "revocacion", "no_liquidado"]);
const CANCEL_MODELADAS = new Set(["revocacion", "no_liquidado"]);

/**
 * El dinero de cada pedido de la corrida. Cada término sale de su propia tabla (pagos,
 * comprobantes, saldo_consumos, saldos_a_favor, compensaciones y devoluciones):
 *   cobrado + saldo usado = ventas + saldos emitidos + reembolsos (pendientes o transferidos).
 * `ventas` es el sobrante de esa cuenta; lo que la vuelve una prueba es `ventasEsperadas`, que la
 * calcula por otro lado (el precio, los renglones, la pena y las devoluciones).
 */
export async function dineroPorPedido(patron: string): Promise<DineroPedido[]> {
  const filas = await consultaPg<Omit<DineroPedido, "ventas">>(
    `select p.numero, p.estado::text as estado, p.total::float8 as total, p.subtotal::float8 as subtotal,
            coalesce(p.descuento, 0)::float8 as descuento,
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
            case when exists (select 1 from public.avisos a
                               where a.clave_idem = 'vencida:' || p.id and a.datos ->> 'regla' = 'retener')
                      and not exists (select 1 from public.auditoria_pedidos au
                                        join public.pagos g on g.id = au.registro_id
                                       where au.tabla = 'pagos' and au.accion = 'SIN_PENA_PREVENTA'
                                         and g.pedido_id = p.id)
                 then coalesce((select sum(case when coalesce(p.pena_tope, 'todo_lo_adelantado') = 'anticipo_minimo'
                                                then least(i.anticipo_monto, coalesce(i.anticipo_minimo, i.anticipo_monto))
                                                else i.anticipo_monto end)
                                  from public.pedido_items i
                                 where i.pedido_id = p.id and i.cancelacion_causa = 'no_liquidado'), 0)
                 else 0 end::float8 as pena,
            coalesce((select sum(i.precio_unitario * i.cantidad) from public.pedido_items i
                       where i.pedido_id = p.id and i.cancelacion_causa = 'no_liquidado'), 0)::float8 as no_liquidado,
            coalesce((select sum(round((select sum(i.precio_unitario * i.cantidad) from public.pedido_items i
                                         where i.id = any (d.pedido_item_ids))
                                       * coalesce(1 - coalesce(p.descuento, 0) / nullif(p.subtotal, 0), 1), 2))
                        from public.devoluciones d
                       where d.pedido_id = p.id and d.tipo = 'revocacion'
                         and d.estado in ('recibida', 'compensada')), 0)::float8 as devuelto,
            array(select distinct k.causa from public.compensaciones k
                   where k.pedido_id = p.id and k.causa <> 'bonificacion'
                     and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')
                   order by 1) as causas_comp,
            array(select distinct i.cancelacion_causa from public.pedido_items i
                   where i.pedido_id = p.id and i.cancelado_en is not null
                   order by 1) as causas_cancel,
            exists (select 1 from public.devoluciones d
                     where d.pedido_id = p.id and d.tipo <> 'revocacion'
                       and d.estado in ('recibida', 'compensada', 'repuesta')) as reclamacion,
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

/**
 * Lo que la tienda debe quedarse de un pedido, calculado sin las compensaciones (null = un caso
 * que esta cuenta no modela; ahí solo valen los topes de 0 y el total):
 *  - cancelado: lo retenido por un daño demostrado más la pena L2 que aplicó el vencimiento;
 *  - pagado (sin nada pendiente) cuyas incidencias son devoluciones parciales recibidas, preventas
 *    que vencieron sin liquidarse (mixto) o dinero de más: el total, menos el precio de lo que no
 *    se liquidó, más su pena, menos lo que valen las piezas devueltas, más lo retenido por daño.
 *    El envío no cambia: un mixto que vence sigue mandando lo demás (COH-03). Lo no liquidado con
 *    cupón no se modela (su prorrateo).
 */
export function ventasEsperadas(d: DineroPedido): number | null {
  if (d.estado === "cancelado") return d.retenido + d.pena;
  if (!POST_PAGO.has(d.estado) || d.debe || d.reclamacion) return null;
  if (!d.causas_comp.every((c) => COMP_MODELADAS.has(c))) return null;
  if (!d.causas_cancel.every((c) => CANCEL_MODELADAS.has(c))) return null;
  if (d.no_liquidado > 0 && d.descuento > 0) return null;
  return d.total - d.no_liquidado + d.pena - d.devuelto + d.retenido;
}

const centavo = (a: number, b: number) => Math.abs(a - b) < 0.005;
const $ = (n: number) => n.toFixed(2);

/**
 * Las reglas del dinero de un pedido (vacío = cuadra):
 *  - el saldo aplicado es lo que anotó `saldo_consumos`;
 *  - la tienda nunca devuelve más de lo que entró (ventas ≥ 0) ni se queda con más que el
 *    precio del pedido (ventas ≤ total);
 *  - si el caso está modelado, se queda exactamente `ventasEsperadas`.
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
  const esperado = ventasEsperadas(d);
  if (esperado !== null && !centavo(d.ventas, esperado)) {
    const de =
      d.estado === "cancelado"
        ? `retenido por daño ${$(d.retenido)} + pena ${$(d.pena)}`
        : `total ${$(d.total)} − no liquidado ${$(d.no_liquidado)} + pena ${$(d.pena)}` +
          ` − devuelto ${$(d.devuelto)} + retenido por daño ${$(d.retenido)}`;
    rotas.push(`dinero ${quien}: se queda ${$(d.ventas)}, le tocan ${$(esperado)} = ${de} (${cuenta})`);
  }
  return rotas;
}

/** Cuántos pedidos tienen su dinero revisado con la cuenta exacta (y cuántos solo con los topes). */
export function cuentaExacta(filas: DineroPedido[]): { exacta: number; topes: number } {
  const exacta = filas.filter((d) => ventasEsperadas(d) !== null).length;
  return { exacta, topes: filas.length - exacta };
}

/**
 * Lo que de verdad pasó en el mes, contado en la base (no en las llamadas que hizo la prueba):
 *  - el vencimiento de la preventa (su aviso «vencida:<pedido>» guarda la regla aplicada, D5 de la
 *    0036): solo preventa con la pena («retener») y con saldo a favor, y el mixto que vence;
 *  - la pena con el tope «anticipo_minimo» que devolvió lo pagado de más sobre el mínimo;
 *  - el plazo nuevo (bitácora PLAZO_NUEVO_PREVENTA o SIN_PENA_PREVENTA): antes de la pena, y
 *    después, sobre un saldo ya cerrado (revertida, o devuelto lo adelantado si ya no había pieza);
 *  - los comprobantes que subió la clienta (por enlace o desde su cuenta).
 */
export async function flujosDeLaBase(patron: string): Promise<Record<string, number>> {
  const [f] = await consultaPg<Record<string, number>>(
    `with v as (select a.tipo, a.datos ->> 'regla' as regla, p.pena_tope, p.id
                  from public.avisos a join public.pedidos p on p.id = a.pedido_id
                 where p.email like $1 and a.clave_idem = 'vencida:' || p.id),
          b as (select au.accion, au.datos_antes, au.datos_despues
                  from public.auditoria_pedidos au join public.pagos g on g.id = au.registro_id
                  join public.pedidos p on p.id = g.pedido_id
                 where au.tabla = 'pagos' and p.email like $1
                   and au.accion in ('PLAZO_NUEVO_PREVENTA', 'SIN_PENA_PREVENTA'))
     select (select count(*) from v where tipo = 'preventa_vencida' and regla = 'retener')::int
              as vencida_retener,
            (select count(*) from v where tipo = 'preventa_vencida' and regla = 'saldo_a_favor')::int
              as vencida_saldo_a_favor,
            (select count(*) from v where tipo = 'preventa_vencida_envio')::int as mixto_vencido,
            (select count(*) from v where tipo = 'preventa_vencida_envio' and regla = 'retener')::int
              as mixto_vencido_retener,
            (select count(*) from v
              where regla = 'retener' and pena_tope = 'anticipo_minimo'
                and exists (select 1 from public.compensaciones k
                             where k.pedido_id = v.id and k.causa = 'no_liquidado'
                               and k.nota = 'L2: excedente sobre el anticipo mínimo'))::int
              as pena_anticipo_minimo,
            (select count(*) from b
              where accion = 'PLAZO_NUEVO_PREVENTA' and datos_antes ->> 'cerrado_motivo' is null
                and not coalesce((datos_antes ->> 'tardio')::boolean, false))::int as plazo_nuevo_antes_de_pena,
            (select count(*) from b
              where accion = 'SIN_PENA_PREVENTA'
                 or datos_antes ->> 'cerrado_motivo' in ('preventa_vencida', 'mixto_vencido'))::int
              as plazo_nuevo_tras_pena,
            (select count(*) from b where accion = 'PLAZO_NUEVO_PREVENTA'
                and (datos_despues ->> 'revertida')::boolean)::int as pena_revertida,
            -- B7-bis T2: el saldo que se reabrió al revertir la pena y luego se pagó (aprobado).
            (select count(*) from public.pagos g join public.pedidos p on p.id = g.pedido_id
              where p.email like $1 and g.concepto = 'saldo' and g.estado = 'aprobado'
                and exists (select 1 from public.auditoria_pedidos au
                             where au.tabla = 'pagos' and au.registro_id = g.id
                               and au.accion = 'PLAZO_NUEVO_PREVENTA'
                               and (au.datos_despues ->> 'revertida')::boolean))::int
              as preventa_liquidada_tras_pena,
            (select count(*) from public.comprobantes c join public.pagos g on g.id = c.pago_id
               join public.pedidos p on p.id = g.pedido_id
              where p.email like $1 and c.origen in ('enlace', 'cuenta'))::int as subida_clienta`,
    [patron],
  );
  return f;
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
 *    cada pedido (también con renglones cancelados);
 *  - `cupones.usos_actuales` igual a los pedidos vivos que lo usan: los no cancelados y los que
 *    se cancelaron porque volvió todo lo entregado (B2-D1: ese uso no regresa);
 *  - `_bolsa(p)` sin términos negativos en cada pedido;
 *  - el dinero de cada pedido (`reglasDelDinero`);
 *  - ninguna fila nueva en `procesos_incidencias` de lo de esta corrida (o sin pedido).
 *  - C1 a C6 del chat (diseño 15.3; supabase/snippets/invariantes_chat.sql) en las conversaciones de
 *    la corrida: las de una clienta o de un pedido con `email like patron` (D38).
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
  // pedido que luego se cancela (o devuelve), su cuenta queda en negativo a propósito (una deuda;
  // 0031). Lo que sí debe cuadrar es el libro: la cuenta es la suma de sus movimientos, y cada
  // pedido tiene los puntos de su estado. Pagado: floor((subtotal − lo cancelado) / 100), porque
  // los renglones cancelados no suman (0036 E7b): una preventa que no se liquidó, la del proveedor
  // o las piezas de una devolución parcial recibida. Cancelado o sin pagar: 0.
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
                 then floor(greatest(p.subtotal - coalesce((select sum(i.precio_unitario * i.cantidad)
                                                              from public.pedido_items i
                                                             where i.pedido_id = p.id and i.cancelado_en is not null), 0),
                                     0) / 100)
                 -- Plazo nuevo tras la pena de un pedido mixto (0036 E7b): conserva los puntos de lo que
                 -- ya tenía pagado completo y se le iba a enviar; los de la preventa llegan al liquidar.
                 -- B7-bis T2: también con su comprobante en revisión (por_validar: el saldo reabierto que
                 -- la clienta ya pagó) y sin los renglones cancelados, como _recibir_devolucion (0048) y
                 -- _cancelar_renglones_preventa (0049).
                 when p.estado in ('preventa_anticipo', 'por_validar')
                      and exists (select 1 from public.avisos a
                                   where a.pedido_id = p.id and a.tipo = 'preventa_vencida_envio')
                 then floor((select coalesce(sum(i.precio_unitario * i.cantidad), 0) from public.pedido_items i
                              where i.pedido_id = p.id and i.cancelado_en is null
                                and i.anticipo_monto >= i.precio_unitario * i.cantidad) / 100)
                 else 0 end::int as esperado
       from public.pedidos p
      where p.email like $1 and p.cliente_id is not null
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
  // Los procesos del cron atrapan por pedido cualquier excepción (`exception when others` → una fila
  // aquí) y siguen: un error de SQL dentro de ellos deja el pedido como estaba y no rompe nada a la
  // vista. También anotan aquí AVISO_NO_ENTREGADO (el vencimiento recorrió el plazo porque faltó un
  // aviso; pasarUnDia los entrega), RECORDATORIO_NO_ENTREGADO (lo mismo con el recordatorio de un pago
  // por transferencia, 0048) y PREVENTA_PAGADA_SIN_PIEZA (0049). Ninguna es de esperar.
  for (const i of await consultaPg<{ proceso: string; error: string | null; numero: string | null }>(
    `select i.proceso, i.error, p.numero
       from public.procesos_incidencias i left join public.pedidos p on p.id = i.pedido_id
      where i.creado_en >= $1 and (p.email like $2 or i.pedido_id is null)
      order by i.id`,
    [o.desde, o.patron],
  )) {
    rotas.push(`incidencia de ${i.proceso}${i.numero ? ` en ${i.numero}` : ""}: ${i.error ?? "(sin detalle)"}`);
  }
  // Chat (0053; diseño 15.3 y D38): C1 a C6 solo de las conversaciones de la corrida. `clave` es el id
  // de la conversación; la base local trae las de otras suites.
  const conversaciones = new Set(
    (
      await consultaPg<{ id: string }>(
        `select v.id::text as id
           from public.conversaciones v
          where v.cliente_id in (select c.id from public.clientes c where c.email like $1)
             or v.pedido_id in (select p.id from public.pedidos p where p.email like $1)`,
        [o.patron],
      )
    ).map((v) => v.id),
  );
  for (const v of await violacionesChat()) {
    if (conversaciones.has(v.clave)) rotas.push(`${v.invariante} ${v.clave}: ${v.detalle}`);
  }
  return rotas;
}
