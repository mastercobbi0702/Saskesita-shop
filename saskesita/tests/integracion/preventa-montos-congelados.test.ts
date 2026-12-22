/**
 * B7 T8 · Preventas 10: lo ya comprometido no cambia cuando la dueña edita la preventa.
 *  - Cambiar el precio o el % de anticipo en el editor (la misma escritura de la sesión de la
 *    administradora que hace `actualizarProducto`) con pedidos abiertos deja intactos el precio,
 *    el anticipo, el anticipo mínimo y el saldo de cada renglón, el pago del anticipo y el total;
 *    el saldo que se cobra al llegar es el pactado. Solo los pedidos nuevos llevan lo nuevo
 *    (T&C 3.2: el precio es el vigente al comprar).
 *  - Bajar el cupo por debajo de lo apartado (regla actual, fijada aquí): se acepta; nadie pierde
 *    su lugar ni se cancela nada; el contador público dice 0 lugares, el panel «Cupo lleno» y
 *    crear_pedido rechaza con PREVENTA_SIN_CUPO hasta que lo apartado baje del cupo nuevo.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { datos } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { apartar, crearPreventaProducto, enFila, intentarApartar, verificar } from "../helpers/fila";
import type { PedidoCreado } from "../helpers/pedido-y-pago";

interface Comprometido {
  precio: number;
  anticipo: number;
  minimo: number | null;
  saldo: number;
  total: number;
  pago: number;
}

/** Lo que el pedido ya pactó: su renglón de preventa, su total y su pago inicial. */
async function comprometido(p: PedidoCreado): Promise<Comprometido> {
  const [r] = await consultaPg<Comprometido>(
    `select i.precio_unitario::float8 as precio, i.anticipo_monto::float8 as anticipo,
            i.anticipo_minimo::float8 as minimo, i.saldo_monto::float8 as saldo,
            pe.total::float8 as total, g.monto::float8 as pago
       from public.pedido_items i
       join public.pedidos pe on pe.id = i.pedido_id
       join public.pagos g on g.id = $2
      where i.pedido_id = $1 and i.es_preventa`,
    [p.id, p.pagoId],
  );
  return r;
}

const saldoCobrado = async (pedidoId: string) =>
  (
    await consultaPg<{ monto: number }>(
      "select monto::float8 as monto from public.pagos where pedido_id = $1 and concepto = 'saldo'",
      [pedidoId],
    )
  ).map((g) => g.monto);

describe.skipIf(!credencialesPresentes())("B7 T8 · montos congelados y cupo bajado", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 90_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Como guarda el editor: la sesión de la administradora escribe en productos (RLS de la 0045). */
  async function editar(productoId: string, cambios: Record<string, unknown>) {
    const { error } = await jefa.sb.from("productos").update(cambios).eq("id", productoId);
    expect(error, error?.message).toBeNull();
  }

  it("cambiar el precio y el % de anticipo no toca lo pactado; el saldo al llegar es el de la compra", async () => {
    const p = await crearPreventaProducto({ precio: 1000 }); // anticipo 50 %
    const sinPagar = await apartar(p.varianteId, 1); // pendiente_pago: su anticipo aún no se verifica
    const enLaFila = await enFila(jefa, p.varianteId, 1); // preventa_anticipo
    const antes = { sinPagar: await comprometido(sinPagar), enLaFila: await comprometido(enLaFila) };
    expect(antes.sinPagar).toMatchObject({ precio: 1000, anticipo: 500, minimo: 500, saldo: 500 });

    await editar(p.productoId, { precio_base: 1500, anticipo_pct: 30 });

    expect(await comprometido(sinPagar)).toEqual(antes.sinPagar);
    expect(await comprometido(enLaFila)).toEqual(antes.enLaFila);

    // El anticipo pendiente se aprueba por lo que se pactó (no por el 30 % de $1,500).
    await verificar(jefa, sinPagar);
    expect(await comprometido(sinPagar)).toEqual(antes.sinPagar);

    // Al llegar, a cada una se le cobra el saldo de su compra: $500, no $1,050.
    datos(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 2 }));
    expect(await saldoCobrado(sinPagar.id)).toEqual([500]);
    expect(await saldoCobrado(enLaFila.id)).toEqual([500]);

    // Un pedido nuevo ya lleva el precio y el anticipo de ahora.
    const nuevo = await apartar(p.varianteId, 1);
    expect(await comprometido(nuevo)).toMatchObject({ precio: 1500, anticipo: 450, minimo: 450, saldo: 1050 });
  });

  it("cambiar el anticipo de % a monto fijo tampoco toca lo pactado", async () => {
    const p = await crearPreventaProducto({ precio: 800 }); // anticipo 50 % = $400
    const a = await enFila(jefa, p.varianteId, 1);
    const antes = await comprometido(a);

    await editar(p.productoId, { anticipo_pct: null, anticipo_minimo_monto: 100 });

    expect(await comprometido(a)).toEqual(antes);
    expect(antes).toMatchObject({ anticipo: 400, minimo: 400, saldo: 400 });
  });

  it("bajar el cupo por debajo de lo apartado: se acepta, nadie pierde su lugar y no hay lugares", async () => {
    const p = await crearPreventaProducto({ precio: 600, cupo: 3 });
    const dos = await enFila(jefa, p.varianteId, 2);
    const una = await enFila(jefa, p.varianteId, 1);
    const resumen = async () =>
      datos<{ piezas_apartadas: number; cupo: number; lugares_restantes: number }[]>(
        await anonimo().rpc("preventa_resumen", { p_producto_ids: [p.productoId] }),
      )[0];
    expect(await resumen()).toMatchObject({ piezas_apartadas: 3, cupo: 3, lugares_restantes: 0 });

    await editar(p.productoId, { preventa_cupo: 1 });

    // Nadie se cancela ni pierde piezas: el cupo nuevo solo frena a las que vienen.
    const abiertos = await consultaPg<{ estado: string; cantidad: number; cancelado: boolean }>(
      `select pe.estado::text as estado, i.cantidad, i.cancelado_en is not null as cancelado
         from public.pedido_items i join public.pedidos pe on pe.id = i.pedido_id
        where i.pedido_id = any ($1::uuid[]) order by i.cantidad desc`,
      [[dos.id, una.id]],
    );
    expect(abiertos).toEqual([
      { estado: "preventa_anticipo", cantidad: 2, cancelado: false },
      { estado: "preventa_anticipo", cantidad: 1, cancelado: false },
    ]);
    expect(await resumen()).toMatchObject({ piezas_apartadas: 3, cupo: 1, lugares_restantes: 0 });
    const panel = datos<{ estado: string; apartadas: number; cupo: number }[]>(
      await jefa.sb.rpc("panel_preventas", { p_producto_id: p.productoId }),
    );
    expect(panel).toMatchObject([{ estado: "cupo_lleno", apartadas: 3, cupo: 1 }]);

    const rechazo = await intentarApartar(p.varianteId, 1);
    expect(rechazo.error?.message).toBe("PREVENTA_SIN_CUPO");
    expect(JSON.parse(rechazo.error?.details ?? "{}")).toMatchObject({ lugares: 0 });

    // La de 2 piezas cancela: quedan 1 apartada y el cupo es 1 → sigue sin lugar.
    datos(await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: dos.id, p_motivo: "error_inventario" }));
    expect(await resumen()).toMatchObject({ piezas_apartadas: 1, lugares_restantes: 0 });
    expect((await intentarApartar(p.varianteId, 1)).error?.message).toBe("PREVENTA_SIN_CUPO");

    // Cuando lo apartado baja del cupo nuevo, vuelve a haber lugar.
    datos(await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: una.id, p_motivo: "error_inventario" }));
    expect(await resumen()).toMatchObject({ piezas_apartadas: 0, lugares_restantes: 1 });
    expect((await intentarApartar(p.varianteId, 1)).error).toBeNull();
  });
});
