/**
 * Las reversas de la cadena «antes de encender» van de la 0050 hacia atrás:
 * cada una se niega a correr si la siguiente sigue aplicada. Las pruebas de una
 * reversa anterior corren antes, en la misma transacción que se deshace, las
 * reversas de las migraciones que ya estén en la pila. Encima de la 0050, la
 * 0051 redefine tareas_hoy (de la 0049, D3): se quita antes (sin0051).
 */
import { existsSync } from "node:fs";
import type { Client } from "pg";
import { leerSql, sinTransaccion } from "./encendido-bd";
import { errorSql } from "./pedido-confiable";

const REVERSA_0048 = new URL("../../supabase/reversa/reversa-0048.sql", import.meta.url);

/**
 * reversa-0049.sql no corre con lo adelantado de una preventa ya devuelto «sin
 * pena» (una «no_liquidado» viva sin renglones de la pena ligados, en un pedido
 * con renglones «no_liquidado»): _bolsa_caida y _compensar_recibido de antes lo
 * restarían otra vez como retenido. Las pruebas que solo necesitan quitar la 0049
 * (las de las reversas anteriores y la de la propia 0049 cuando prueba el ciclo)
 * las cancelan dentro de su transacción, que se deshace: así no dependen de lo que
 * hayan dejado otras corridas en la base local (B5 T11). B5-bis T14: tampoco corre
 * con el paquete de la preventa por volver en un pedido sin cancelar (7.4); se le
 * borra la marca, igual dentro de la transacción.
 */
export async function sinDatosDe0049(c: Client): Promise<void> {
  await c.query("set local session_replication_role = replica");
  await c.query(
    `update public.compensaciones k
        set estado = 'cancelada'
      where k.causa = 'no_liquidado'
        and k.estado not in ('cancelada', 'sin_efecto', 'propuesta')
        and not exists (select 1 from public.compensacion_renglones cr
                          join public.pedido_items x on x.id = cr.pedido_item_id
                         where cr.compensacion_id = k.id and x.cancelacion_causa = 'no_liquidado')
        and exists (select 1 from public.pedido_items i
                     where i.pedido_id = k.pedido_id and i.cancelacion_causa = 'no_liquidado')`,
  );
  // B5-bis T14 (7.4): el paquete de la preventa por volver en un pedido sin cancelar la detiene también.
  await c.query(
    `update public.pedidos set regreso_pendiente_desde = null
      where regreso_pendiente_desde is not null and estado <> 'cancelado'`,
  );
  await c.query("set local session_replication_role = origin");
}

/**
 * Si la 0051 está aplicada (existe _enviados_sin_entregar o buscar_pedidos_panel),
 * la quita con reversa-0051.sql: tareas_hoy vuelve a la de la 0049 (D3) y se van
 * las funciones del buscador. La 0051 no deja datos. Todo se deshace con la
 * transacción.
 */
export async function sin0051(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0051: boolean }>(
    `select to_regprocedure('public._enviados_sin_entregar()') is not null
              or to_regprocedure('public.buscar_pedidos_panel(text,integer)') is not null as con0051`,
  );
  if (!rows[0].con0051) return;
  const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0051.sql")));
  if (error) throw new Error(`reversa-0051.sql falló: ${error}`);
}

/**
 * Si la 0050 está aplicada (existe baja_boletin o pendientes_aviso_privacidad,
 * las marcas que mira la guarda de reversa-0049.sql), la quita con
 * reversa-0050.sql (B6 T9). La 0050 no deja datos que la detengan. Todo se
 * deshace con la transacción.
 */
export async function sin0050(c: Client): Promise<void> {
  await sin0051(c); // la cadena se revierte de la más nueva hacia atrás
  const { rows } = await c.query<{ con0050: boolean }>(
    `select to_regprocedure('public.baja_boletin(uuid)') is not null
              or to_regprocedure('public.pendientes_aviso_privacidad(boolean)') is not null as con0050`,
  );
  if (!rows[0].con0050) return;
  const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0050.sql")));
  if (error) throw new Error(`reversa-0050.sql falló: ${error}`);
}

/**
 * Si la 0049 está aplicada (existe dar_plazo_nuevo_preventa, la marca que mira
 * la guarda de reversa-0048.sql), la quita con reversa-0049.sql (B5 T11),
 * después de quitar la 0050 (sin0050) y de dejar resueltos los datos que la
 * detendrían (sinDatosDe0049). Todo se deshace con la transacción.
 */
export async function sin0049(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0049: boolean }>(
    "select to_regprocedure('public.dar_plazo_nuevo_preventa(uuid,text,text)') is not null as con0049",
  );
  if (!rows[0].con0049) return;
  await sin0050(c); // la cadena se revierte de la 0050 hacia atrás
  await sinDatosDe0049(c);
  const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0049.sql")));
  if (error) throw new Error(`reversa-0049.sql falló: ${error}`);
}

/**
 * reversa-0048.sql no corre con datos que las funciones de antes contarían mal:
 * un paquete por volver, dinero registrado con la 0048 (bonificación o «pago
 * incompleto» vivos, una devolución con descuento por daño) o un pedido cuya
 * bolsa quedaría negativa. Las pruebas que solo necesitan quitar la 0048 (las de
 * las reversas anteriores y la de la propia 0048 cuando prueba el ciclo) dejan
 * esos datos resueltos dentro de su transacción, que se deshace: así no dependen
 * de lo que hayan dejado otras corridas en la base local. Sin la 0048, no hace nada.
 */
export async function sinDatosDe0048(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0048: boolean }>(
    `select exists (select 1 from pg_attribute
                     where attrelid = 'public.pedidos'::regclass and attname = 'regreso_pendiente_desde'
                       and not attisdropped) as con0048`,
  );
  if (!rows[0].con0048) return;
  await c.query("set local session_replication_role = replica");
  await c.query(
    "update public.pedidos set regreso_pendiente_desde = null where regreso_pendiente_desde is not null",
  );
  await c.query(
    `update public.devoluciones
        set descuento_dano = null, descuento_motivo = null, fotos_dano = null,
            descuento_retenido_pago = null, descuento_retenido_saldo = null
      where descuento_dano is not null`,
  );
  await c.query(
    "update public.compensaciones set estado = 'cancelada' where estado not in ('cancelada', 'sin_efecto', 'propuesta')",
  );
  // B4-bis T15: lo recibido de un pago incompleto en un pedido sin cancelar (también detiene la reversa).
  await c.query(
    `update public.comprobantes c
        set recibido = null
       from public.pagos g join public.pedidos p on p.id = g.pedido_id
      where g.id = c.pago_id and c.recibido is not null and g.estado <> 'aprobado' and p.estado <> 'cancelado'`,
  );
  // B4-bis T18: las reclamaciones repuestas (con alguna, la reversa deja sus columnas y su CHECK).
  const { rows: conReposicion } = await c.query<{ si: boolean }>(
    `select exists (select 1 from pg_attribute
                     where attrelid = 'public.devoluciones'::regclass and attname = 'repuesta_en'
                       and not attisdropped) as si`,
  );
  if (conReposicion[0].si) {
    await c.query(
      `update public.devoluciones
          set estado = 'solicitada', repuesta_en = null, reposicion_piezas = null,
              reposicion_guia = null, reposicion_paqueteria = null
        where repuesta_en is not null or estado = 'repuesta'`,
    );
  }
  await c.query("set local session_replication_role = origin");
}

/**
 * Si la 0048 está aplicada (existe registrar_bonificacion_pedido, la marca que
 * mira la guarda de reversa-0047.sql), la quita con reversa-0048.sql (B4 T12),
 * después de dejar resueltos los datos que la detendrían (sinDatosDe0048).
 * Mientras no exista, basta con borrar esa marca (todo se deshace con la
 * transacción).
 */
export async function sin0048(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0048: boolean }>(
    `select to_regprocedure('public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])')
              is not null as con0048`,
  );
  if (!rows[0].con0048) return;
  await sin0049(c); // la cadena se revierte de la 0050 hacia atrás
  if (existsSync(REVERSA_0048)) {
    await sinDatosDe0048(c);
    const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0048.sql")));
    if (error) throw new Error(`reversa-0048.sql falló: ${error}`);
    return;
  }
  await c.query(
    "drop function public.registrar_bonificacion_pedido(uuid, text, numeric, timestamptz, text, uuid[])",
  );
}

/** Si la 0047 está aplicada (existe _pago_sin_subida), corre reversa-0047.sql (antes, sin la 0048). */
export async function sin0047(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0047: boolean }>(
    "select to_regprocedure('public._pago_sin_subida(uuid)') is not null as con0047",
  );
  if (!rows[0].con0047) return;
  await sin0048(c);
  const error = await errorSql(
    c,
    sinTransaccion(leerSql("supabase/reversa/reversa-0047.sql")),
  );
  if (error) throw new Error(`reversa-0047.sql falló: ${error}`);
}
