/**
 * Las reversas de la cadena «antes de encender» van de la 0050 hacia atrás:
 * cada una se niega a correr si la siguiente sigue aplicada. Las pruebas de una
 * reversa anterior corren antes, en la misma transacción que se deshace, las
 * reversas de las migraciones que ya estén en la pila.
 */
import { existsSync } from "node:fs";
import type { Client } from "pg";
import { leerSql, sinTransaccion } from "./encendido-bd";
import { errorSql } from "./pedido-confiable";

const REVERSA_0048 = new URL("../../supabase/reversa/reversa-0048.sql", import.meta.url);

/**
 * Si la 0048 está aplicada (existe registrar_bonificacion_pedido, la marca que
 * mira la guarda de reversa-0047.sql), la quita: con reversa-0048.sql, que
 * escribe B4 T12; mientras no exista, basta con borrar esa marca (todo se
 * deshace con la transacción).
 */
export async function sin0048(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0048: boolean }>(
    `select to_regprocedure('public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])')
              is not null as con0048`,
  );
  if (!rows[0].con0048) return;
  if (existsSync(REVERSA_0048)) {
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
