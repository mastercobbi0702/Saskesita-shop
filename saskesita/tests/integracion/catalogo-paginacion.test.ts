/**
 * C-035: paginación del catálogo público (`listarProductosPaginado`).
 *
 * Verifica que la consulta se ACOTA con `.range()` y que `hayMas` detecta la
 * página siguiente. `unstable_cache` se mockea como identidad (igual que el test
 * de catálogo). Se salta sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import { listarProductosPaginado } from "@/lib/datos/catalogo";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

// `crearClientePublico` (usado por el catálogo) lee estas variables de entorno.
process.env.NEXT_PUBLIC_SUPABASE_URL = entorno.url;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = entorno.anonKey;

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("Integración · catálogo paginado (C-035)", () => {
  beforeAll(async () => {
    // 3 productos de contado con stock, buscables por la MARCA en el nombre.
    await crearVariante({ precio: 500, stock: 5 });
    await crearVariante({ precio: 500, stock: 5 });
    await crearVariante({ precio: 500, stock: 5 });
  });
  afterAll(async () => {
    await limpiarTodo();
  });

  it("página 1 con porPagina=2 devuelve 2 productos, hayMas=true y el total (3, «de 2»)", async () => {
    const { productos, hayMas, total, totalPaginas } = await listarProductosPaginado(
      { q: MARCA },
      1,
      2,
    );
    expect(productos.length).toBe(2);
    expect(hayMas).toBe(true);
    expect(total).toBe(3);
    expect(totalPaginas).toBe(2);
  });

  it("página 2 devuelve el resto y hayMas=false", async () => {
    const { productos, hayMas } = await listarProductosPaginado(
      { q: MARCA },
      2,
      2,
    );
    expect(productos.length).toBe(1);
    expect(hayMas).toBe(false);
  });

  it("una página fuera de rango viene vacía y sin más", async () => {
    const { productos, hayMas } = await listarProductosPaginado(
      { q: MARCA },
      9,
      2,
    );
    expect(productos.length).toBe(0);
    expect(hayMas).toBe(false);
  });
});
