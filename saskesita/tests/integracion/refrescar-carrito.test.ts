/**
 * B2 T7 · A/H1 · `leerVariantesFrescas(ids)` contra la Supabase LOCAL con la
 * llave anon (la misma que usa la tienda web, sin caché).
 *
 * Es lo que el carrito compara con lo guardado en localStorage:
 *  - precio = precio_override ?? precio_base;
 *  - stock = stock_actual − stock_reservado (nunca negativo);
 *  - producto inactivo, variante inactiva o id que no existe → disponible:false;
 *  - ids que no son UUID o más de 20 → error (y la acción responde ok:false).
 */
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { leerVariantesFrescas } from "@/lib/datos/carrito-fresco";
import { refrescarCarritoAction } from "@/lib/datos/acciones-refresco";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, entorno } from "../helpers/entorno";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

// `crearClientePublico` lee estas variables de entorno.
process.env.NEXT_PUBLIC_SUPABASE_URL = entorno.url;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = entorno.anonKey;

const NO_EXISTE = "00000000-0000-4000-8000-000000000000";

describe.skipIf(!credencialesPresentes())("Integración · leerVariantesFrescas (B2 T7)", () => {
  afterAll(async () => {
    await limpiarTodo();
  });

  it("el precio es override ?? base y el stock es actual − reservado", async () => {
    const base = await crearVariante({ precio: 500, stock: 5 });
    const override = await crearVariante({ precio: 500, precioOverride: 450, stock: 4 });
    await admin().from("inventario").update({ stock_reservado: 3 }).eq("variante_id", override.varianteId);

    const frescos = await leerVariantesFrescas([base.varianteId, override.varianteId]);
    const de = (id: string) => frescos.find((f) => f.varianteId === id);
    expect(de(base.varianteId)).toMatchObject({ disponible: true, precio: 500, stock: 5, esPreventa: false });
    expect(de(override.varianteId)).toMatchObject({ disponible: true, precio: 450, stock: 1 });
  });

  it("preventa: anticipo, fecha estimada y es_preventa tal como los cobra crear_pedido", async () => {
    const pct = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 30, fechaEstimada: "2027-03-15" });
    const monto = await crearVariante({ precio: 1200, stock: 0, esPreventa: true, anticipoMinimoMonto: 250 });

    const frescos = await leerVariantesFrescas([pct.varianteId, monto.varianteId]);
    expect(frescos.find((f) => f.varianteId === pct.varianteId)).toMatchObject({
      disponible: true,
      precio: 1000,
      stock: 0,
      esPreventa: true,
      anticipoPct: 30,
      anticipoMinimoMonto: null,
      fechaEstimada: "2027-03-15",
    });
    expect(frescos.find((f) => f.varianteId === monto.varianteId)).toMatchObject({
      esPreventa: true,
      anticipoPct: null,
      anticipoMinimoMonto: 250,
    });
  });

  it("producto inactivo, variante inactiva o id inexistente → disponible:false", async () => {
    const inactivo = await crearVariante({ precio: 300, estado: "inactivo" });
    const varianteApagada = await crearVariante({ precio: 300, activo: false });
    const bien = await crearVariante({ precio: 300 });

    const frescos = await leerVariantesFrescas([inactivo.varianteId, varianteApagada.varianteId, NO_EXISTE, bien.varianteId]);
    expect(frescos).toHaveLength(4);
    const de = (id: string) => frescos.find((f) => f.varianteId === id);
    expect(de(inactivo.varianteId)?.disponible).toBe(false);
    expect(de(varianteApagada.varianteId)?.disponible).toBe(false);
    expect(de(NO_EXISTE)?.disponible).toBe(false);
    expect(de(bien.varianteId)?.disponible).toBe(true);
  });

  it("ids que no son UUID o más de 20 → error", async () => {
    await expect(leerVariantesFrescas(["no-es-uuid"])).rejects.toThrow();
    await expect(leerVariantesFrescas(Array.from({ length: 21 }, () => NO_EXISTE))).rejects.toThrow();
    await expect(leerVariantesFrescas([])).resolves.toEqual([]);
  });

  it("la acción pública valida igual y responde ok:false sin lanzar", async () => {
    expect(await refrescarCarritoAction(["no-es-uuid"])).toEqual({ ok: false });
    expect(await refrescarCarritoAction(Array.from({ length: 21 }, () => NO_EXISTE))).toEqual({ ok: false });
    expect(await refrescarCarritoAction("x" as unknown as string[])).toEqual({ ok: false });
    const bien = await crearVariante({ precio: 320, stock: 2 });
    const r = await refrescarCarritoAction([bien.varianteId]);
    expect(r).toEqual({ ok: true, frescos: [expect.objectContaining({ varianteId: bien.varianteId, precio: 320, stock: 2 })] });
  });
});
