import { describe, expect, it } from "vitest";
import { MARCA } from "../helpers/entorno";

/**
 * Aislamiento de la búsqueda (Sección 6 §4.3, regla 1): la MARCA lleva un
 * dígito garantizado. buscar_catalogo exige EXACTAS las palabras con dígito,
 * así que `q: MARCA` se comporta como hoy y nunca entra en la etapa parecida
 * ni coincide con la MARCA de otra corrida.
 */
describe("MARCA de las pruebas", () => {
  it("empieza con qa0 y solo trae minúsculas y dígitos", () => {
    expect(MARCA).toMatch(/^qa0[a-z0-9]+$/);
  });
});
