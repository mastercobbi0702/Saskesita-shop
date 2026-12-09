/**
 * 3i · Cargador del detalle del pedido contra la Supabase LOCAL: rondas, avisos
 * (también los descartados, con su motivo), bitácora, compensaciones por rol y
 * accesos (solo agregados, con service role). Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cargarExtrasPedido, estadoAviso, resumirAccesos } from "@/lib/datos/pedido-detalle-admin";
import { admin, anonimo, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import { pedir } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const hay = credencialesPresentes();

describe.skipIf(!hay)("cargador del detalle del pedido (3i)", () => {
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    aux = await crearAdmin("auxiliar");
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  it("trae rondas, avisos descartados con su motivo, bitácora y accesos", async () => {
    const v = await crearVariante({ precio: 640, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);

    const extras = await cargarExtrasPedido(aux.sb, p.id, [p.pagoId]);
    expect(extras).not.toBeNull();
    expect(extras!.comprobantes).toHaveLength(1);
    const recibido = extras!.avisos.find((a) => a.tipo === "pedido_recibido");
    expect(recibido, "crear_pedido encola pedido_recibido").toBeTruthy();
    // Con la tienda nueva apagada los avisos nacen descartados (3a, _encolar_aviso).
    expect(estadoAviso(recibido!)).toBe("Descartado · inactivo");
    expect(extras!.bitacora.some((e) => e.tabla === "pedidos")).toBe(true);
    // La auxiliar no lee compensaciones (RLS es_administradora): lista vacía, no error.
    expect(extras!.compensaciones).toEqual([]);

    expect(await resumirAccesos(admin(), p.id)).toMatchObject({ total: 1, vigentes: 1, ultimoUsoEn: null });
  });

  it("con un cliente sin permiso devuelve null (error), no listas vacías", async () => {
    const v = await crearVariante({ precio: 300, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    expect(await cargarExtrasPedido(anonimo(), p.id, [p.pagoId])).toBeNull();
    expect(await resumirAccesos(null, p.id)).toBeNull();
  });
});
