/**
 * Las reversas de la cadena «antes de encender» van de la 0050 hacia atrás:
 * cada una se niega a correr si la siguiente sigue aplicada. Las pruebas de una
 * reversa anterior corren antes, en la misma transacción que se deshace, las
 * reversas de las migraciones que ya estén en la pila. Encima de la 0050, la
 * 0051 redefine tareas_hoy (de la 0049, D3): se quita antes (sin0051).
 * Encima de la 0051 van la 0053 y la 0054 (sin0054 → sin0053 → sin0051): la 0053 redefine
 * tareas_hoy, mantenimiento_diario, _premisa_aviso y _render_aviso.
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

/** Las cuatro que la 0053 redefine: archivo, primera y última línea de su bloque, y el md5 crudo de 5.4. */
export const DE_ANTES_0053 = [
  { firma: "public._premisa_aviso(public.avisos)", archivo: "0039_avisame.sql", desde: 227, hasta: 243, md5: "ea733be4cbc4f80b3bd3be7b4f940edb" },
  { firma: "public._render_aviso(public.avisos)", archivo: "0039_avisame.sql", desde: 245, hasta: 288, md5: "5c549105940d30c1104bbb980ab24d0a" },
  { firma: "public.mantenimiento_diario()", archivo: "0046_checkout_precios_saldo.sql", desde: 1026, hasta: 1090, md5: "8ba4aedf95b9f474779bd391948f4d3c" },
  { firma: "public.tareas_hoy()", archivo: "0051_buscador_panel.sql", desde: 356, hasta: 666, md5: "cbc2fd2f26a5c01cc76e0f0d350ef5ae" },
];

/** Vacía el chat dentro de la transacción (se deshace): filas y registros de Storage del depósito. */
export async function vaciarChat(c: Client): Promise<void> {
  await c.query("savepoint vaciar_chat");
  await c.query("release savepoint vaciar_chat");
  await c.query("delete from public.mensajes_fotos");
  await c.query("delete from public.mensajes");
  await c.query("delete from public.conversaciones");
  await c.query("select set_config('storage.allow_delete_query', 'true', true)");
  await c.query("delete from storage.objects where bucket_id = 'mensajes'");
  await c.query("select set_config('storage.allow_delete_query', 'false', true)");
}

/**
 * Si la 0054 está aplicada (existe _constancia_chat), la quita con reversa-0054.sql: las cinco funciones de
 * dinero vuelven a las de la 0048 y la 0049 y se van las tres nuevas. Antes pasa a WhatsApp las devoluciones
 * «chat» que haya en la base local, para que la reversa quite también `mensaje_id` y deje el CHECK de tres
 * valores (como sinDatosDe0049). Todo se deshace con la transacción. Es la primera de la cadena: nada va encima.
 */
export async function sin0054(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0054: boolean }>(
    `select to_regprocedure('public._constancia_chat(uuid,text)') is not null as con0054`,
  );
  if (!rows[0].con0054) return;
  await c.query("set local session_replication_role = replica");
  await c.query("update public.devoluciones set origen_aviso = 'whatsapp', mensaje_id = null where origen_aviso = 'chat'");
  await c.query("set local session_replication_role = origin");
  const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0054.sql")));
  if (error) throw new Error(`reversa-0054.sql falló: ${error}`);
}

/** Lo que va encima de la 0053. P6·T3 cambia este cuerpo por `await sin0054(c);`. */
async function antesDe0053(c: Client): Promise<void> {
  await sin0054(c);
}

/** Si la 0053 está aplicada (existe mensajes_clienta), la quita con reversa-0053.sql. Se deshace con la transacción. */
export async function sin0053(c: Client): Promise<void> {
  await antesDe0053(c); // la cadena se revierte de la más nueva hacia atrás
  const { rows } = await c.query<{ con0053: boolean }>(
    `select to_regprocedure('public.mensajes_clienta(text,text,uuid,bigint,bigint)') is not null as con0053`,
  );
  if (!rows[0].con0053) return;
  const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));
  if (error) throw new Error(`reversa-0053.sql falló: ${error}`);
}

/**
 * Si la 0051 está aplicada (existe _enviados_sin_entregar o buscar_pedidos_panel),
 * la quita con reversa-0051.sql: tareas_hoy vuelve a la de la 0049 (D3) y se van
 * las funciones del buscador. La 0051 no deja datos. Todo se deshace con la
 * transacción.
 */
export async function sin0051(c: Client): Promise<void> {
  await sin0053(c); // la cadena se revierte de la más nueva hacia atrás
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
