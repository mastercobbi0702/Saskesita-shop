/**
 * 3j · El espejo TS de los días hábiles da lo mismo que la BD (0036 §A),
 * con la semilla 2026–2028 y con un día agregado por la administradora.
 * Todo corre en una transacción que se deshace. Se SALTA sin Supabase local.
 */
import { describe, expect, it } from "vitest";
import { diasHabilesEntre, finDelDiaHabil, indiceInhabiles } from "@/lib/plazos/dias-habiles";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();

const CASOS: [string, string][] = [
  ["2026-09-14T16:00:00Z", "2026-09-21T16:00:00Z"], // 16 de septiembre
  ["2026-11-13T18:00:00Z", "2026-11-20T18:00:00Z"], // tercer lunes de noviembre
  ["2026-12-23T18:00:00Z", "2027-01-05T18:00:00Z"], // 25 de diciembre y 1 de enero
  ["2027-03-24T18:00:00Z", "2027-03-31T18:00:00Z"], // Jueves y Viernes Santo de 2027
  ["2026-09-15T03:00:00Z", "2026-09-15T17:00:00Z"], // cambio de día en UTC
];

describe.skipIf(!HAY_DB)("días hábiles: TS = BD (3j)", () => {
  it("dias_habiles_entre y _mas_dias_habiles coinciden, con y sin un día agregado", async () => {
    await enTransaccion(async (c) => {
      for (const agregado of [false, true]) {
        if (agregado) {
          await c.query(
            `insert into public.dias_inhabiles (fecha, motivo, fijo)
             values ('2026-09-18', 'Vacaciones (prueba 3j)', false) on conflict (fecha) do nothing`,
          );
        }
        const { rows } = await c.query<{ fecha: string; fijo: boolean }>(
          "select fecha::text as fecha, fijo from public.dias_inhabiles",
        );
        const inh = indiceInhabiles(rows);
        for (const [desde, hasta] of CASOS) {
          for (const solo of [false, true]) {
            const r = await c.query<{ n: number }>(
              "select public.dias_habiles_entre($1::timestamptz, $2::timestamptz, $3) as n",
              [desde, hasta, solo],
            );
            expect(diasHabilesEntre(desde, hasta, inh, solo), `${desde} → ${hasta} solo=${solo}`).toBe(r.rows[0].n);
            for (const n of [0, 1, 3, 5, 10]) {
              const t = await c.query<{ t: Date }>(
                "select public._mas_dias_habiles($1::timestamptz, $2, $3) as t",
                [desde, n, solo],
              );
              expect(finDelDiaHabil(desde, n, inh, solo).toISOString(), `${desde} + ${n} solo=${solo}`).toBe(
                new Date(t.rows[0].t).toISOString(),
              );
            }
          }
        }
      }
    });
  });
});
