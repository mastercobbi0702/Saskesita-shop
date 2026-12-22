/**
 * B2 T4 · FX-02 (inv:faltantes/FX-02/1-3; Política 8.1 / T&C 11.3): el saldo
 * a favor vencido no se queda «disponible». `mantenimiento_diario` (cron de
 * las 04:30 CDMX, D11) pasa a 'expirado' el disponible cuyo `expira_en` ya
 * pasó en hora del Centro; el que vence hoy, el que no caduca y el ya usado
 * no se tocan.
 *
 * Todo dentro de una transacción que se deshace (`enTransaccion`), en lectura
 * repetible: una primera corrida limpia lo vencido que ya hubiera en la base
 * local y las demás suites, que corren en paralelo, no se cuelan en la cuenta.
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();

const mantenimiento = async (c: Client): Promise<Record<string, unknown>> =>
  (await c.query<{ r: Record<string, unknown> }>("select public.mantenimiento_diario() as r")).rows[0].r;

/** Inserta un saldo con su `expira_en` a `dias` de hoy (hora del Centro); null = no caduca. */
async function saldo(
  c: Client,
  clienteId: string,
  monto: number,
  estado: string,
  dias: number | null,
): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    `insert into public.saldos_a_favor (cliente_id, monto, origen, estado, expira_en)
     values ($1, $2, 'otro', $3::public.estado_saldo,
             (now() at time zone 'America/Mexico_City')::date + coalesce($4::int, 0))
     returning id`,
    [clienteId, monto, estado, dias],
  );
  // El trigger de 3a conserva la fecha explícita; «no caduca» se fija después.
  if (dias === null) await c.query("update public.saldos_a_favor set expira_en = null where id = $1", [rows[0].id]);
  return rows[0].id;
}

describe.skipIf(!HAY_DB)("Saldo vencido: mantenimiento_diario lo pasa a 'expirado' (FX-02)", () => {
  it("solo el disponible vencido ayer pasa a 'expirado', y una segunda corrida da 0", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      await mantenimiento(c); // lo vencido que ya hubiera en la base local

      const { rows } = await c.query<{ id: string }>(
        "insert into public.clientes (nombre, email) values ('QA saldo vencido', $1) returning id",
        [`${MARCA}-saldo-vencido@saskesita.test`],
      );
      const cli = rows[0].id;
      const ayer = await saldo(c, cli, 100, "disponible", -1);
      const hoy = await saldo(c, cli, 40, "disponible", 0);
      const sinFecha = await saldo(c, cli, 60, "disponible", null);
      const usado = await saldo(c, cli, 30, "usado", -10);

      const r = await mantenimiento(c);
      expect(r.saldos_expirados).toBe(1);

      const { rows: filas } = await c.query<{ id: string; estado: string; monto: string }>(
        "select id, estado, monto from public.saldos_a_favor where cliente_id = $1",
        [cli],
      );
      const estado = Object.fromEntries(filas.map((f) => [f.id, f.estado]));
      expect(estado).toEqual({
        [ayer]: "expirado",
        [hoy]: "disponible",
        [sinFecha]: "disponible",
        [usado]: "usado",
      });
      // El monto no se toca: solo cambia el estado.
      expect(Number(filas.find((f) => f.id === ayer)!.monto)).toBe(100);

      const otra = await mantenimiento(c);
      expect(otra.saldos_expirados).toBe(0);
    });
  }, 60_000);
});
