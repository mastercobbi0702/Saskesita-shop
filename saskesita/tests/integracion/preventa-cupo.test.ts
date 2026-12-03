/**
 * Fase 5 · reglas al apartar (spec preventas §2 y §9): cierre exacto, cupo con
 * sus lugares, límite por persona por correo o teléfono, el conteo (qué ocupa
 * cupo y qué no), un pedido cancelado libera su lugar y la carrera por el último
 * lugar. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { consultaPg, enTransaccion, errorSql, vencerPago } from "../helpers/pedido-confiable";
import { cancelarComo } from "../helpers/pedido-y-pago";
import { payloadPedido, asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { apartar, crearPreventaProducto, enFila, intentarApartar, telefonoPrueba } from "../helpers/fila";

const HAY_DB = credencialesPresentes();

function detalle(e: { details?: string | null } | null): Record<string, unknown> {
  return JSON.parse(e?.details ?? "{}");
}

describe.skipIf(!HAY_DB)("Fase 5 · cierre, cupo y límite al apartar", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 60_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("cierre exacto: now() >= cierre es PREVENTA_CERRADA; antes del cierre se aparta", async () => {
    const abierta = await crearPreventaProducto({ cierreEn: new Date(Date.now() + 3_600_000).toISOString() });
    await expect(apartar(abierta.varianteId)).resolves.toBeTruthy();

    const p = await crearPreventaProducto();
    await enTransaccion(async (c) => {
      // now() es la hora de la transacción: el cierre queda IGUAL a now().
      await c.query("update public.productos set preventa_cierre_en = now() where id = $1", [p.productoId]);
      const payload = payloadPedido([{ variante_id: p.varianteId, cantidad: 1 }]);
      expect(await errorSql(c, "select public.crear_pedido($1::jsonb)", [JSON.stringify(payload)])).toMatch(
        /PREVENTA_CERRADA/,
      );
    });
  });

  it("cupo: el que no cabe recibe PREVENTA_SIN_CUPO con los lugares que quedan", async () => {
    const p = await crearPreventaProducto({ cupo: 3 });
    await apartar(p.varianteId, 2);
    const r = await intentarApartar(p.varianteId, 2);
    expect(r.error?.message).toBe("PREVENTA_SIN_CUPO");
    expect(detalle(r.error)).toMatchObject({ lugares: 1, variantes: [p.varianteId] });
    await expect(apartar(p.varianteId, 1)).resolves.toBeTruthy();
  });

  it("límite por persona: suma sus pedidos por correo y por teléfono", async () => {
    const p = await crearPreventaProducto({ limite: 2 });
    const correo = `${MARCA}-limite@saskesita.test`;
    const tel = telefonoPrueba();
    await apartar(p.varianteId, 1, { email: correo, extra: { telefono: tel } });

    const mismoCorreo = await intentarApartar(p.varianteId, 2, { email: correo });
    expect(mismoCorreo.error?.message).toBe("PREVENTA_LIMITE_PERSONA");
    expect(detalle(mismoCorreo.error)).toMatchObject({ limite: 2, ya: 1 });

    const mismoTelefono = await intentarApartar(p.varianteId, 2, {
      email: `${MARCA}-otro-correo@saskesita.test`,
      extra: { telefono: tel },
    });
    expect(mismoTelefono.error?.message).toBe("PREVENTA_LIMITE_PERSONA");

    // Otra persona sí puede.
    await expect(apartar(p.varianteId, 2)).resolves.toBeTruthy();
  });

  it("el cupo cuenta anticipos aprobados y pagos vigentes o en revisión; no los vencidos ni los cancelados", async () => {
    const p = await crearPreventaProducto({ cupo: 10 });
    await enFila(jefa, p.varianteId, 1); // aprobado
    await apartar(p.varianteId, 2); // pendiente vigente
    const vencido = await apartar(p.varianteId, 3);
    await vencerPago(vencido.pagoId, 1); // pendiente vencido: no cuenta
    const cancelado = await apartar(p.varianteId, 4);
    await cancelarComo(cancelado.id, "plazo"); // cancelado: no cuenta

    const { data, error } = await anonimo().rpc("preventa_resumen", { p_producto_ids: [p.productoId] });
    expect(error).toBeNull();
    expect(data).toEqual([{ producto_id: p.productoId, piezas_apartadas: 3, cupo: 10, lugares_restantes: 7 }]);
  });

  it("un pedido cancelado libera su lugar", async () => {
    const p = await crearPreventaProducto({ cupo: 1 });
    const a = await apartar(p.varianteId, 1);
    expect((await intentarApartar(p.varianteId, 1)).error?.message).toBe("PREVENTA_SIN_CUPO");
    await cancelarComo(a.id, "plazo");
    await expect(apartar(p.varianteId, 1)).resolves.toBeTruthy();
  });

  it("carrera por el último lugar (10 veces): una compra gana y la otra recibe PREVENTA_SIN_CUPO", async () => {
    for (let i = 0; i < 10; i++) {
      const p = await crearPreventaProducto({ cupo: 1 });
      const [x, y] = await Promise.all([intentarApartar(p.varianteId, 1), intentarApartar(p.varianteId, 1)]);
      const codigos = [x.error?.message ?? "ok", y.error?.message ?? "ok"].sort();
      expect(codigos, `repetición ${i}`).toEqual(["PREVENTA_SIN_CUPO", "ok"]);
      const [r] = await consultaPg<{ n: number }>(
        `select count(*)::int as n from public.pedido_items i join public.variantes v on v.id = i.variante_id
          where v.producto_id = $1`,
        [p.productoId],
      );
      expect(r.n, `repetición ${i}: un solo renglón`).toBe(1);
    }
  }, 120_000);

  it("preventa_resumen no expone pedidos y acota a 100 ids", async () => {
    const p = await crearPreventaProducto({ cupo: 5 });
    const { data } = await anonimo().rpc("preventa_resumen", { p_producto_ids: [p.productoId] });
    expect(Object.keys((data as Record<string, unknown>[])[0]).sort()).toEqual(
      ["cupo", "lugares_restantes", "piezas_apartadas", "producto_id"],
    );
    const muchos = Array.from({ length: 101 }, () => p.productoId);
    const r = await anonimo().rpc("preventa_resumen", { p_producto_ids: muchos });
    expect(r.data).toEqual([]);
  });
});
