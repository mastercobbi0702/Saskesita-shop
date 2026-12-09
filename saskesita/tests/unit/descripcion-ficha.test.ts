/** 3k · La descripción de respaldo de la ficha nombra el país del producto, no uno fijo. */
import { describe, expect, it } from "vitest";
import { descripcionDeRespaldo } from "@/lib/productos/descripcion-ficha";

describe("descripcionDeRespaldo", () => {
  it("con país de origen lo nombra", () => {
    expect(descripcionDeRespaldo("Peluche Pochacco", "Japón")).toBe(
      "Peluche Pochacco · Coleccionable original importado de Japón en Saskesita.",
    );
    expect(descripcionDeRespaldo("Figura X", "Corea del Sur")).toContain("importado de Corea del Sur");
  });

  it("sin país (null o vacío) omite la frase de importación", () => {
    for (const pais of [null, "", "   "]) {
      const d = descripcionDeRespaldo("Peluche Pochacco", pais);
      expect(d).toBe("Peluche Pochacco · Coleccionable original en Saskesita.");
      expect(d).not.toMatch(/importado|Japón/);
    }
  });
});
