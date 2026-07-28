import { describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";

/**
 * C-019: `consumir_rate_limit` autopurga las ventanas viejas de la misma clave,
 * para que la tabla `rate_limits` no crezca sin acotar.
 *
 * Se SALTA si no hay Supabase local.
 */
describe.skipIf(!credencialesPresentes())(
  "Integración · autopurga de rate_limits (0029 · C-019)",
  () => {
    it("al consumir el límite, borra las ventanas anteriores de esa clave", async () => {
      const a = admin();
      const clave = `${MARCA}-purga`;

      // Sembramos una ventana ANTIGUA a mano (como si fuera de hace una hora).
      await a.from("rate_limits").insert({
        clave,
        ventana_inicio: new Date(Date.now() - 3600_000).toISOString(),
        conteo: 5,
      });

      // Consumir el límite (ventana actual) debe purgar la vieja.
      const { data: permitido, error } = await a.rpc("consumir_rate_limit", {
        p_clave: clave,
        p_max: 20,
        p_ventana_seg: 60,
      });
      expect(error).toBeNull();
      expect(permitido).toBe(true);

      // Solo debe quedar la ventana en curso (la vieja se purgó).
      const { data: filas } = await a
        .from("rate_limits")
        .select("conteo, ventana_inicio")
        .eq("clave", clave);
      expect((filas ?? []).length).toBe(1);
      expect((filas ?? [])[0].conteo).toBe(1);

      // Limpieza.
      await a.from("rate_limits").delete().eq("clave", clave);
    });
  },
);
