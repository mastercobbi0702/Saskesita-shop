/**
 * Fase 5 · permisos (maestro §10: RPC nuevas con grants explícitos): las de panel
 * solo authenticated (revisan el rol adentro), las internas nadie, preventa_resumen
 * pública, crear_pedido sin cambios y todas con search_path vacío.
 */
import { describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { permisos } from "../helpers/preventas";

const PANEL = [
  "public.registrar_llegada_producto(uuid, integer, text)",
  "public.vista_previa_llegada_producto(uuid, integer)",
  "public.saltar_en_fila(uuid, text)",
  "public.cambiar_fecha_estimada(uuid, date, text)",
  "public.cancelar_preventa_producto(uuid, text)",
  "public.panel_preventas(uuid)",
  "public.panel_fila_preventa(uuid)",
  // B5 T7 (0049 §PV-06): «Dar plazo nuevo y avisarle» (T&C 6.9), solo la administradora.
  "public.dar_plazo_nuevo_preventa(uuid, text, text)",
];
const INTERNAS = [
  "public._apartadas_preventa(uuid, text, text)",
  "public._apartar_preventas(jsonb, text, text)",
  "public._fila_preventa(uuid, boolean)",
  "public.repartir_fila(uuid, boolean, integer, text)",
  "public._repartir_sin_esperar(uuid)",
  "public._preventa_items_cambio()",
  "public._preventa_pedido_cambio()",
  "public._preventa_producto_cambio()",
  "public._preventa_en_turno()",
  // B5 T2 y T5 (0049): los triggers de la fecha con pedidos por llegar y de «Avísame» al reactivar.
  "public._productos_fecha_con_pedidos()",
  "public._avisame_por_producto()",
  "public._avisame_por_variante()",
];

describe.skipIf(!credencialesPresentes())("RLS · fase 5", () => {
  it("las de panel: authenticated sí, anon no", async () => {
    for (const f of PANEL) expect(await permisos(f), f).toMatchObject({ anon: false, authenticated: true });
  });

  it("las internas: nadie", async () => {
    for (const f of INTERNAS) {
      expect(await permisos(f), f).toEqual({ anon: false, authenticated: false, service_role: false });
    }
    expect(await permisos("public._disparar_avisame_preventa(uuid)")).toMatchObject({ anon: false, authenticated: false });
  });

  it("preventa_resumen es pública y crear_pedido no cambió de permisos", async () => {
    expect(await permisos("public.preventa_resumen(uuid[])")).toEqual({ anon: true, authenticated: true, service_role: true });
    expect((await permisos("public.crear_pedido(jsonb)")).service_role).toBe(true);
  });

  it("todas las nuevas con security definer llevan search_path vacío", async () => {
    const nombres = [...PANEL, ...INTERNAS, "public.preventa_resumen(uuid[])"].map((f) => f.slice(7, f.indexOf("(")));
    const malas = await consultaPg<{ proname: string }>(
      `select p.proname from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname = any($1) and p.prosecdef
          and not ('search_path=""' = any (coalesce(p.proconfig, '{}')))`,
      [nombres],
    );
    expect(malas).toEqual([]);
  });
});
