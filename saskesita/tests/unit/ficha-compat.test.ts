/**
 * P8 · versión de compatibilidad de la ficha (Sección 6 §1.7), sin base.
 *
 * Con un cliente público falso se fija el contrato de
 * `obtenerProductoPorSlug`:
 *  - con M1 aplicada, una sola consulta que ya trae fabricante, serie y
 *    especificaciones;
 *  - si la base aún no tiene M1 (42703 columna o PGRST200 relación), repite el
 *    select anterior, registra `catalogo.migracion_faltante` y devuelve los
 *    campos nuevos en null;
 *  - cualquier otro error LANZA (antes se cacheaba un null 60 s y la ficha daba
 *    404 aunque el producto existiera);
 *  - sin fila, null.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Respuesta = {
  data: unknown;
  error: { code: string; message: string } | null;
};

const estado = vi.hoisted(() => ({
  respuestas: [] as Respuesta[],
  consultas: [] as string[],
  log: vi.fn(),
}));

vi.mock("next/cache", () => ({
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock("@/lib/log", () => ({
  log: (...args: unknown[]) => estado.log(...args),
}));
vi.mock("@/lib/supabase/publico", () => ({
  crearClientePublico: () => ({
    from: () => ({
      select: (columnas: string) => {
        estado.consultas.push(columnas);
        const respuesta = estado.respuestas.shift();
        const builder = {
          eq: () => builder,
          maybeSingle: async () => respuesta,
        };
        return builder;
      },
    }),
  }),
}));

import { obtenerProductoPorSlug } from "@/lib/datos/catalogo";

const FILA_ANTERIOR = {
  id: "p1",
  nombre: "Figura Nezuko",
  slug: "figura-nezuko",
  descripcion: null,
  marca: "Good Smile",
  atributos: [],
  precio_base: 900,
  es_preventa: false,
  anticipo_pct: null,
  fecha_estimada_llegada: null,
  imagenes: [],
  categorias: { nombre: "Figuras", slug: "figuras", icono: null },
  variantes: [],
};

const FILA_M1 = {
  ...FILA_ANTERIOR,
  escala: "1/7",
  altura_cm: 25.5,
  material: "PVC",
  pais_origen: "Japón",
  fabricante: { nombre: "Good Smile Company", slug: "good-smile-company" },
  franquicia: { nombre: "Kimetsu no Yaiba", slug: "kimetsu-no-yaiba" },
};

describe("obtenerProductoPorSlug · compatibilidad con M1", () => {
  beforeEach(() => {
    estado.respuestas = [];
    estado.consultas = [];
    estado.log.mockReset();
  });

  it("con M1 aplicada hace una sola consulta y devuelve las especificaciones", async () => {
    estado.respuestas = [{ data: FILA_M1, error: null }];
    const p = await obtenerProductoPorSlug("figura-nezuko");
    expect(estado.consultas).toHaveLength(1);
    expect(estado.consultas[0]).toContain("fabricante:fabricantes(nombre,slug)");
    expect(p).toMatchObject({
      fabricante: { nombre: "Good Smile Company", slug: "good-smile-company" },
      franquicia: { nombre: "Kimetsu no Yaiba", slug: "kimetsu-no-yaiba" },
      escala: "1/7",
      alturaCm: 25.5,
      material: "PVC",
      paisOrigen: "Japón",
      marca: "Good Smile",
    });
    expect(estado.log).not.toHaveBeenCalled();
  });

  it.each(["42703", "PGRST200"])(
    "si la base responde %s repite el select anterior y lo registra",
    async (codigo) => {
      estado.respuestas = [
        { data: null, error: { code: codigo, message: "falta M1" } },
        { data: FILA_ANTERIOR, error: null },
      ];
      const p = await obtenerProductoPorSlug("figura-nezuko");
      expect(estado.consultas).toHaveLength(2);
      expect(estado.consultas[1]).not.toContain("escala");
      expect(estado.consultas[1]).not.toContain("fabricantes");
      expect(p).toMatchObject({
        nombre: "Figura Nezuko",
        fabricante: null,
        franquicia: null,
        escala: null,
        alturaCm: null,
        material: null,
        paisOrigen: null,
      });
      expect(estado.log).toHaveBeenCalledWith(
        "error",
        "catalogo.migracion_faltante",
        { codigo, consulta: "ficha" },
      );
    },
  );

  it("cualquier otro error lanza en lugar de devolver null", async () => {
    estado.respuestas = [
      { data: null, error: { code: "57014", message: "statement timeout" } },
    ];
    await expect(obtenerProductoPorSlug("figura-nezuko")).rejects.toThrow(
      /57014/,
    );
    expect(estado.consultas).toHaveLength(1);
  });

  it("si la compatibilidad también falla, lanza", async () => {
    estado.respuestas = [
      { data: null, error: { code: "42703", message: "falta M1" } },
      { data: null, error: { code: "08006", message: "sin conexión" } },
    ];
    await expect(obtenerProductoPorSlug("figura-nezuko")).rejects.toThrow(
      /08006/,
    );
  });

  it("sin fila devuelve null", async () => {
    estado.respuestas = [{ data: null, error: null }];
    expect(await obtenerProductoPorSlug("no-existe")).toBeNull();
  });
});
