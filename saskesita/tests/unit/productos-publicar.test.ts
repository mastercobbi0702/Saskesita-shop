/** Fase 6 · qué le falta a un producto para publicarse (spec panel-hoy §6; supuesto 7). */
import { describe, expect, it } from "vitest";
import { errorAlPublicar, faltaParaPublicar, textoFaltantes } from "@/lib/productos/publicar";

const COMPLETO = { estado: "activo" as const, imagenes: ["https://ejemplo.test/1.png"], paisOrigen: "Japón" };

describe("publicar un producto", () => {
  it("dice qué falta, en orden", () => {
    expect(faltaParaPublicar(COMPLETO)).toEqual([]);
    expect(faltaParaPublicar({ imagenes: [], paisOrigen: "  " })).toEqual(["una foto", "el país de origen"]);
    expect(faltaParaPublicar({ imagenes: [], paisOrigen: null })).toEqual(["una foto", "el país de origen"]);
    expect(textoFaltantes(["una foto", "el país de origen"])).toBe("una foto y el país de origen");
    expect(textoFaltantes(["una foto"])).toBe("una foto");
  });

  it("bloquea solo al crear activo o al pasar a activo", () => {
    const sinNada = { ...COMPLETO, imagenes: [], paisOrigen: null };
    expect(errorAlPublicar(sinNada, null)).toBe(
      "Para publicarlo falta una foto y el país de origen. Guárdalo como borrador y complétalo.",
    );
    expect(errorAlPublicar(sinNada, "borrador")).toMatch(/^Para publicarlo falta/);
    expect(errorAlPublicar(sinNada, "inactivo")).toMatch(/^Para publicarlo falta/);
    expect(errorAlPublicar({ ...sinNada, estado: "borrador" }, null)).toBeNull();
    expect(errorAlPublicar({ ...sinNada, estado: "inactivo" }, "activo")).toBeNull();
    // Ya estaba activo: se deja editar y sale en «Hoy» hasta que se complete.
    expect(errorAlPublicar(sinNada, "activo")).toBeNull();
    expect(errorAlPublicar({ ...COMPLETO, paisOrigen: null }, null)).toBe(
      "Para publicarlo falta el país de origen. Guárdalo como borrador y complétalo.",
    );
    expect(errorAlPublicar(COMPLETO, null)).toBeNull();
  });
});
