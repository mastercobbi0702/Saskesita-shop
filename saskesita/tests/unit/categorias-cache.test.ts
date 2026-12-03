/**
 * obtenerCategorias (hallazgo de la fase 2, commit 2f05290): un error de
 * Supabase no debe quedar en la caché de 1 h. Si la función cacheada lo
 * convierte en `[]`, unstable_cache guarda ese `[]` y la tienda web se queda
 * sin categorías una hora. Debe LANZAR (lo que lanza no se guarda) y la
 * siguiente lectura vuelve a ir a la base.
 */
import { describe, expect, it, vi } from "vitest";

type Respuesta = { data: unknown; error: { code: string; message: string } | null };

const estado = vi.hoisted(() => ({ respuestas: [] as Respuesta[], lecturas: 0 }));

vi.mock("next/cache", () => ({
  // Como el de Next: guarda lo que resuelve; lo que lanza no se guarda.
  unstable_cache: <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => {
    let guardado: { v: R } | null = null;
    return async (...a: A): Promise<R> => {
      if (guardado) return guardado.v;
      const v = await fn(...a);
      guardado = { v };
      return v;
    };
  },
}));
vi.mock("@/lib/supabase/publico", () => {
  // Consulta encadenable: al esperarla, entrega la siguiente respuesta en cola.
  const consulta = (): unknown => {
    const q: object = new Proxy(
      {},
      {
        get: (_, clave) =>
          clave === "then"
            ? (ok: (v: unknown) => unknown) => {
                estado.lecturas++;
                return Promise.resolve(estado.respuestas.shift()).then(ok);
              }
            : () => q,
      },
    );
    return q;
  };
  return { crearClientePublico: () => ({ from: () => consulta() }) };
});

import { obtenerCategorias } from "@/lib/datos/catalogo";

const FIGURAS = { id: "c1", nombre: "Figuras", slug: "figuras", orden: 1, icono: null };

describe("obtenerCategorias · un error no se queda en la caché", () => {
  it("lanza ante el error y la siguiente lectura trae las categorías", async () => {
    estado.respuestas = [
      { data: null, error: { code: "57014", message: "statement timeout" } },
      { data: [FIGURAS], error: null },
    ];
    await expect(obtenerCategorias()).rejects.toThrow("obtenerCategorias: 57014");
    await expect(obtenerCategorias()).resolves.toEqual([FIGURAS]);
    expect(estado.lecturas).toBe(2);
  });
});
