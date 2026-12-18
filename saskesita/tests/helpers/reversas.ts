/**
 * Las reversas de la cadena «antes de encender» van de la 0050 hacia atrás:
 * cada una se niega a correr si la siguiente sigue aplicada. Las pruebas de una
 * reversa anterior corren antes, en la misma transacción que se deshace, las
 * reversas de las migraciones que ya estén en la pila.
 */
import type { Client } from "pg";
import { leerSql, sinTransaccion } from "./encendido-bd";
import { errorSql } from "./pedido-confiable";

/** Si la 0047 está aplicada (existe _pago_sin_subida), corre reversa-0047.sql. */
export async function sin0047(c: Client): Promise<void> {
  const { rows } = await c.query<{ con0047: boolean }>(
    "select to_regprocedure('public._pago_sin_subida(uuid)') is not null as con0047",
  );
  if (!rows[0].con0047) return;
  const error = await errorSql(
    c,
    sinTransaccion(leerSql("supabase/reversa/reversa-0047.sql")),
  );
  if (error) throw new Error(`reversa-0047.sql falló: ${error}`);
}
