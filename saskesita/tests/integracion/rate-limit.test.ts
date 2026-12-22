/**
 * Pruebas de INTEGRACIÓN del rate limiting de aplicación (SEC-6.7) contra la
 * Supabase LOCAL. Ejercitan la RPC `consumir_rate_limit` (migración 0020):
 * con un máximo de 2 por ventana, los dos primeros consumos están PERMITIDOS
 * (true) y el tercero se RECHAZA (false).
 *
 * B7: la ventana es FIJA y se alinea al minuto del reloj de la base. Si los tres
 * consumos se hacían en llamadas sueltas y la prueba caía en el cambio de minuto,
 * el tercero entraba a la ventana nueva y salía permitido (se reprodujo apuntando
 * las llamadas al borde del minuto: true, true, true). Ahora van en UNA
 * transacción, donde `now()` no avanza: siempre caen en la misma ventana. La
 * transacción se deshace, así que no deja filas.
 */
import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("Integración · rate limiting (SEC-6.7)", () => {
  it("permite hasta el máximo de la ventana y rechaza el siguiente", async () => {
    const c = new Client({ connectionString: DB_URL });
    await c.connect();
    try {
      await c.query("begin");
      const permitidos: boolean[] = [];
      for (let i = 0; i < 3; i++) {
        const { rows } = await c.query<{ ok: boolean }>(
          "select public.consumir_rate_limit($1, 2, 60) as ok",
          [`${MARCA}-limite`],
        );
        permitidos.push(rows[0].ok);
      }
      // Con p_max = 2: consumo 1 → true, consumo 2 → true, consumo 3 → false.
      expect(permitidos).toEqual([true, true, false]);
    } finally {
      await c.query("rollback");
      await c.end();
    }
  });

  it("la API la ejecuta con service role (el camino de limitePorIp)", async () => {
    const sb = admin();
    const clave = `${MARCA}-api`;
    const { data, error } = await sb.rpc("consumir_rate_limit", {
      p_clave: clave,
      p_max: 1,
      p_ventana_seg: 60,
    });
    await sb.from("rate_limits").delete().eq("clave", clave);
    expect(error).toBeNull();
    expect(data).toBe(true);
  });
});
