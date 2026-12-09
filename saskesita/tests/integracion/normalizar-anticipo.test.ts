/**
 * 3k · Reversa de la tienda: normalizar_anticipo_monto_fijo.sql (spec §11 «Reversa»).
 * El formulario viejo solo guarda 30, 50 o 100 % y el carrito viejo muestra 100 %
 * sin porcentaje. Cada preventa pasa al porcentaje permitido inmediato superior.
 * Corre dentro de una transacción que se deshace.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";
import { leerSql } from "../helpers/encendido-bd";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

const CASOS = [
  { nombre: "monto de 120 sobre 300 (40 %) → 50", precio: 300, pct: null, monto: 120, esperado: 50 },
  { nombre: "monto de 30 sobre 300 (10 %) → 30", precio: 300, pct: null, monto: 30, esperado: 30 },
  { nombre: "monto de 150 sobre 300 (50 %) → 50", precio: 300, pct: null, monto: 150, esperado: 50 },
  { nombre: "75 % (del panel nuevo) → 100", precio: 300, pct: 75, monto: null, esperado: 100 },
  { nombre: "30 % no se toca", precio: 300, pct: 30, monto: null, esperado: 30 },
];

describe.skipIf(!credencialesPresentes())("normalizar_anticipo_monto_fijo.sql", () => {
  const SQL = leerSql("supabase/snippets/normalizar_anticipo_monto_fijo.sql");
  const ids: string[] = [];

  beforeAll(async () => {
    for (const caso of CASOS) ids.push((await crearVariante({ precio: caso.precio, stock: 0, esPreventa: true })).productoId);
  });

  // Sin esto las 5 preventas de prueba quedaban en el catálogo y desplazaban a las de la semilla en las e2e.
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("deja cada preventa en 30, 50 o 100 % y sin monto fijo; reporta solo lo que cambió", async () => {
    await enTransaccion(async (c) => {
      for (const [i, caso] of CASOS.entries()) {
        await c.query(
          "update public.productos set precio_base = $2, anticipo_pct = $3, anticipo_minimo_monto = $4 where id = $1",
          [ids[i], caso.precio, caso.pct, caso.monto],
        );
      }
      const cambiados = (await c.query<{ id: string }>(SQL)).rows.map((r) => r.id);
      const { rows } = await c.query<{ id: string; anticipo_pct: number; anticipo_minimo_monto: string | null }>(
        "select id, anticipo_pct, anticipo_minimo_monto from public.productos where id = any($1::uuid[])",
        [ids],
      );
      for (const [i, caso] of CASOS.entries()) {
        const fila = rows.find((r) => r.id === ids[i])!;
        expect({ caso: caso.nombre, pct: fila.anticipo_pct, monto: fila.anticipo_minimo_monto }).toEqual({
          caso: caso.nombre,
          pct: caso.esperado,
          monto: null,
        });
        expect(cambiados.includes(ids[i]), caso.nombre).toBe(caso.pct !== 30);
      }
    });
  });
});
