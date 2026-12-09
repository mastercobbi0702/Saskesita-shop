/**
 * 3j · Lecturas de Productos de la fase 3 contra la Supabase LOCAL: una preventa
 * con un pedido abierto no puede pasar a contado (§8.6) y deja de contar al
 * cancelarse el pedido. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { contarPreventasAbiertas } from "@/lib/datos/productos-admin";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { pedir, sql } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("Productos de la fase 3 (3j)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  it("cuenta los renglones de preventa abiertos y deja de contarlos al cancelar el pedido", async () => {
    const fecha = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
    const v = await crearVariante({ precio: 800, stock: 5, esPreventa: true, anticipoPct: 30, fechaEstimada: fecha });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      email: `${MARCA}-prod3j@saskesita.test`,
      cp: "39300",
    });

    expect(await contarPreventasAbiertas(jefa.sb, v.productoId)).toBe(1);

    await sql(
      `update public.pedidos set estado = 'cancelado', cancelado_origen = 'panel', cancelado_en = now()
        where id = $1`,
      [p.id],
    );
    expect(await contarPreventasAbiertas(jefa.sb, v.productoId)).toBe(0);
  });

  it("un producto de contado no tiene preventas abiertas", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email: `${MARCA}-prod3j-b@saskesita.test`, cp: "39300" });
    expect(await contarPreventasAbiertas(jefa.sb, v.productoId)).toBe(0);
  });
});
