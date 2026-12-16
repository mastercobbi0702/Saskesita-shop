/**
 * Fase 5 · lecturas de la pantalla «Preventas» (spec preventas §6): conteos por
 * producto, estado derivado y la fila en orden de compra. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import { codigoDe, datos } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { apartar, crearPreventaProducto, enFila } from "../helpers/fila";

describe.skipIf(!credencialesPresentes())("Fase 5 · lecturas del panel", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 90_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("conteos, estado «llegando» y la fila en orden de compra", async () => {
    const cierre = new Date(Date.now() + 5 * 86_400_000).toISOString();
    const p = await crearPreventaProducto({ cupo: 5, cierreEn: cierre });
    const a = await enFila(jefa, p.varianteId, 1);
    const b = await enFila(jefa, p.varianteId, 1);
    const c = await apartar(p.varianteId, 1);
    await conComprobante(c.pagoId);
    datos(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 1 }));

    const [fila] = datos<Record<string, unknown>[]>(await aux.sb.rpc("panel_preventas", { p_producto_id: p.productoId }));
    expect(fila).toMatchObject({
      producto_id: p.productoId,
      cupo: 5,
      apartadas: 3,
      llegadas: 1,
      por_liquidar: 1,
      en_gracia: 0,
      esperando: 1,
      abiertos: 2,
      canceladas: 0,
      disponible: 0,
      estado: "llegando",
    });

    const det = datos<{ producto: { producto_id: string }; variantes: { id: string; disponible: number }[]; fila: Record<string, unknown>[] }>(
      await aux.sb.rpc("panel_fila_preventa", { p_producto_id: p.productoId }),
    );
    expect(det.producto.producto_id).toBe(p.productoId);
    // crearVariante pone talla «U» y color «Rosa»: panel_fila_preventa los junta con « · ».
    expect(det.variantes).toEqual([{ id: p.varianteId, descripcion: "U · Rosa", disponible: 0 }]);
    expect(det.fila.map((x) => [x.numero, x.verificado, x.en_revision])).toEqual([
      [a.numero, true, false],
      [b.numero, true, false],
      [c.numero, false, true],
    ]);
  });

  it("estados: cerrada sin abiertos es «terminada»; cupo lleno; cancelada", async () => {
    const t = await crearPreventaProducto({ cierreEn: new Date(Date.now() - 60_000).toISOString() });
    const lleno = await crearPreventaProducto({ cupo: 1 });
    await apartar(lleno.varianteId, 1);
    const cancelada = await crearPreventaProducto();
    datos(await jefa.sb.rpc("cancelar_preventa_producto", { p_producto_id: cancelada.productoId, p_nota: "El proveedor canceló" }));

    const estados = async (id: string) =>
      (datos<{ estado: string }[]>(await jefa.sb.rpc("panel_preventas", { p_producto_id: id })))[0]?.estado;
    expect(await estados(t.productoId)).toBe("terminada");
    expect(await estados(lleno.productoId)).toBe("cupo_lleno");
    expect(await estados(cancelada.productoId)).toBe("cancelada");
  });

  it("almacén no entra; un producto que no existe da producto null", async () => {
    expect(codigoDe(await almacen.sb.rpc("panel_preventas", {}))).toBe("ROL_INSUFICIENTE");
    const det = datos<{ producto: unknown; fila: unknown[] }>(
      await jefa.sb.rpc("panel_fila_preventa", { p_producto_id: "00000000-0000-0000-0000-000000000000" }),
    );
    expect(det).toMatchObject({ producto: null, fila: [] });
  });
});
