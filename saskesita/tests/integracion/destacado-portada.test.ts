/**
 * Sección 3 §6 · el héroe lee el producto destacado (M1, fase 7a) con su
 * serie; sin foto no hay héroe destacado. Cambia un dato global de la base
 * local (destacado_portada es único): guarda el de antes y lo regresa.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import { obtenerDestacadoPortada } from "@/lib/datos/catalogo";
import { credencialesPresentes, entorno, MARCA } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

process.env.NEXT_PUBLIC_SUPABASE_URL = entorno.url;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = entorno.anonKey;

async function destacar(id: string): Promise<void> {
  await consultaPg("update public.productos set destacado_portada = false where destacado_portada");
  await consultaPg("update public.productos set destacado_portada = true where id = $1", [id]);
}

describe.skipIf(!credencialesPresentes())("Integración · destacado del héroe", () => {
  let previo: string | null = null;
  beforeAll(async () => {
    previo = (await consultaPg<{ id: string }>("select id from public.productos where destacado_portada"))[0]?.id ?? null;
  });
  afterAll(async () => {
    await consultaPg("update public.productos set destacado_portada = false where destacado_portada");
    if (previo) await consultaPg("update public.productos set destacado_portada = true where id = $1", [previo]);
    await limpiarTodo();
  });

  it("devuelve el destacado con su foto y su serie", async () => {
    const v = await crearVariante({ precio: 700, stock: 3 });
    const [serie] = await consultaPg<{ id: string }>(
      "insert into public.franquicias (nombre, slug) values ($1, $2) returning id",
      [`${MARCA} Sailor Moon`, `${MARCA}-sailor-moon`],
    );
    await consultaPg("update public.productos set imagenes = $2, franquicia_id = $3 where id = $1", [
      v.productoId,
      ["/stickers/saskesita-05.png"],
      serie.id,
    ]);
    await destacar(v.productoId);
    const d = await obtenerDestacadoPortada();
    expect(d?.producto.id).toBe(v.productoId);
    expect(d?.producto.imagen).toBe("/stickers/saskesita-05.png");
    expect(d?.serie).toBe(`${MARCA} Sailor Moon`);
  });

  it("sin foto no hay héroe destacado", async () => {
    const v = await crearVariante({ precio: 700, stock: 3 });
    await destacar(v.productoId);
    expect(await obtenerDestacadoPortada()).toBeNull();
  });
});
