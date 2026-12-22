/**
 * Fase 5 · interbloqueo entre la fila y una cancelación (spec preventas §9,
 * orden de bloqueos): 10 veces, (1) la llegada por producto y la cancelación del
 * renglón de la primera de la fila y (2) «Saltar» y la cancelación de un pedido
 * con piezas guardadas corren a la vez. Ninguna truena con 40P01 y el inventario
 * cuadra. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { reservasCuadran } from "../helpers/pedido-confiable";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";
import { codigoDe, datos } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { crearPreventaProducto, enFila, renglonDe } from "../helpers/fila";

describe.skipIf(!credencialesPresentes())("Fase 5 · carreras de la fila", () => {
  let jefa: UsuarioPrueba;
  let jefa2: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    jefa2 = await crearAdmin();
  }, 90_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("llegada contra cancelación (10 veces): sin interbloqueo y con el inventario cuadrado", async () => {
    for (let i = 0; i < 10; i++) {
      const p = await crearPreventaProducto();
      const a = await enFila(jefa, p.varianteId, 2);
      const b = await enFila(jefa, p.varianteId, 1);
      datos(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 1 }));
      const ra = await renglonDe(a.id, p.varianteId);

      const [llegada, cancelacion] = await Promise.all([
        jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 2 }),
        jefa2.sb.rpc("cancelar_preventa_renglones", {
          p_pedido_id: a.id,
          p_item_ids: [ra.id],
          p_causa: "proveedor",
          p_motivo: "El proveedor ya no la surte",
        }),
      ]);
      expect(llegada.error, `repetición ${i}: ${llegada.error?.message}`).toBeNull();
      expect(cancelacion.error, `repetición ${i}: ${cancelacion.error?.message}`).toBeNull();
      expect(await reservasCuadran([p.varianteId]), `repetición ${i}`).toEqual([]);
      expect(await renglonDe(b.id, p.varianteId), `repetición ${i}`).toMatchObject({ llegada: true });
    }
  }, 300_000);

  it("saltar contra cancelar (10 veces): sin interbloqueo y con el inventario cuadrado", async () => {
    for (let i = 0; i < 10; i++) {
      const p = await crearPreventaProducto();
      const a = await enFila(jefa, p.varianteId, 2);
      const b = await enFila(jefa, p.varianteId, 1);
      const c = await enFila(jefa, p.varianteId, 1);
      datos(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 1 })); // a: guardadas 1 de 2
      const rb = await renglonDe(b.id, p.varianteId);

      // «Saltar» a b (sin nada guardado) mientras otra cancela el pedido de a, que SÍ tiene una pieza:
      // la cancelación tiene el pedido de a y pide el inventario. Si «Saltar» tomara el inventario antes de
      // esperar los pedidos de la fila, las dos se esperarían entre sí (40P01).
      const [salto, cancelacion] = await Promise.all([
        jefa.sb.rpc("saltar_en_fila", { p_item_id: rb.id, p_motivo: "No contesta desde hace un mes" }),
        jefa2.sb.rpc("cancelar_pedido_panel", { p_pedido_id: a.id, p_motivo: CAUSA_PRUEBA }),
      ]);
      expect(cancelacion.error, `repetición ${i}: ${cancelacion.error?.message}`).toBeNull();
      // Si la cancelación gana, la pieza que soltó pudo pasar a b antes de saltarla: entonces ya no está en la
      // fila y «Saltar» responde NO_ESTA_EN_FILA. Cualquier otro error (sobre todo 40P01) es el defecto.
      expect([undefined, "NO_ESTA_EN_FILA"], `repetición ${i}: ${salto.error?.message}`).toContain(codigoDe(salto));
      expect(await reservasCuadran([p.varianteId]), `repetición ${i}`).toEqual([]);

      // La pieza liberada está en b (si le tocó antes del salto) o disponible: «Repartir» se la da a quien sigue.
      datos(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 0 }));
      const [pb, pc] = [await renglonDe(b.id, p.varianteId), await renglonDe(c.id, p.varianteId)];
      expect(pb.piezas_apartadas + pc.piezas_apartadas, `repetición ${i}`).toBe(1);
    }
  }, 300_000);
});
