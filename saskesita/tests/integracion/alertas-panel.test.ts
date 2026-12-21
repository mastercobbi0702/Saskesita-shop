/**
 * B7 T6 (Panel 10) · las condiciones SQL de tres avisos del banner rojo del
 * panel. La fuente de las tres es `alertas_panel()` (0036 §F, sin redefinir
 * después); la lee `src/lib/datos/alertas-panel.ts` y la pinta
 * `banner-alertas.tsx` (eso ya lo prueban tests/unit/panel-layout-alertas.test.ts
 * y la E2E alertas-panel.dinero.spec.ts):
 *  - «revisiones_24h»: un comprobante en revisión de hace más de 24 h, en un
 *    pedido que no está cancelado (los tardíos van en «Pagos tardíos»);
 *  - «corrida_fallida»: un job `*-saskesita` de pg_cron que falló en las
 *    últimas 24 h (cron.job_run_details);
 *  - «cuota_subidas»: las subidas de comprobantes de hoy llegan al 70 % de la
 *    cuota diaria, por número (rate_limits 'subidas:global') o por MB
 *    (`_cuota_subidas()`).
 *
 * Cada condición se prueba encendida y apagada en una transacción que se
 * deshace: lo que ya hubiera en la base y la encienda se aparta dentro de la
 * misma transacción, así el «apagado» no depende de otras suites. Las dos
 * primeras, en REPEATABLE READ; la cuota, en READ COMMITTED (B7-bis T2: ahí
 * una subida de otra suite que sube el contador a la vez hacía fallar el
 * upsert por «could not serialize access»). Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrarPedido } from "../helpers/avisos-sql";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

interface Alerta {
  clave: string;
  nivel: string;
  texto: string;
}

const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString();

describe.skipIf(!HAY_DB)("alertas_panel(): comprobantes de más de 24 h, proceso fallido y cuota al 70 % (B7 T6)", () => {
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    aux = await crearAdmin("auxiliar");
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  /** La alerta `clave` como la ve la auxiliar (la que menos permisos tiene y sí la recibe). */
  async function alerta(c: Client, clave: string): Promise<Alerta | undefined> {
    await comoUsuario(c, aux.userId);
    const { rows } = await c.query<{ r: { alertas: Alerta[] } }>("select public.alertas_panel() as r");
    await comoPostgres(c);
    return rows[0].r.alertas.find((a) => a.clave === clave);
  }

  async function comprobante(c: Client, pagoId: string, horas: number): Promise<void> {
    await c.query(
      `insert into public.comprobantes (pago_id, archivo_url, origen, nota, subido_en)
       values ($1, $2, 'panel', 'prueba B7 T6', $3)`,
      [pagoId, `${MARCA}/panel/${pagoId}.png`, hace(horas)],
    );
  }

  it("comprobantes con más de 24 h: se enciende con uno de 25 h en un pedido vivo; no con 23 h ni en un cancelado", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      // Aparta lo que ya hubiera (se deshace al final).
      await c.query("set local session_replication_role = replica");
      await c.query(
        `update public.comprobantes c set subido_en = now()
           from public.pagos pg join public.pedidos pe on pe.id = pg.pedido_id
          where pg.id = c.pago_id and c.estado_revision = 'en_revision' and pe.estado <> 'cancelado'
            and c.subido_en < now() - interval '24 hours'`,
      );
      await c.query("set local session_replication_role = origin");
      expect(await alerta(c, "revisiones_24h")).toBeUndefined();

      const reciente = await sembrarPedido(c);
      await comprobante(c, reciente.pagoIds[0], 23);
      const cancelado = await sembrarPedido(c, { estado: "cancelado" });
      await c.query("update public.pedidos set cancelado_origen = 'plazo', cancelado_en = now() where id = $1", [
        cancelado.id,
      ]);
      await comprobante(c, cancelado.pagoIds[0], 25);
      expect(await alerta(c, "revisiones_24h")).toBeUndefined();

      const viejo = await sembrarPedido(c);
      await comprobante(c, viejo.pagoIds[0], 25);
      expect(await alerta(c, "revisiones_24h")).toEqual({
        clave: "revisiones_24h",
        nivel: "rojo",
        texto: "Hay comprobantes esperando revisión desde hace más de 24 horas.",
      });
    });
  }, 60_000);

  it("proceso automático fallido: se enciende con un job que falló hace 1 h; no con uno de hace 25 h ni con uno que salió bien", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      await c.query(
        "delete from cron.job_run_details where status = 'failed' and start_time > now() - interval '24 hours'",
      );
      expect(await alerta(c, "corrida_fallida")).toBeUndefined();

      // runid negativo: no choca con los de pg_cron (su secuencia no es de postgres).
      let runid = -760_000;
      async function corrida(job: string, estado: string, horas: number): Promise<void> {
        const { rowCount } = await c.query(
          `insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status,
                                             return_message, start_time, end_time)
           select j.jobid, $2, 0, current_database(), 'postgres', j.command, $3, $4, $5, $5
             from cron.job j where j.jobname = $1`,
          [job, runid--, estado, `prueba B7 T6 ${MARCA}`, hace(horas)],
        );
        expect(rowCount, `el job ${job} existe`).toBe(1);
      }
      await corrida("liberar-reservas-saskesita", "failed", 25);
      await corrida("recordatorios-saskesita", "succeeded", 1);
      expect(await alerta(c, "corrida_fallida")).toBeUndefined();

      await corrida("mantenimiento-saskesita", "failed", 1);
      expect(await alerta(c, "corrida_fallida")).toEqual({
        clave: "corrida_fallida",
        nivel: "rojo",
        texto: "Falló un proceso automático en las últimas 24 horas.",
      });
    });
  }, 60_000);

  it("cuota de subidas al 70 %: se enciende al llegar al 70 % de las subidas del día o de los MB; abajo, no", async () => {
    await enTransaccion(async (c) => {
      // B7-bis T2: sin REPEATABLE READ (ver el encabezado). Lo subido hoy por otras suites se aparta
      // a ayer dentro de esta transacción (se deshace al final): los MB del día empiezan en cero sin
      // suponer cuánto se subió. Va antes de tocar 'subidas:global', con un límite para esperar.
      await c.query("set local lock_timeout = '10s'");
      await c.query("set local session_replication_role = replica");
      await c.query(
        `with v as (select date_trunc('day', now() at time zone 'America/Mexico_City')
                             at time zone 'America/Mexico_City' as inicio_centro)
         update public.comprobantes c set subido_en = v.inicio_centro - interval '1 minute'
           from v where c.subido_en >= v.inicio_centro`,
      );
      await c.query("set local session_replication_role = origin");
      const { rows } = await c.query<{ q: { tope_subidas: number; tope_mb: number; mb: number } }>(
        "select public._cuota_subidas() as q",
      );
      const { tope_subidas: tope, tope_mb: topeMb, mb } = rows[0].q;
      expect(mb).toBeLessThan(0.7 * topeMb);
      const al70 = Math.ceil(0.7 * tope);

      async function subidas(n: number): Promise<void> {
        await c.query(
          `insert into public.rate_limits (clave, ventana_inicio, conteo)
           values ('subidas:global', to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), $1)
           on conflict (clave, ventana_inicio) do update set conteo = excluded.conteo`,
          [n],
        );
      }
      await subidas(al70 - 1);
      expect(await alerta(c, "cuota_subidas")).toBeUndefined();

      await subidas(al70);
      expect(await alerta(c, "cuota_subidas")).toEqual({
        clave: "cuota_subidas",
        nivel: "rojo",
        texto: "Las subidas de comprobantes de hoy pasan del 70 % de la cuota diaria.",
      });

      // Por MB: pocas subidas, pero comprobantes de hoy que llenan el 70 % de los MB del día. Cada
      // archivo pesa a lo más 5 MB (CHECK de tamano_bytes); van sin el trigger de los topes por pago.
      await subidas(0);
      expect(await alerta(c, "cuota_subidas")).toBeUndefined();
      const p = await sembrarPedido(c);
      const cinco = 5 * 1_048_576;
      const faltan = Math.ceil((0.7 * topeMb - mb) * 1_048_576);
      await c.query("set local session_replication_role = replica");
      await c.query(
        `insert into public.comprobantes (pago_id, archivo_url, origen, nota, tamano_bytes)
         select $1, $2 || g || '.png', 'panel', 'prueba B7 T6', $3
           from generate_series(1, $4::int) g`,
        [p.pagoIds[0], `${MARCA}/panel/${p.pagoIds[0]}-`, cinco, Math.ceil(faltan / cinco)],
      );
      await c.query("set local session_replication_role = origin");
      expect((await alerta(c, "cuota_subidas"))?.clave).toBe("cuota_subidas");
    });
  }, 60_000);
});
