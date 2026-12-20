/**
 * B5 T0 · La guarda de la 0049 deja pasar la pila con la 0048 y se detiene si
 * falta algo de lo que el bloque redefine (0036/0039/0040/0042) o lo que dejó la
 * 0048 (guarda de cadena, R2). Corre SOLO el bloque `do $$` de la guarda,
 * dentro de una transacción que se deshace: para simular que falta una
 * función, la renombra en un savepoint (no toma candados de tablas).
 */
import { describe, expect, it } from "vitest";
import { leerSql } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const MIGRACION = leerSql("supabase/migrations/0049_preventas_avisame.sql");

/** El primer bloque `do $$ begin … end $$;` de la migración: la guarda. */
function guarda(): string {
  const bloque = /^do \$\$ begin\n[\s\S]*?\nend \$\$;$/m.exec(MIGRACION);
  if (!bloque) throw new Error("La 0049 no tiene su bloque de guarda");
  return bloque[0];
}

/** Lo que redefine el bloque (GUARDA_0049) y lo que dejó la 0048 (guarda de cadena). */
const PROPIAS = [
  "public._revertir_pena_preventa(uuid,date)",
  "public.descartar_oferta_retraso(uuid,text,text)",
  "public._avisame_por_inventario()",
  "public.cambiar_fecha_estimada(uuid,date,text)",
  // B5 T12 (7): tareas_hoy viene de la 0042.
  "public.tareas_hoy()",
  // B5-bis T15 (5): el cron de avisos que barre «Avísame» viene de la 0036.
  "public.disparar_avisos()",
];
const DE_LA_0048 = "public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])";

describe.skipIf(!credencialesPresentes())("0049 · guarda", () => {
  it("deja pasar la pila con la 0048", async () => {
    await enTransaccion(async (c) => {
      expect(await errorSql(c, guarda())).toBeNull();
    });
  });

  it.each([
    ...PROPIAS.map((firma) => [firma, /GUARDA_0049/] as const),
    [DE_LA_0048, /0048/] as const,
  ])("se detiene si falta %s", async (firma, motivo) => {
    await enTransaccion(async (c) => {
      await c.query(`alter function ${firma} rename to t0_guarda_0049_oculta`);
      expect(await errorSql(c, guarda())).toMatch(motivo);
    });
  });
});
