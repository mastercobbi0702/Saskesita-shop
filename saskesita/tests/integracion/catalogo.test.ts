/**
 * Pruebas de INTEGRACIÓN de la capa de datos del catálogo
 * (`src/lib/datos/catalogo.ts`) contra la Supabase LOCAL.
 *
 * Regla de negocio bajo prueba (Anexo A.4 de la Sección 6): `listarProductos`
 * LISTA al final, marcados como no comprables, los productos de CONTADO sin
 * stock disponible, salvo con el interruptor apagado (`incluirAgotados:
 * false`); las PREVENTAS se listan aunque no tengan stock físico. El stock disponible
 * descuenta la reserva (stock_actual − stock_reservado) y alimenta el badge
 * "¡Últimas piezas!" de la tarjeta vía `stockTotal`.
 *
 * `unstable_cache` de Next se mockea como identidad: fuera del servidor de
 * Next no hay incremental cache y además así cada llamada lee la BD real (sin
 * memoización entre casos). El cliente público lee las credenciales de
 * `process.env`, que fijamos desde el helper de entorno.
 *
 * Se SALTAN si no hay credenciales (CI sin Docker).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Identidad en lugar de caché: el callback corre en cada llamada.
vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import { listarProductos } from "@/lib/datos/catalogo";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
import { crearVariante, limpiarTodo, type Variante } from "../helpers/siembra";

// `crearClientePublico` (usado por el catálogo) lee estas variables de entorno.
process.env.NEXT_PUBLIC_SUPABASE_URL = entorno.url;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = entorno.anonKey;

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("Integración · listarProductos (catálogo)", () => {
  let contadoConStock: Variante;
  let contadoAgotado: Variante;
  let preventaSinStock: Variante;
  let contadoPocoStock: Variante; // 3 físicas, 1 reservada → 2 disponibles
  let contadoTodoReservado: Variante; // 2 físicas, 2 reservadas → 0 disponibles

  beforeAll(async () => {
    contadoConStock = await crearVariante({ precio: 500, stock: 5 });
    contadoAgotado = await crearVariante({ precio: 500, stock: 0 });
    preventaSinStock = await crearVariante({
      precio: 900,
      stock: 0,
      esPreventa: true, // anticipo 50% por defecto en la siembra
    });
    contadoPocoStock = await crearVariante({ precio: 300, stock: 3 });
    await admin()
      .from("inventario")
      .update({ stock_reservado: 1 })
      .eq("variante_id", contadoPocoStock.varianteId);
    contadoTodoReservado = await crearVariante({ precio: 300, stock: 2 });
    await admin()
      .from("inventario")
      .update({ stock_reservado: 2 })
      .eq("variante_id", contadoTodoReservado.varianteId);
  });

  afterAll(async () => {
    await limpiarTodo();
  });

  /** Lista solo los productos de ESTA corrida (búsqueda por la MARCA). */
  async function listaMarcada(extra: Record<string, unknown> = {}) {
    return listarProductos({ q: MARCA, ...extra });
  }

  it("lista los agotados de contado al final, marcados como no comprables (Anexo A.4)", async () => {
    const lista = await listaMarcada();
    const ids = lista.map((p) => p.id);
    expect(ids).toContain(contadoConStock.productoId);
    expect(ids).toContain(preventaSinStock.productoId); // preventa: visible sin stock
    expect(lista.find((p) => p.id === contadoAgotado.productoId)).toMatchObject({
      agotado: true,
      comprable: false,
      motivoNoComprable: "agotado",
    });
    // Ningún comprable va después del primer no comprable.
    const primero = lista.findIndex((p) => p.comprable === false);
    expect(lista.slice(primero).every((p) => p.comprable === false)).toBe(true);
  });

  it("con el interruptor apagado (incluirAgotados=false) no lista los agotados de contado", async () => {
    const ids = (await listaMarcada({ incluirAgotados: false })).map((p) => p.id);
    expect(ids).toContain(preventaSinStock.productoId);
    expect(ids).not.toContain(contadoAgotado.productoId);
    expect(ids).not.toContain(contadoTodoReservado.productoId);
  });

  it("la preventa sin stock sale marcada como preventa, no como agotada, con su anticipo", async () => {
    const preventa = (await listaMarcada()).find(
      (p) => p.id === preventaSinStock.productoId,
    );
    expect(preventa).toBeDefined();
    expect(preventa!.preventa).toBe(true);
    expect(preventa!.agotado).toBe(false); // agotado solo aplica a contado
    expect(preventa!.stockTotal).toBe(0);
    // El monto para apartar, no el porcentaje (Sección 6 §1.7): 50 % de 900.
    expect(preventa!.anticipo).toBe("Apártala con $450.00");
  });

  it("el stock visible descuenta la reserva: 3 físicas − 1 reservada = stockTotal 2", async () => {
    const poco = (await listaMarcada()).find(
      (p) => p.id === contadoPocoStock.productoId,
    );
    expect(poco).toBeDefined();
    // stockTotal ≤ 3 es lo que enciende el badge "¡Últimas piezas!" en la tarjeta.
    expect(poco!.stockTotal).toBe(2);
    expect(poco!.agotado).toBe(false);
  });

  it("un contado con TODO el stock reservado cuenta como agotado (no comprable)", async () => {
    const todo = (await listaMarcada()).find((p) => p.id === contadoTodoReservado.productoId);
    expect(todo).toMatchObject({ comprable: false, stockTotal: 0 });
  });

  it("el filtro `disponibles` además oculta las preventas sin existencias", async () => {
    const ids = (await listaMarcada({ disponibles: true })).map((p) => p.id);
    expect(ids).toContain(contadoConStock.productoId);
    expect(ids).toContain(contadoPocoStock.productoId);
    expect(ids).not.toContain(preventaSinStock.productoId); // sin stock real
  });

  it("el filtro `preventa` regresa solo preventas", async () => {
    const lista = await listaMarcada({ preventa: true });
    const ids = lista.map((p) => p.id);
    expect(ids).toContain(preventaSinStock.productoId);
    expect(ids).not.toContain(contadoConStock.productoId);
    expect(lista.every((p) => p.preventa)).toBe(true);
  });
});
