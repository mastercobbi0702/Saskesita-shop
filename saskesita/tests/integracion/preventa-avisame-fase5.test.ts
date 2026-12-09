/**
 * Fase 5 · contrato con «Avísame» (fase 4, «Entrega a otras fases»): la premisa
 * «sigue comprable» de una preventa pide cierre futuro y cupo libre. Sin ella,
 * «Cerrar ahora» avisaría «se abrió» y cancelar un pedido que no ocupaba cupo
 * avisaría «se liberó un lugar» con el cupo lleno. Se SALTA sin Supabase local y
 * si la base no tiene la tabla `avisame` (la fase 4 todavía no está en la base).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { consultaPg, vencerPago } from "../helpers/pedido-confiable";
import { cancelarComo } from "../helpers/pedido-y-pago";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { apartar, crearPreventaProducto } from "../helpers/fila";

describe.skipIf(!credencialesPresentes())("Fase 5 · «Avísame» en preventas", () => {
  let hayAvisame = false;

  beforeAll(async () => {
    await asegurarConfig();
    const [r] = await consultaPg<{ hay: boolean }>("select to_regclass('public.avisame') is not null as hay");
    hayAvisame = r.hay;
  }, 60_000);
  afterAll(async () => {
    await limpiarTodo(); // la fase 4 le enseñó a borrar `avisame` y sus avisos por la MARCA del correo
  }, 120_000);

  /** Apunta un correo de prueba a la preventa y devuelve el id de la suscripción. */
  async function suscribir(tipo: "preventa_lugar" | "preventa_reabre", productoId: string): Promise<string> {
    const [r] = await consultaPg<{ id: string }>(
      "insert into public.avisame (tipo, producto_id, email) values ($1, $2, $3) returning id",
      [tipo, productoId, `${MARCA}-${tipo}-${productoId.slice(0, 8)}@saskesita.test`],
    );
    return r.id;
  }
  /** Avisos encolados para esa suscripción (también los que nacen descartados con la tienda apagada). */
  async function avisosDe(avisameId: string): Promise<number> {
    const [r] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1",
      [avisameId],
    );
    return r.n;
  }

  it("«Cerrar ahora» no avisa «se abrió» a quien espera que reabran; reabrirla sí", async (ctx) => {
    if (!hayAvisame) return ctx.skip();
    const p = await crearPreventaProducto({ cierreEn: new Date(Date.now() + 3_600_000).toISOString() });
    const id = await suscribir("preventa_reabre", p.productoId);

    // Como la acción del panel (2 s antes): el trigger llama a _disparar_avisame_preventa.
    await consultaPg("update public.productos set preventa_cierre_en = now() - interval '2 seconds' where id = $1", [p.productoId]);
    expect(await avisosDe(id)).toBe(0);

    await consultaPg("update public.productos set preventa_cierre_en = now() + interval '1 day' where id = $1", [p.productoId]);
    expect(await avisosDe(id)).toBe(1);
  });

  it("cancelar un pedido que no ocupaba cupo no avisa «se liberó un lugar»; uno que sí, sí", async (ctx) => {
    if (!hayAvisame) return ctx.skip();
    const p = await crearPreventaProducto({ cupo: 1 });
    const vencido = await apartar(p.varianteId, 1);
    await vencerPago(vencido.pagoId, 1); // su pago venció: ya no cuenta para el cupo
    const ocupa = await apartar(p.varianteId, 1); // el único lugar lo tomó otra
    const id = await suscribir("preventa_lugar", p.productoId);

    await cancelarComo(vencido.id, "plazo"); // no libera nada: el cupo sigue lleno
    expect(await avisosDe(id)).toBe(0);

    await cancelarComo(ocupa.id, "clienta"); // ahora sí queda un lugar
    expect(await avisosDe(id)).toBe(1);
  });

  it("una preventa cerrada no «libera un lugar» aunque se cancele un pedido", async (ctx) => {
    if (!hayAvisame) return ctx.skip();
    const p = await crearPreventaProducto({ cupo: 1, cierreEn: new Date(Date.now() + 3_600_000).toISOString() });
    const ocupa = await apartar(p.varianteId, 1);
    const id = await suscribir("preventa_lugar", p.productoId);
    await consultaPg("update public.productos set preventa_cierre_en = now() - interval '2 seconds' where id = $1", [p.productoId]);
    await cancelarComo(ocupa.id, "clienta");
    expect(await avisosDe(id)).toBe(0);
  });
});
