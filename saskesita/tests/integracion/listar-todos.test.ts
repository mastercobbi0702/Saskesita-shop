/**
 * Contrato de listarProductos (Sección 6 §1.7 y §4.1): devuelve TODOS los
 * productos que cumplen los filtros, recorriendo páginas de 48 hasta llegar
 * al total. Lo usa el sitemap. Siembra 50 por SQL, en una sola ida, con la
 * MARCA (la limpieza los borra). Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Identidad en lugar de caché: el callback corre en cada llamada.
vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import { listarProductos } from "@/lib/datos/catalogo";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
import { DB_URL, limpiarPorMarca } from "../helpers/limpieza";

// `crearClientePublico` (usado por el catálogo) lee estas variables de entorno.
process.env.NEXT_PUBLIC_SUPABASE_URL = entorno.url;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = entorno.anonKey;

describe.skipIf(!credencialesPresentes())("Integración · listarProductos con más de 48", () => {
  beforeAll(async () => {
    const pg = new Client({ connectionString: DB_URL });
    await pg.connect();
    try {
      await pg.query(
        `with p as (
           insert into public.productos (nombre, slug, precio_base, estado)
           select $1 || ' Todos ' || g, $1 || '-todos-' || g, 100, 'activo'
             from generate_series(1, 50) g
           returning id, slug),
         v as (
           insert into public.variantes (producto_id, sku, activo)
           select id, slug || '-sku', true from p
           returning id)
         insert into public.inventario (variante_id, stock_actual, stock_reservado)
         select id, 5, 0 from v`,
        [MARCA],
      );
    } finally {
      await pg.end();
    }
  });

  afterAll(async () => {
    await limpiarPorMarca();
  });

  it("recorre las páginas de 48 y trae los 50, sin repetir", async () => {
    const todos = await listarProductos({ q: `${MARCA} todos` });
    expect(todos).toHaveLength(50);
    expect(new Set(todos.map((p) => p.id)).size).toBe(50);
  });
});
