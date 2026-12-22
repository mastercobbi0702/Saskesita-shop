/**
 * B5 T0 · La guarda de la 0049 deja pasar la pila con la 0048 y se detiene si
 * falta algo de lo que el bloque toma de 0036/0039/0040/0042 o lo que dejó la
 * 0048 (guarda de cadena, R2). Corre SOLO el bloque `do $$` de la guarda,
 * dentro de una transacción que se deshace: para simular que falta una
 * función, la renombra dentro de la transacción, que se deshace (no toma
 * candados de tablas).
 *
 * B5-bis T17: además, la 0049 completa se aplica dos veces seguidas dentro de
 * una transacción que se deshace (re-ejecutable, R2). Esa prueba sí toma
 * candados fuertes (compensaciones, productos, variantes e inventario), así que,
 * como las reversas, corre solo con PRUEBA_ENCENDIDO=1 y sin otras suites:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/guarda-0049.test.ts
 */
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const MIGRACION = leerSql("supabase/migrations/0049_preventas_avisame.sql");

/** El primer bloque `do $$ begin … end $$;` de la migración: la guarda. */
function guarda(): string {
  const bloque = /^do \$\$ begin\n[\s\S]*?\nend \$\$;$/m.exec(MIGRACION);
  if (!bloque) throw new Error("La 0049 no tiene su bloque de guarda");
  return bloque[0];
}

/** Lo que el bloque toma de 0036/0039/0040/0042 (GUARDA_0049) y lo que dejó la 0048 (guarda de cadena). */
const PROPIAS = [
  "public._revertir_pena_preventa(uuid,date)",
  "public.descartar_oferta_retraso(uuid,text,text)",
  "public._avisame_por_inventario()",
  "public.cambiar_fecha_estimada(uuid,date,text)",
  // B5 T12 (7): tareas_hoy viene de la 0042.
  "public.tareas_hoy()",
  // B5-bis T15 (5): el cron de avisos que barre «Avísame» viene de la 0036.
  "public.disparar_avisos()",
  // B7 T0 (2): el disparo de preventa de la 0039, que la 0049 redefine (en orden de id).
  "public._disparar_avisame_preventa(uuid)",
  // B7-quater T1 ([7]): «Lo de existencia» del panel, de la 0036, que la 0049 redefine (vacío = ahora).
  "public.enviar_existencia_mixto(uuid,text,timestamptz,text)",
];
const DE_LA_0048 = "public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])";
/** B7-ter T1 (1): la regla aplicada de la preventa vencida (0047 §9). */
const DE_LA_0047 = "public._regla_vencida_aplicada(uuid)";
/** Revisión de B7-ter T1: la preventa caída y la fecha límite del saldo (0047 §9). */
const DE_LA_0047_REVISION = ["public._preventa_caida(uuid)", "public._limite_saldo_vencido(uuid)"];

describe.skipIf(!credencialesPresentes())("0049 · guarda", () => {
  it("deja pasar la pila con la 0048", async () => {
    await enTransaccion(async (c) => {
      expect(await errorSql(c, guarda())).toBeNull();
    });
  });

  it.each([
    ...PROPIAS.map((firma) => [firma, /GUARDA_0049/] as const),
    [DE_LA_0048, /0048/] as const,
    [DE_LA_0047, /0047 \(_regla_vencida_aplicada\)/] as const,
    ...DE_LA_0047_REVISION.map((firma) => [firma, /0047 \(_preventa_caida y _limite_saldo_vencido\)/] as const),
  ])("se detiene si falta %s", async (firma, motivo) => {
    await enTransaccion(async (c) => {
      await c.query(`alter function ${firma} rename to t0_guarda_0049_oculta`);
      expect(await errorSql(c, guarda())).toMatch(motivo);
    });
  });

  // Candados fuertes: solo con PRUEBA_ENCENDIDO=1, sola (ver arriba).
  it.skipIf(process.env.PRUEBA_ENCENDIDO !== "1")(
    "la 0049 completa se aplica dos veces seguidas sin error (re-ejecutable, R2)",
    async () => {
      const completa = sinTransaccion(MIGRACION);
      await enTransaccion(async (c) => {
        expect(await errorSql(c, completa)).toBeNull();
        expect(await errorSql(c, completa)).toBeNull();
      });
    },
    60_000,
  );
});
